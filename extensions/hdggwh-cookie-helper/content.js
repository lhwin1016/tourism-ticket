// 注入到工具页面 (localhost:3000)
// 监听页面的 cookie 请求，发送给 background service worker
// 收到结果后通过 window.postMessage 推回页面

(function () {
  if (window.__ticketCookieHelperLoaded) return;
  window.__ticketCookieHelperLoaded = true;

  const REQUEST_TYPE = 'TICKET_TOOL_FETCH_COOKIES';
  const RESPONSE_TYPE = 'TICKET_TOOL_COOKIES_RESULT';

  const getBrowserApi = () => {
    try {
      if (typeof chrome !== 'undefined' && chrome && chrome.runtime) return chrome;
    } catch (e) {}
    return null;
  };

  const handleRequest = (api, innerMsg) => {
    return new Promise((resolve) => {
      try {
        api.runtime.sendMessage(innerMsg, (resp) => {
          const lastError = api.runtime.lastError;
          if (lastError || !resp) {
            resolve({
              success: false,
              error: lastError?.message || '扩展 background 无响应',
            });
            return;
          }
          resolve(resp);
        });
      } catch (err) {
        resolve({ success: false, error: err?.message || '扩展通信异常' });
      }
    });
  };

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.type !== REQUEST_TYPE) return;

    const requestId = data.requestId || `${Date.now()}_${Math.random()}`;
    const api = getBrowserApi();

    const reply = (payload) => {
      window.postMessage({ type: RESPONSE_TYPE, requestId, ...payload }, '*');
    };

    if (!api) {
      reply({ success: false, error: '当前页面无法访问扩展 runtime API' });
      return;
    }

    handleRequest(api, {
      type: 'GET_COOKIES',
      includeHttpOnly: data.includeHttpOnly !== false,
    }).then(reply);
  });

  // 通知页面 content script 已就绪
  window.postMessage({ type: 'TICKET_TOOL_HELPER_READY' }, '*');
})();