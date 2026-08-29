// 与 Chrome 扩展内容脚本通信的工具函数
// 扩展的 content.js 注入到 localhost:3000 后监听
// window.postMessage({type: 'TICKET_TOOL_FETCH_COOKIES', requestId})
// 然后通过 window.postMessage({type: 'TICKET_TOOL_COOKIES_RESULT', ...}) 回传
//
// ⚠️ DEPRECATED for production: Electron 桌面客户端已内置完整登录流程
// (LoginRedirect + PhoneLoginPanel),cookie 由 app 内登录流程直接写入。
// 本模块仅保留给"浏览器跑 localhost:3000"的 dev / 调试场景使用,
// 以及当 LoginRedirect 出现意外时的兜底通道。Electron 生产模式下
// src/components/CookiesDialog 已根据 window.electronEnv.isElectron
// 隐藏了「从浏览器扩展自动获取」入口,不再触发本模块的函数。

const REQUEST_TYPE = 'TICKET_TOOL_FETCH_COOKIES';
const RESPONSE_TYPE = 'TICKET_TOOL_COOKIES_RESULT';
const READY_TYPE = 'TICKET_TOOL_HELPER_READY';
const TIMEOUT_MS = 8000;
const READY_TIMEOUT_MS = 2000;

let readyResolve = null;
let helperReady = false;

if (typeof window !== 'undefined') {
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === READY_TYPE) {
      helperReady = true;
      console.log('[cookieFetcher] extension content script ready');
      if (readyResolve) {
        readyResolve();
        readyResolve = null;
      }
    }
  });
}

export const isExtensionHelperPresent = () => helperReady;

export const waitForExtensionHelper = (timeoutMs = READY_TIMEOUT_MS) => {
  return new Promise((resolve) => {
    if (helperReady) {
      resolve(true);
      return;
    }
    readyResolve = () => resolve(true);
    setTimeout(() => {
      if (helperReady) {
        resolve(true);
      } else {
        readyResolve = null;
        resolve(false);
      }
    }, timeoutMs);
  });
};

export const fetchCookiesViaExtension = ({ includeHttpOnly = true, timeoutMs = TIMEOUT_MS } = {}) => {
  return new Promise((resolve) => {
    const requestId = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    let resolved = false;
    const start = Date.now();

    const finish = (payload) => {
      if (resolved) return;
      resolved = true;
      window.removeEventListener('message', handler);
      clearTimeout(timer);
      const elapsed = Date.now() - start;
      console.log('[cookieFetcher] finished in', elapsed, 'ms', payload);
      resolve(payload);
    };

    const handler = (event) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.type !== RESPONSE_TYPE) return;
      if (data.requestId !== requestId) return;
      finish(data);
    };

    const timer = setTimeout(() => {
      finish({
        success: false,
        error: helperReady
          ? '扩展已就绪但 background 未响应，请重新加载扩展'
          : '未检测到扩展 content script。请确认扩展已加载并启用，且当前页面是 http://localhost:3000/',
      });
    }, timeoutMs);

    window.addEventListener('message', handler);
    console.log('[cookieFetcher] postMessage request', { requestId, includeHttpOnly });
    window.postMessage(
      { type: REQUEST_TYPE, requestId, includeHttpOnly },
      window.location.origin
    );
  });
};