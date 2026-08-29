// CRA 自定义代理配置
// 比 package.json 的 "proxy" 字段更精确：可以指定多个路径前缀各自代理
// 这里把所有后端相关路径都代理到真实后端，避免 react-scripts 的 SPA fallback
// 把 .html 路径当客户端路由误返回 index.html
//
// 用法：src/setupProxy.js 会被 react-scripts 自动加载，无需手动 require

const { createProxyMiddleware } = require("http-proxy-middleware");
const https = require("https");
const zlib = require("zlib");

const BACKEND_HOST = "hdwlszpt.bjhddsj.cn";
// 微信扫码登录域名:hdxgw 的 /Member/Login 会写 iframe src="https://open.weixin.qq.com/connect/qrconnect?..."
// 如果不在代理层剥掉,iframe 会直接跨域加载,我们的 top.location.href → location.href 改写就失效,
// 而且扫码成功后的 redirect_url(带 #wechat_redirect)落不到 localhost 的 cookie 上
const WECHAT_HOST = "open.weixin.qq.com";
// 响应体里要把绝对地址改写掉的域名(后端 HTML/JS/CSS 里到处都是这种绝对 URL,iframe 跨域加载会 CORS 报错)
const ABSOLUTE_HOST_PATTERN = new RegExp(
  `https?:\\/\\/(?:${BACKEND_HOST.replace(/\./g, "\\.")}|${WECHAT_HOST.replace(/\./g, "\\.")})`,
  "gi",
);
const REWRITABLE_TYPES = /^(text\/html|application\/(javascript|json|x-javascript)|text\/(css|javascript|plain))/i;

// 注入 iframe 头部:把 window.top / window.parent 改成 stub,
// 避免 hdxgw 登录 JS 调用 top.$('input[name="mobile"]') 这种访问父页面时报错
// (sandbox 默认不允许 iframe 访问父页;不覆盖的话 alert / showTime 这些会连锁失败)
const STUB_INJECT_SCRIPT = `
<script>(function(){
  var makeStub=function(){
    var s=new Proxy(function(){return s;},{
      get:function(t,p){
        if(p==='val'||p==='trim')return()=>'';
        if(p==='length')return 0;
        if(p==='then')return undefined;
        if(p==='close')return function(){};
        if(p==='dialog')return function(){return{close:function(){}};};
        if(p==='showTime'||p==='addEventListener'||p==='removeEventListener'||p==='alert'||p==='confirm'||p==='prompt')return function(){};
        return s;
      },
      apply:function(){return s;}
    });
    return s;
  };
  var fakeTop={
    $:makeStub(), jQuery:makeStub(),
    art:{dialog:function(){return{close:function(){}};}},
    showTime:function(){}, alert:function(){}, confirm:function(){}, prompt:function(){return null;},
    location:{href:'',replace:function(){}},
    document:{}, window:{}
  };
  try{Object.defineProperty(window,'top',{get:function(){return fakeTop;},configurable:true});}catch(e){}
  try{Object.defineProperty(window,'parent',{get:function(){return fakeTop;},configurable:true});}catch(e){}
})();</script>
`;

// 把 iframe 自己加载的 jQuery 共享给父窗口
// hdxgw 登录 JS 走 top.$('input[name="mobile"]').val(),top 是父窗口,在父窗口 stub 只会拿到 '';
// 如果把 iframe 自己的 jQuery 赋给 window.parent.$,top.$ 就指向 iframe 自己的 jQuery,
// 它的 selector context 是 iframe 自己的 document,可以查到 iframe 里那些 input 隐藏域
const SHARE_JQUERY_SCRIPT = `
<script>(function(){
  function tryShare(){
    try{
      if(typeof window.jQuery==='function'){
        window.parent.$=window.jQuery;
        window.parent.jQuery=window.jQuery;
        return true;
      }
    }catch(e){}
    return false;
  }
  if(!tryShare()){
    var tries=0;
    var iv=setInterval(function(){
      tries++;
      if(tryShare()||tries>40){clearInterval(iv);}
    },100);
  }
})();</script>
`;

