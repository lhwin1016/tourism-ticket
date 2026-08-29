import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { checkLogin } from '../api/ticket';

const STORAGE_KEY = 'ticket_cookies';

const ATTR_PREFIXES = [
  'path=',
  'domain=',
  'expires=',
  'max-age=',
  'samesite=',
  'priority=',
  'partitioned',
];

const parseCookieString = (raw) => {
  if (!raw) return [];
  let text = String(raw).trim().replace(/^cookie\s*:\s*/i, '');
  if (!text) return [];

  return text
    .split(/;\s*/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (ATTR_PREFIXES.some((p) => lower.startsWith(p))) return null;
      if (lower === 'secure' || lower === 'httponly') return null;
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) return null;
      const name = part.slice(0, eqIdx).trim();
      const value = part.slice(eqIdx + 1).trim();
      if (!name) return null;
      return { name, value };
    })
    .filter(Boolean);
};

const applyCookiesToDocument = (raw) => {
  const pairs = parseCookieString(raw);
  pairs.forEach(({ name, value }) => {
    document.cookie = `${name}=${value}; path=/`;
  });
  return pairs.length;
};

const CookieContext = createContext({
  cookies: '',
  setCookies: () => {},
  clearCookies: () => {},
  refreshUserInfo: () => Promise.resolve(),
  hasCookies: false,
  userInfo: null,         // { username, mobile } | null
  userInfoLoading: false,
  userInfoError: '',
  userInfoRaw: null,      // 原始响应（调试用）
});

const pickUserInfo = (resp) => {
  const data = resp?.data ?? resp;
  const result = data?.result ?? data?.data ?? data;
  if (!result || typeof result !== 'object') {
    // success=true 但没有 result 字段(微信登录常见):给个占位,避免 UI 显示"未取到"
    if (data?.success === true) return { username: '微信登录', mobile: '' };
    return null;
  }
  const username = result.username ?? result.userName ?? result.name;
  const mobile = result.mobile ?? result.phone ?? result.tel;
  if (!username && !mobile) {
    // result 存在但字段全空,只要 success=true 也算登录成功
    if (data?.success === true) return { username: '微信登录', mobile: '' };
    return null;
  }
  return { username: username || '', mobile: mobile || '' };
};

export const CookieProvider = ({ children }) => {
  // 同步从 localStorage 读取并应用到 document.cookie，
  // 否则首次渲染时 cookies=''，会触发：
  //   - 他用模式弹窗误开
  //   - 自用模式 setCookies(DEFAULT_COOKIES) 覆盖用户真实 cookies
  const [cookies, setCookiesState] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      const stored = localStorage.getItem(STORAGE_KEY) || '';
      if (stored) applyCookiesToDocument(stored);
      return stored;
    } catch {
      return '';
    }
  });
  const [userInfo, setUserInfo] = useState(null);
  const [userInfoLoading, setUserInfoLoading] = useState(false);
  const [userInfoError, setUserInfoError] = useState('');
  const [userInfoRaw, setUserInfoRaw] = useState(null);
  const reqSeqRef = useRef(0);

  const refreshUserInfo = useCallback(async () => {
    if (!cookies) {
      setUserInfo(null);
      setUserInfoError('');
      return null;
    }
    const seq = ++reqSeqRef.current;
    setUserInfoLoading(true);
    setUserInfoError('');
    try {
      const resp = await checkLogin();
      if (seq !== reqSeqRef.current) return null; // 被新的请求覆盖了
      setUserInfoRaw(resp?.data ?? resp);
      const info = pickUserInfo(resp);
      setUserInfo(info);
      if (!info) {
        setUserInfoError('已配置 cookies，但服务端未返回用户信息');
      }
      return info;
    } catch (err) {
      if (seq !== reqSeqRef.current) return null;
      setUserInfo(null);
      setUserInfoError(err?.message || 'checkLogin 请求失败');
      setUserInfoRaw(null);
      return null;
    } finally {
      if (seq === reqSeqRef.current) setUserInfoLoading(false);
    }
  }, [cookies]);

  // cookies 变化时自动 refresh
  useEffect(() => {
    if (cookies) {
      refreshUserInfo();
    } else {
      setUserInfo(null);
      setUserInfoError('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cookies]);

  const setCookies = useCallback((value) => {
    const trimmed = (value || '').trim();
    setCookiesState(trimmed);
    if (trimmed) {
      localStorage.setItem(STORAGE_KEY, trimmed);
      const count = applyCookiesToDocument(trimmed);
      if (count === 0) {
        console.warn('[CookieContext] 未解析出任何可用的 cookie 键值对');
      }
    } else {
      localStorage.removeItem(STORAGE_KEY);
      const pairs = parseCookieString(cookies);
      pairs.forEach(({ name }) => {
        document.cookie = `${name}=; path=/; max-age=0`;
      });
    }
  }, [cookies]);

  const clearCookies = useCallback(() => {
    const pairs = parseCookieString(cookies);
    pairs.forEach(({ name }) => {
      document.cookie = `${name}=; path=/; max-age=0`;
    });
    // HttpOnly cookie(如后端登录后下发的 PHPSESSID)JS 读不到名字,parseCookieString 也不会列出来
    // 这里按常见名字逐个清,确保下次 checkLogin 真的拿不到 session
    ['PHPSESSID', 'X-Access-Token', 'remember', 'token', 'session_id'].forEach((name) => {
      document.cookie = `${name}=; path=/; max-age=0`;
      document.cookie = `${name}=; path=/; domain=${window.location.hostname}; max-age=0`;
    });
    setCookiesState('');
    setUserInfo(null);
    setUserInfoError('');
    setUserInfoRaw(null);
    localStorage.removeItem(STORAGE_KEY);
  }, [cookies]);

  return (
    <CookieContext.Provider
      value={{
        cookies,
        setCookies,
        clearCookies,
        refreshUserInfo,
        hasCookies: Boolean(cookies),
        userInfo,
        userInfoLoading,
        userInfoError,
        userInfoRaw,
      }}
    >
      {children}
    </CookieContext.Provider>
  );
};

export const useCookies = () => useContext(CookieContext);

export { parseCookieString, applyCookiesToDocument };

export default CookieContext;