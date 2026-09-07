import axios from 'axios';

const client = axios.create({
  baseURL: '',
  timeout: 120000,
  withCredentials: true,
});

// 不再手动设置 Cookie 头:
// 1. Cookie 是浏览器的 unsafe header,会被拒绝 (Refused to set unsafe header "Cookie")
// 2. CookieContext.applyCookiesToDocument 已经把 cookies 同步到 document.cookie,
//    浏览器在同源请求时会自动附带,代理 (setupProxy.js) 会转发到目标服务器

client.interceptors.response.use(
  (response) => response,
  (error) => {
    const msg =
      error?.response?.data?.message ||
      error?.message ||
      '请求失败，请稍后重试';
    return Promise.reject(new Error(msg));
  }
);

export default client;