// MV3 Service Worker - 读取目标域 cookie
const TARGET_DOMAIN = 'hdwlszpt.bjhddsj.cn';
const TARGET_KEYWORDS = ['hdwlszpt', 'bjhddsj'];
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 分钟

// 启动日志（确认 SW 自身是否在运行）
console.log('[ticket-cookie-helper] SW top-level execute at', new Date().toISOString());
console.log('[ticket-cookie-helper] chrome.cookies API available:', typeof chrome !== 'undefined' && !!chrome.cookies);
console.log('[ticket-cookie-helper] chrome.permissions available:', typeof chrome !== 'undefined' && !!chrome.permissions);

// 心跳：每 25 秒自我唤醒一次，避免 SW 被 Chrome 终止
try {
  chrome.alarms.create('keep-alive', { periodInMinutes: 0.5 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    console.log('[ticket-cookie-helper] alarm:', alarm.name, 'at', new Date().toLocaleTimeString());
  });
} catch (e) {
  console.warn('[ticket-cookie-helper] alarms API failed:', e?.message);
}

// 来自目标站 content script 的 cookie 缓存
const targetCookiesCache = new Map(); // domain -> { cookies, timestamp, url }

const getBrowserApi = () => {
  try {
    if (typeof chrome !== 'undefined' && chrome && chrome.cookies) return chrome;
  } catch (e) {}
  return null;
};

const buildCookieString = (cookies) => {
  if (!Array.isArray(cookies) || cookies.length === 0) return '';
  return cookies
    .filter((c) => c && c.name && c.value !== undefined)
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
};

const getAllAsync = (api, details) => {
  return new Promise((resolve, reject) => {
    api.cookies.getAll(details || {}, (cookies) => {
      const lastError = chrome.runtime.lastError;
      if (lastError) {
        reject(lastError);
        return;
      }
      resolve(Array.isArray(cookies) ? cookies : []);
    });
  });
};

const isTargetCookie = (c) => {
  if (!c || !c.domain) return false;
  const dom = c.domain.toLowerCase();
  return TARGET_KEYWORDS.some((kw) => dom.includes(kw));
};

const summarizeDomains = (cookies) => {
  const set = new Set();
  cookies.forEach((c) => c && c.domain && set.add(c.domain));
  return Array.from(set);
};

const diagnose = async () => {
  return new Promise((resolve) => {
    chrome.permissions.getAll((perms) => {
      resolve({
        permissions: perms.permissions || [],
        origins: perms.origins || [],
      });
    });
  });
};

const getCachedTargetCookies = () => {
  const now = Date.now();
  const result = {};
  const meta = [];
  for (const [domain, data] of targetCookiesCache.entries()) {
    if (now - data.timestamp < CACHE_TTL_MS) {
      if (data.cookies) result[domain] = data.cookies;
      meta.push({ domain, age: Math.round((now - data.timestamp) / 1000), hasCookies: Boolean(data.cookies) });
    }
  }
  return { byDomain: result, meta };
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // 任意消息都先打日志：用于排查「SW 根本没收到消息」vs「SW 收到了但没处理」
  console.log('[ticket-cookie-helper] onMessage:', JSON.stringify(msg), 'from', sender?.url || sender?.tab?.url || '(unknown)');

  if (!msg || typeof msg !== 'object') return false;

  // 目标站 content script 上报
  if (msg.type === 'TARGET_COOKIES_UPDATE') {
    const cookiesLen = (msg.cookies || '').length;
    console.log('[ticket-cookie-helper] TARGET_COOKIES_UPDATE from', msg.domain, 'cookies length =', cookiesLen, 'url =', msg.url);
    targetCookiesCache.set(msg.domain, {
      cookies: msg.cookies || '',
      timestamp: msg.timestamp || Date.now(),
      url: msg.url,
    });
    return false;
  }

  // 工具页查询目标站缓存
  if (msg.type === 'GET_TARGET_CACHED_COOKIES') {
    const cached = getCachedTargetCookies();
    sendResponse({
      success: true,
      cached: cached.byDomain,
      meta: cached.meta,
    });
    return false;
  }

  if (msg.type === 'DIAGNOSE') {
    diagnose().then((info) => sendResponse({ success: true, ...info }));
    return true;
  }

  if (msg.type !== 'GET_COOKIES') return false;

  const includeHttpOnly = Boolean(msg.includeHttpOnly);
  const api = getBrowserApi();
  if (!api) {
    sendResponse({ success: false, error: '当前浏览器不提供 cookies API' });
    return false;
  }

  (async () => {
    try {
      // 方案 1: chrome.cookies API
      let matched = await getAllAsync(api, { domain: TARGET_DOMAIN });
      const all = await getAllAsync(api, {});
      const allDomains = summarizeDomains(all);
      const cookiesApiCount = matched.length === 0 ? all.filter(isTargetCookie).length : matched.length;

      // 方案 2: 目标站 content script 缓存（非 httpOnly）
      const cached = getCachedTargetCookies();
      const cachedCookies = Object.values(cached.byDomain).join('; ');

      // 合并：chrome.cookies 拿到的 + 缓存里的（合并去重）
      const merged = matched.length === 0 ? all.filter(isTargetCookie) : matched;
      const mergedString = buildCookieString(merged);
      const finalString = cachedCookies ? (mergedString ? `${mergedString}; ${cachedCookies}` : cachedCookies) : mergedString;

      if (!finalString) {
        const perms = await diagnose();
        sendResponse({
          success: false,
          error: '未找到目标域 cookie',
          hint:
            `chrome.cookies API 返回 ${all.length} 条 cookie，匹配目标 ${cookiesApiCount} 条；` +
            `目标站 content script 缓存 ${cached.meta.length} 个域。` +
            `请确认目标站标签页已打开并登录。`,
          allDomains,
          totalCookies: all.length,
          grantedOrigins: perms.origins,
          cacheMeta: cached.meta,
        });
        return;
      }

      sendResponse({
        success: true,
        cookies: finalString,
        count: finalString.split(';').filter((s) => s.trim()).length,
        fromApi: matched.length,
        fromCache: cached.meta.filter((m) => m.hasCookies).length,
        cachedDomains: cached.meta.map((m) => m.domain),
        allDomains,
      });
    } catch (err) {
      sendResponse({
        success: false,
        error: err?.message || '读取 cookie 失败',
      });
    }
  })();

  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  console.log('[ticket-cookie-helper] 已安装, target:', TARGET_DOMAIN);
});