// 改写响应体的通用逻辑:剥绝对 URL + 收 top/parent.location.href 跳转 + 注入 iframe 头部 stub
const rewriteResponseBody = (text, contentType, { alsoStripHosts }) => {
  // 1) 提取 <script> 块:URL 替换会破坏 JS regex literal 里的域名
  //    (比如 /^https:\/\/hdwlszpt\.bjhddsj\.cn$/ 会被剥成 /^$/,syntax error)
  //    提取出来只在 HTML 文本部分做 URL 替换,然后还原 script 块
  const scriptBlocks = [];
  let placeholder = text.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (match, attrs, content) => {
      scriptBlocks.push({ attrs, content });
      return `__PROTECTED_SCRIPT_${scriptBlocks.length - 1}__`;
    },
  );

  // 2) HTML 文本部分做 URL 域名剥离(不会碰到 JS regex)
  placeholder = placeholder.replace(ABSOLUTE_HOST_PATTERN, "");
  if (alsoStripHosts && alsoStripHosts.length) {
    for (const host of alsoStripHosts) {
      const re = new RegExp(
        `https?:\\/\\/${host.replace(/\./g, "\\.")}`,
        "gi",
      );
      placeholder = placeholder.replace(re, "");
    }
  }

  // 3) script 块内只做 top.location.href 等改写(确保 sandbox iframe 内的跳转能跑通)
  //    不在这里做 URL 域名剥离,免得破坏 JS 字符串/正则字面量
  scriptBlocks.forEach((s) => {
    s.content = s.content
      .replace(/top\.location\.href\b/g, "location.href")
      .replace(/parent\.location\.href\b/g, "location.href")
      .replace(/top\.location\.replace\s*\(/g, "location.replace(")
      .replace(/parent\.location\.replace\s*\(/g, "location.replace(");
  });

  // 4) 还原 script 块
  let rewritten = placeholder.replace(
    /__PROTECTED_SCRIPT_(\d+)__/g,
    (_, idx) => {
      const s = scriptBlocks[parseInt(idx, 10)];
      return `<script${s.attrs}>${s.content}</script>`;
    },
  );

  // 5) 给 HTML 头部注入 stub 脚本(在 iframe 自己的脚本之前跑)
  if (/text\/html/i.test(contentType)) {
    if (!/head/i.test(rewritten.slice(0, 4096))) {
      // 兜底:如果没有 <head>,就在最开头塞
      rewritten = STUB_INJECT_SCRIPT + rewritten;
    } else {
      rewritten = rewritten.replace(/<head([^>]*)>/i, `<head$1>${STUB_INJECT_SCRIPT}`);
    }
    // 把 iframe 加载的 jQuery 共享给父窗口,让 top.$ 走真实 jQuery
    if (/<\/body>/i.test(rewritten)) {
      rewritten = rewritten.replace(/<\/body>/i, `${SHARE_JQUERY_SCRIPT}</body>`);
    } else {
      rewritten = rewritten + SHARE_JQUERY_SCRIPT;
    }
  }
  return rewritten;
};

// 头处理:剥 X-Frame-Options / CSP、重写 Set-Cookie、重写 Location
const cleanProxyHeaders = (proxyRes) => {
  delete proxyRes.headers["x-frame-options"];
  delete proxyRes.headers["content-security-policy"];
  const setCookies = proxyRes.headers["set-cookie"];
  if (setCookies) {
    const list = Array.isArray(setCookies) ? setCookies : [setCookies];
    proxyRes.headers["set-cookie"] = list.map((raw) => {
      let cleaned = String(raw)
        .replace(/;\s*domain=[^;]+/gi, "")
        .replace(/;\s*secure/gi, "")
        .replace(/;\s*samesite=none/gi, "")
        .replace(/;\s*samesite=lax/gi, "")
        .replace(/;\s*httponly/gi, "");
      // 强制 path=/ — 否则后端可能下发 path=/home/Member/fastLogin 这种子路径 cookie,
      // iframe 跨页面跳转 / 父窗口 polling 调 /hdggwh-os/.../checkLogin 时,
      // 浏览器不会把这个 cookie 带上去,LoginRedirect 就检测不到登录态变化
      cleaned = cleaned.replace(/;\s*path=[^;]+/gi, "");
      cleaned = cleaned + "; path=/";
      return cleaned;
    });
  }
  // 重写 Location 头:微信登录完成后会 302 到 redirect_uri(hdxgw 的 fastLogin 回调)
  // 如果不剥掉绝对域名,iframe 会跨域跳转,Set-Cookie 落不到 localhost,而且后续请求也走不到代理
  const location = proxyRes.headers["location"];
  if (location) {
    const rewrittenLocation = String(location)
      .replace(ABSOLUTE_HOST_PATTERN, "");
    if (rewrittenLocation !== location) {
      proxyRes.headers["location"] = rewrittenLocation;
    }
  }
};

// 包装一下 createProxyMiddleware,加上"捕获响应体 + 改写绝对 URL"
const createRewritingProxy = ({
  paths,
  target,
  alsoStripHosts,
}) => {
  const proxy = createProxyMiddleware(paths, {
    target,
    changeOrigin: true,
    selfHandleResponse: true, // 自己接管响应流,这样才能改写 body
    onProxyRes(proxyRes, req, res) {
      const ct = String(proxyRes.headers["content-type"] || "");
      const rewritable = REWRITABLE_TYPES.test(ct);

      // 头处理:剥 X-Frame-Options / CSP、重写 Set-Cookie,跟原来一样
      cleanProxyHeaders(proxyRes);

      // 缓冲响应体,改写后再发出去
      const chunks = [];
      proxyRes.on("data", (chunk) => chunks.push(chunk));
      proxyRes.on("end", () => {
        let body = Buffer.concat(chunks);
        // 后端经常用 gzip 压缩 HTML/JS,我们的 selfHandleResponse 拿到的是压缩字节;
        // 直接 toString('utf8') 会得到乱码,改写后带 Content-Encoding: gzip 发回去浏览器解压失败 → ERR_CONTENT_DECODING_FAILED
        // 解压后再改写,顺手把 content-encoding 头删掉(重新发的是明文)
        const enc = String(proxyRes.headers["content-encoding"] || "").toLowerCase();
        try {
          if (enc === "gzip") {
            body = zlib.gunzipSync(body);
            delete proxyRes.headers["content-encoding"];
          } else if (enc === "deflate") {
            body = zlib.inflateSync(body);
            delete proxyRes.headers["content-encoding"];
          } else if (enc === "br") {
            body = zlib.brotliDecompressSync(body);
            delete proxyRes.headers["content-encoding"];
          }
        } catch (e) {
          console.warn("[proxy] failed to decompress", enc, "body, falling back to raw:", e.message);
        }
        if (rewritable && body.length > 0) {
          const text = body.toString("utf8");
          const rewritten = rewriteResponseBody(text, ct, { alsoStripHosts });
          if (rewritten !== text) body = Buffer.from(rewritten, "utf8");
        }
        proxyRes.headers["content-length"] = String(body.length);
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        res.end(body);
      });
      proxyRes.on("error", (err) => {
        if (!res.headersSent) res.writeHead(502);
        res.end("Proxy error: " + err.message);
      });
    },
    onError(err, req, res) {
      if (!res.headersSent) res.writeHead(502);
      res.end("Proxy error: " + err.message);
    },
  });
  return proxy;
};

module.exports = function (app) {
  // hdxgw 主站代理:业务 API + 登录页相关路径
  app.use(
    createRewritingProxy({
      paths: [
        "/hdggwh-os",
        "/Home",
        "/home",
        "/uploadfile",
        "/Member",
        "/Public",
        "/course", // 手机号登录成功后的 auto_url 重定向路径
      ],
      target: `https://${BACKEND_HOST}`,
    }),
  );
  // 微信扫码登录代理:把 /connect/qrconnect /connect/qrcode /connect/oauth2/authorize
  // 转发到 open.weixin.qq.com,让 hdxgw 登录页里的 <iframe> 和内部的 <img src="/connect/qrcode/...">
  // 都能被剥成相对路径走我们的代理拿到同源 + body 改写,扫码回调才能闭环
  app.use(
    createRewritingProxy({
      paths: [
        "/connect/qrconnect",
        "/connect/qrcode",
        "/connect/oauth2/authorize",
      ],
      target: `https://${WECHAT_HOST}`,
    }),
  );
};