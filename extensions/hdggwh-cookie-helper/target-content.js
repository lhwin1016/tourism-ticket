// 注入到目标站页面 (hdwlszpt.bjhddsj.cn)
// 读取 document.cookie 并发送到 background 缓存
// 这样可以读到 chrome.cookies API 读不到的非 httpOnly cookie

(function () {
  if (window.__ticketTargetHelperLoaded) return;
  window.__ticketTargetHelperLoaded = true;

  const REPORT_INTERVAL_MS = 3000;
  let lastSent = '';

  const getBrowserApi = () => {
    try {
      if (typeof chrome !== 'undefined' && chrome && chrome.runtime) return chrome;
    } catch (e) {}
    return null;
  };

  // 诊断埋点：向页面 console 暴露状态（content script 的 console.log 会出现在页面 DevTools）
  const stamp = `[ticket-target-helper ${new Date().toLocaleTimeString()}]`;
  console.log(stamp, 'injected into', location.href);
  try {
    document.documentElement.setAttribute('data-ticket-target-helper', '1');
  } catch (e) {}

  const report = () => {
    const api = getBrowserApi();
    if (!api) return;
    const cookies = document.cookie || '';
    console.log(stamp, 'document.cookie length =', cookies.length);
    if (cookies === lastSent) return;
    lastSent = cookies;
    try {
      api.runtime.sendMessage({
        type: 'TARGET_COOKIES_UPDATE',
        domain: location.hostname,
        url: location.href,
        cookies,
        timestamp: Date.now(),
      });
      console.log(stamp, 'sent TARGET_COOKIES_UPDATE');
    } catch (e) {
      console.warn(stamp, 'sendMessage failed:', e?.message || e);
    }
  };

  // 立即上报一次（页面加载早期 cookie 可能不全，过几秒再补一次）
  report();
  setTimeout(report, 1000);
  setTimeout(report, 3000);

  // 周期性检查 cookie 变化
  setInterval(report, REPORT_INTERVAL_MS);

  // 监听可能在 SPA 中变化的 cookie
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) report();
  });
})();