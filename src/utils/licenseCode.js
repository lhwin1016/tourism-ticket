// 授权码格式:WV1.<base64-payload>.<hex-signature>
//   - WV1         : 版本前缀(将来想换算法可以走 WV2)
//   - payload     : base64(JSON({mode, prePickPersons, autoSubmit, exp, maxDevices, label, features}))
//   - signature   : HMAC-SHA256(secret, payload-bytes)  → 32 字节 hex(64 字符)
//
// prePickPersons: 他用模式专用
//   true  = 选完场次后立即选报名人员(进入"我的预约列表"时已带人)
//   false = 选完场次直接进入"我的预约列表",倒计时结束后再弹窗选人
//
// 用 Web Crypto API,浏览器 + Node 17+ 通用。

import { LICENSE_SECRET } from "../config/licenseSecret";

const PREFIX = "WV1";

// 管理员授权码:命中即激活管理员模式,不走 HMAC 验签,
// 在 licenseValidator 里被识别后合成一个自用模式视图。
// 24 位字母数字混合(大小写 + 数字),没有可识别的前缀/格式,
// 单看像随机 token;增删时直接改这张表即可,所有逻辑会自动适配。
export const ADMIN_LICENSE_CODES = [
  "K7m3P9x2V8q4N5t6Y1w0JbZ3",
];

export const isAdminLicenseCode = (code) =>
  typeof code === "string" &&
  ADMIN_LICENSE_CODES.includes(code.trim());

// 管理员 license 的合成视图(与 toLicenseView 输出形状一致)
// inputCode 必须已经在 ADMIN_LICENSE_CODES 里,这里原样存回去,
// 下次 getActiveLicense 也能识别出来
export const buildAdminLicenseView = (inputCode) => ({
  code: String(inputCode).trim(),
  label: "管理员授权",
  mode: "self",
  prePickPersons: true, // 自用模式强制走内联选人(prePickPersons 在他用模式才控制选人时机)
  autoSubmit: true, // 管理员授权默认自动提交(选人仍需手动,提交这一步才全自动)
  farmPoints: true, // 管理员默认开放"获得更多积分"按钮
  bulkRefund: true, // 管理员默认开放"我的订单"页签
  expiresAt: "2099-12-31",
  maxDevices: 1,
  features: ["admin"],
});

// base64 ↔ Uint8Array
const bytesToBase64 = (bytes) => {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
};

const base64ToBytes = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const bytesToHex = (bytes) =>
  Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const hexToBytes = (hex) => {
  const clean = hex.replace(/[^0-9a-f]/gi, "");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
};

const getCrypto = () => {
  if (typeof crypto !== "undefined" && crypto.subtle) return crypto.subtle;
  throw new Error("当前环境不支持 Web Crypto API");
};

