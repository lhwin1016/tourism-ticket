// 授权闸门:本地 HMAC 验签 + localStorage 缓存
//
// 流程:
//   1. 启动 → 读 localStorage → 本地 HMAC 验签(防篡改 / 过期)
//   2. 激活 → 本地 HMAC 验签 + 写 localStorage
//
// 管理员授权码(ADMIN_LICENSE_CODES)始终走本地合成视图。
// 普通授权码:本地 HMAC 验签后存储,不做远端绑定。
//
// localStorage 缓存:code + activatedAt + license 视图
//   - 30 天 TTL,过期清掉,强制重新激活

import {
  verifyLicenseCode,
  toLicenseView,
  isAdminLicenseCode,
  buildAdminLicenseView,
} from "./licenseCode";

const STORAGE_KEY = "activated_license";

// 激活期 TTL:从最近一次成功激活起算,超过这段时间需要重新激活
const ACTIVATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const readStored = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const writeStored = (payload) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* 静默忽略 quota / 隐私模式 */
  }
};

const clearStored = () => {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 静默忽略 */
  }
};

const attachTtl = (license, stored) => {
  if (!stored?.activatedAt) return license;
  const activatedAt = new Date(stored.activatedAt);
  if (!Number.isFinite(activatedAt.getTime())) {
    clearStored();
    return null;
  }
  const expiresAt = new Date(activatedAt.getTime() + ACTIVATION_TTL_MS);
  if (expiresAt < new Date()) {
    clearStored();
    return null;
  }
  license.activatedAt = stored.activatedAt;
  license.activationExpiresAt = expiresAt.toISOString().slice(0, 10);
  return license;
};

// 激活授权码(admin / 普通 都走本地 HMAC 验签)
export const activateLicense = async (code) => {
  // 管理员授权码:本地合成视图
  if (isAdminLicenseCode(code)) {
    const license = buildAdminLicenseView(code);
    const activatedAt = new Date().toISOString();
    writeStored({ code: license.code, activatedAt, license });
    return { ok: true, license };
  }

  // 普通授权码:本地 HMAC 验签
  const result = await verifyLicenseCode(code);
  if (!result.ok) {
    return { ok: false, reason: result.reason || "授权码无效" };
  }
  const license = toLicenseView(result.code, result.payload);
  const activatedAt = new Date().toISOString();
  writeStored({ code: license.code, activatedAt, license });
  return { ok: true, license };
};

// 启动时读取当前授权(本地 HMAC 验签 + TTL)
export const getActiveLicense = async () => {
  const stored = readStored();
  if (!stored) return null;

  // 管理员授权码:本地合成
  if (isAdminLicenseCode(stored.code)) {
    const license = buildAdminLicenseView(stored.code);
    return attachTtl(license, stored);
  }

  // 普通授权码:本地 HMAC 验签
  const local = await verifyLicenseCode(stored.code);
  if (!local.ok) {
    clearStored();
    return null;
  }
  const license = toLicenseView(local.code, local.payload);
  return attachTtl(license, stored);
};

export const clearActiveLicense = () => {
  clearStored();
};
