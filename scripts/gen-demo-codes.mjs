// 用默认 dev secret 生成 3 个演示授权码
//   node scripts/gen-demo-codes.mjs
//
// 仅用于让用户在没有 VITE_ADMIN/REACT_APP_ADMIN 的情况下也能立刻激活测试。

import { webcrypto } from "node:crypto";
const { subtle } = webcrypto;

const PREFIX = "WV1";
const SECRET = "dev-only-secret-replace-me-before-deploy"; // 与 src/config/licenseSecret.js 的 fallback 一致

const bytesToBase64 = (bytes) => Buffer.from(bytes).toString("base64");
const bytesToHex = (bytes) =>
  Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const buildPayload = ({ mode, autoSelect, autoSubmit, days, label }) => {
  const exp = new Date();
  exp.setDate(exp.getDate() + days);
  return {
    v: 1,
    mode,
    autoSelect,
    autoSubmit,
    exp: exp.toISOString().slice(0, 10),
    maxDevices: 1,
    label,
    features: [],
  };
};

const sign = async (payload) => {
  const json = JSON.stringify(payload);
  const payloadBytes = new TextEncoder().encode(json);
  const payloadB64 = bytesToBase64(payloadBytes);
  const key = await subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await subtle.sign("HMAC", key, payloadBytes);
  const sigHex = bytesToHex(new Uint8Array(sigBuf));
  return `${PREFIX}.${payloadB64}.${sigHex}`;
};

const presets = [
  { mode: "self", autoSelect: false, autoSubmit: false, days: 365, label: "管理员自用(演示)" },
  { mode: "other", autoSelect: true, autoSubmit: true, days: 30, label: "VIP-自动选+自动提交(演示)" },
  { mode: "other", autoSelect: false, autoSubmit: false, days: 30, label: "试用-纯他用(演示)" },
];

for (const p of presets) {
  const payload = buildPayload(p);
  const code = await sign(payload);
  console.log(`\n[${p.label}]`);
  console.log(`到期: ${payload.exp} · ${payload.mode}${payload.autoSelect ? " · 自动选" : ""}${payload.autoSubmit ? " · 自动提交" : ""}`);
  console.log(`授权码: ${code}`);
}
console.log("\n⚠️  这些码只在 dev 默认密钥下有效;生产前请改 REACT_APP_LICENSE_SECRET,旧码自动失效。");