const importKey = async () => {
  const subtle = getCrypto();
  return subtle.importKey(
    "raw",
    new TextEncoder().encode(LICENSE_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
};

// 编码授权码 payload(纯 JS,无需 crypto)
// farmPoints   : 是否开放"我的积分"页签下的 VIP 刷积分按钮
// bulkRefund   : 是否开放"我的订单"页签(及退订流程)
export const buildLicensePayload = ({
  mode = "other",
  prePickPersons = false,
  autoSubmit = false,
  farmPoints = false,
  bulkRefund = false,
  days = 30,
  maxDevices = 1,
  label = "",
  features = [],
}) => {
  const exp = new Date();
  exp.setDate(exp.getDate() + Number(days || 0));
  const expStr = exp.toISOString().slice(0, 10);
  return {
    v: 1,
    mode,
    // prePickPersons: 他用模式下,开启=选完场次后立即选人;关闭=倒计时结束后再弹窗选人
    prePickPersons: Boolean(prePickPersons),
    autoSubmit: Boolean(autoSubmit),
    farmPoints: Boolean(farmPoints),
    bulkRefund: Boolean(bulkRefund),
    exp: expStr,
    maxDevices: Number.isFinite(maxDevices) ? maxDevices : 1,
    label: String(label || "").slice(0, 32),
    features: Array.isArray(features) ? features : [],
  };
};

// 签发授权码(异步,需要 crypto)
export const signLicenseCode = async (payload) => {
  const json = JSON.stringify(payload);
  const payloadBytes = new TextEncoder().encode(json);
  const payloadB64 = bytesToBase64(payloadBytes);
  const key = await importKey();
  const sigBuf = await crypto.subtle.sign("HMAC", key, payloadBytes);
  const sigBytes = new Uint8Array(sigBuf);
  const sigHex = bytesToHex(sigBytes);
  return `${PREFIX}.${payloadB64}.${sigHex}`;
};

// 解析并校验授权码(异步)
// 成功:{ ok: true, payload, code }
// 失败:{ ok: false, reason }
export const verifyLicenseCode = async (code) => {
  if (!code || typeof code !== "string") {
    return { ok: false, reason: "请输入授权码" };
  }
  const trimmed = code.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX) {
    return { ok: false, reason: "授权码格式无效" };
  }
  const [, payloadB64, sigHex] = parts;
  let payloadBytes;
  let sigBytes;
  try {
    payloadBytes = base64ToBytes(payloadB64);
    sigBytes = hexToBytes(sigHex);
  } catch {
    return { ok: false, reason: "授权码解析失败" };
  }
  if (sigBytes.length === 0) {
    return { ok: false, reason: "授权码签名缺失" };
  }
  let key;
  try {
    key = await importKey();
  } catch (e) {
    return { ok: false, reason: "当前环境不支持签名校验" };
  }
  // verify 需要等长的签名(全 32 字节),长度不对直接拒
  if (sigBytes.length !== 32) {
    return { ok: false, reason: "授权码签名长度无效" };
  }
  let sigOk = false;
  try {
    sigOk = await crypto.subtle.verify("HMAC", key, sigBytes, payloadBytes);
  } catch {
    sigOk = false;
  }
  if (!sigOk) {
    return { ok: false, reason: "授权码签名不匹配(可能被篡改)" };
  }
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return { ok: false, reason: "授权码内容解析失败" };
  }
  // 字段归一化
  const normalized = {
    // 普通 license 一律视为"他用模式":
    // 自用模式只对管理员授权码(走 buildAdminLicenseView)开放,避免被滥用
    mode: "other",
    prePickPersons: Boolean(payload.prePickPersons),
    autoSubmit: Boolean(payload.autoSubmit),
    // 缺失时默认 false:老授权码、未勾选开关 → 不开放对应功能
    farmPoints: Boolean(payload.farmPoints),
    bulkRefund: Boolean(payload.bulkRefund),
    exp: typeof payload.exp === "string" ? payload.exp : "",
    maxDevices:
      Number.isFinite(payload.maxDevices) && payload.maxDevices > 0
        ? payload.maxDevices
        : 1,
    label: typeof payload.label === "string" ? payload.label : "",
    features: Array.isArray(payload.features) ? payload.features : [],
  };
  if (!normalized.exp) {
    return { ok: false, reason: "授权码缺少到期日" };
  }
  const expDate = new Date(normalized.exp);
  if (!Number.isFinite(expDate.getTime())) {
    return { ok: false, reason: "授权码到期日格式无效" };
  }
  if (expDate < new Date()) {
    return { ok: false, reason: `授权码已于 ${normalized.exp} 到期` };
  }
  return { ok: true, payload: normalized, code: trimmed };
};

// 把 payload 拍平到 license 视图对象(供 UI 展示 + 业务使用)
export const toLicenseView = (code, payload) => ({
  code,
  label: payload.label || "未命名授权",
  mode: payload.mode,
  prePickPersons: payload.prePickPersons,
  autoSubmit: payload.autoSubmit,
  farmPoints: payload.farmPoints,
  bulkRefund: payload.bulkRefund,
  expiresAt: payload.exp,
  maxDevices: payload.maxDevices,
  features: payload.features,
});
