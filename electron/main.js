const { app, BrowserWindow, Menu, Notification, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const { URL } = require('url');
const { randomUUID } = require('crypto');
const isDev = !app.isPackaged;

const BACKEND_HOST = 'hdwlszpt.bjhddsj.cn';
// 微信扫码登录域名:hdxgw 的 /Member/Login 会写 iframe src="https://open.weixin.qq.com/connect/qrconnect?..."
// 如果不在代理层剥掉,iframe 会直接跨域加载,我们的 top.location.href → location.href 改写就失效,
// 而且扫码成功后的 redirect_url(带 #wechat_redirect)落不到 localhost 的 cookie 上
const WECHAT_HOST = 'open.weixin.qq.com';
// 哪些 URL 前缀走代理（业务 API + 登录页相关）
const PROXY_PREFIXES = ['/hdggwh-os', '/Home', '/home', '/uploadfile', '/Member', '/Public', '/course'];
// 微信登录相关路径前缀 → 转发到 open.weixin.qq.com
// /connect/qrcode 是 iframe 内部 <img src="/connect/qrcode/{ticket}"> 的二维码图,
// 必须挂上,否则 body 改写把它剥成相对路径后,实际请求落到我们本地 404
const WECHAT_PROXY_PREFIXES = [
  '/connect/qrconnect',
  '/connect/qrcode',
  '/connect/oauth2/authorize',
];
const BUILD_DIR = path.join(__dirname, '..', 'build');
const LOG_FILE = path.join(app.getPath('userData'), 'electron.log');

// Windows 通知需要 AppUserModelId 才能显示正确的应用名(否则会变成 "electron.app.xxx"),
// 必须在 app.whenReady 之前调用 —— 之后调用对 Windows 注册表写不生效
// macOS / Linux 此设置无害,忽略即可
app.setAppUserModelId('com.yonyou.ticket-tool');

// 注入 iframe 头部:把 window.top / window.parent 改成 stub,
// 避免 hdxgw 登录 JS 调用 top.$('input[name="mobile"]') 这种访问父页面时报错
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

const log = (...args) => {
  const line = `[${new Date().toISOString()}] ${args.map(String).join(' ')}\n`;
  try {
    fs.appendFileSync(LOG_FILE, line);
  } catch (_) {}
  if (isDev) console.log(...args);
};

let localServer = null;
let localServerPort = null;
let localServerStartPromise = null;
// 多窗口跟踪:每个窗口独立 session 分区(cookies / localStorage / cache 全隔离),
// 不同账号 / 不同授权可同时在同一个 app 里共存
const windows = new Set();

// -------------------- 主窗口 --------------------
function createWindow() {
  log('createWindow start, isDev=' + isDev + ' isPackaged=' + app.isPackaged);
  const { screen } = require('electron');
  const display = screen.getPrimaryDisplay();
  const { width: sw, height: sh } = display.workAreaSize;

  // 每个窗口独立的 session 分区(UUID 命名)→ cookies / localStorage / cache 全部隔离,
  // 不同窗口可以同时登录不同账号 / 各自激活各自的授权码
  // 不带 persist: 前缀 → 进程退出后数据清空,避免上次残留账号串号
  const partitionName = `win-${randomUUID()}`;
  // 窗口位置错开,避免完全重叠在一起
  const offset = windows.size * 30;
  const winIndex = windows.size + 1;

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1200,
    minHeight: 720,
    x: Math.round((sw - 1440) / 2) + offset,
    y: Math.round((sh - 900) / 2) + offset,
    title: `文旅票务 · 抢票终端 · 窗口 ${winIndex}`,
    backgroundColor: '#0a1530',
    autoHideMenuBar: true,
    show: true,
    // dev 期窗口 / Dock / 任务栏图标立即生效;打包后会被 build.win/mac.icon 覆盖
    icon: path.join(__dirname, '..', 'src', 'logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      partition: partitionName,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  log(`window #${winIndex} created, id=${win.id} partition=${partitionName} at ${win.getBounds().x},${win.getBounds().y}`);

  win.webContents.on('did-finish-load', () => {
    log(`window #${winIndex} did-finish-load, url=${win.webContents.getURL()}`);
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log(`window #${winIndex} did-fail-load code=${code} desc=${desc} url=${url}`);
  });

  if (isDev) {
    win.loadURL('http://localhost:3000');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    ensureLocalServer()
      .then((port) => {
        log(`window #${winIndex} local server ready on http://127.0.0.1:${port}`);
        win.loadURL(`http://127.0.0.1:${port}`);
      })
      .catch((err) => {
        log(`window #${winIndex} startLocalServer failed:`, err?.message);
      });
  }

  win.on('closed', () => {
    windows.delete(win);
    log(`window #${winIndex} closed, remaining=${windows.size}`);
  });
  windows.add(win);
}

// -------------------- 生产模式：本地 HTTP 服务（静态 + 代理） --------------------
// 多窗口共享同一个 local server(单例);cookies 由各 BrowserWindow 的 session 分区天然隔离,
// 代理层无需关心是哪个窗口发来的 —— 直接转发请求里的 cookies 即可
function ensureLocalServer() {
  if (localServerPort) return Promise.resolve(localServerPort);
  if (localServerStartPromise) return localServerStartPromise;
  localServerStartPromise = new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      // 微信登录相关路径走单独的代理(target = open.weixin.qq.com)
      if (WECHAT_PROXY_PREFIXES.some((p) => req.url.startsWith(p))) {
        proxyToBackend(req, res, WECHAT_HOST);
        return;
      }
      if (PROXY_PREFIXES.some((p) => req.url.startsWith(p))) {
        proxyToBackend(req, res, BACKEND_HOST);
        return;
      }
      serveStatic(req, res);
    });
    localServer = server;
    server.on('error', (err) => {
      localServerStartPromise = null;
      reject(err);
    });
    server.listen(0, '127.0.0.1', () => {
      localServerPort = server.address().port;
      console.log(`[electron] local server: http://127.0.0.1:${localServerPort}`);
      resolve(localServerPort);
    });
  });
  return localServerStartPromise;
}

// 静态文件（生产 build/ 目录）
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.woff': 'font/woff',
  '.woff2':'font/woff2',
  '.map':  'application/json; charset=utf-8',
};

function serveStatic(req, res) {
  let relPath = decodeURIComponent(req.url.split('?')[0]);
  if (relPath === '/' || relPath === '') relPath = '/index.html';
  const filePath = path.join(BUILD_DIR, relPath);

  // 防越界：禁止跳到 build/ 之外
  if (!filePath.startsWith(BUILD_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // SPA fallback：找不到就回 index.html
      const indexPath = path.join(BUILD_DIR, 'index.html');
      fs.readFile(indexPath, (e, data) => {
        if (e) {
          res.writeHead(404);
          res.end('Not Found');
        } else {
          res.writeHead(200, { 'Content-Type': MIME['.html'] });
          res.end(data);
        }
      });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

// 把 /hdggwh-os/* 代理到 https://hdwlszpt.bjhddsj.cn 或 /connect/qrconnect → open.weixin.qq.com
// 附 Origin/Referer/Host 头防被拒,改写响应体里的绝对 URL,避免 iframe 跨域加载资源
function proxyToBackend(req, res, targetHost = BACKEND_HOST) {
  const target = `https://${targetHost}${req.url}`;

  // 复制请求头,剔除 hop-by-hop
  const hopByHop = new Set([
    'host', 'connection', 'keep-alive', 'proxy-authenticate',
    'proxy-authorization', 'te', 'trailers', 'transfer-encoding', 'upgrade',
  ]);
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (!hopByHop.has(k.toLowerCase())) headers[k] = v;
  }
  headers['host'] = targetHost;
  headers['origin'] = `https://${targetHost}`;
  headers['referer'] = `https://${targetHost}/`;

  let parsed;
  try {
    parsed = new URL(target);
  } catch (e) {
    res.writeHead(502);
    res.end('Bad target URL');
    return;
  }

  const proxyReq = https.request(
    {
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      const respHeaders = { ...proxyRes.headers };
      // 同源策略需要
      delete respHeaders['access-control-allow-origin'];
      delete respHeaders['access-control-allow-credentials'];
      // 允许嵌入到 iframe:hdxgw 后端会带 X-Frame-Options / CSP frame-ancestors,默认会挡住登录页
      delete respHeaders['x-frame-options'];
      delete respHeaders['content-security-policy'];
      // 重写 Location 头:微信登录完成后会 302 到 redirect_uri(hdxgw 的 fastLogin 回调)
      // 如果不剥掉绝对域名,iframe 会跨域跳转,Set-Cookie 落不到 localhost,而且后续请求也走不到代理
      const location = respHeaders['location'];
      if (location) {
        const rewrittenLocation = String(location)
          .replace(/https?:\/\/hdwlszpt\.bjhddsj\.cn/gi, '')
          .replace(/https?:\/\/open\.weixin\.qq\.com/gi, '');
        if (rewrittenLocation !== location) {
          respHeaders['location'] = rewrittenLocation;
        }
      }
      // 重写 Set-Cookie:去掉 Domain 和 SameSite=None(避免父页面拿不到登录 cookie)
      const setCookies = respHeaders['set-cookie'];
      if (setCookies) {
        const list = Array.isArray(setCookies) ? setCookies : [setCookies];
        respHeaders['set-cookie'] = list.map((raw) => {
          let cleaned = String(raw)
            // 去掉 domain=...;只保留 path=/ 让 cookie 落到 127.0.0.1 上
            .replace(/;\s*domain=[^;]+/gi, '')
            // secure 要求 HTTPS,本地 http://127.0.0.1 用不上
            .replace(/;\s*secure/gi, '')
            // SameSite=None 必须搭配 Secure,Secure 没了它也得去掉
            .replace(/;\s*samesite=none/gi, '')
            // SameSite=Lax 在 iframe 跨站场景会被某些浏览器拒收,改成默认
            .replace(/;\s*samesite=lax/gi, '')
            // HttpOnly:本地代理场景下 JS 需要能读取/清空 cookie(切账号时)
            .replace(/;\s*httponly/gi, '');
          // 强制 path=/ — 否则后端可能下发 path=/home/Member/fastLogin 这种子路径 cookie,
          // iframe 跨页面跳转 / 父窗口 polling 调 /hdggwh-os/.../checkLogin 时,
          // 浏览器不会把这个 cookie 带上去,LoginRedirect 就检测不到登录态变化
          cleaned = cleaned.replace(/;\s*path=[^;]+/gi, '');
          return cleaned + '; path=/';
        });
      }
      // 改写响应体里的绝对 URL,避免 iframe 跨域加载资源(CORS)
      const ct = String(respHeaders['content-type'] || '');
      const rewritable = /^(text\/html|application\/(javascript|json|x-javascript)|text\/(css|javascript|plain))/i.test(ct);
      if (!rewritable) {
        res.writeHead(proxyRes.statusCode || 502, respHeaders);
        proxyRes.pipe(res);
        return;
      }
      const chunks = [];
      proxyRes.on('data', (chunk) => chunks.push(chunk));
      proxyRes.on('end', () => {
        let body = Buffer.concat(chunks);
        // 后端经常用 gzip 压缩 HTML/JS,我们的自接管响应拿到的是压缩字节;
        // 直接 toString('utf8') 会得到乱码,改写后带 Content-Encoding: gzip 发回去浏览器解压失败 → ERR_CONTENT_DECODING_FAILED
        // 解压后再改写,顺手把 content-encoding 头删掉(重新发的是明文)
        const enc = String(respHeaders['content-encoding'] || '').toLowerCase();
        try {
          if (enc === 'gzip') {
            body = zlib.gunzipSync(body);
            delete respHeaders['content-encoding'];
          } else if (enc === 'deflate') {
            body = zlib.inflateSync(body);
            delete respHeaders['content-encoding'];
          } else if (enc === 'br') {
            body = zlib.brotliDecompressSync(body);
            delete respHeaders['content-encoding'];
          }
        } catch (e) {
          console.warn('[electron proxy] failed to decompress', enc, 'body, falling back to raw:', e.message);
        }
        if (body.length > 0) {
          let text = body.toString('utf8');

          // 1) 提取 <script> 块:URL 域名剥离会破坏 JS regex literal 里的完整域名
          //    (比如 /^https:\/\/hdwlszpt\.bjhddsj\.cn$/ 被剥成 /^$/,syntax error)
          //    提取出来,只对 HTML 文本部分做 URL 剥离,然后还原 script 块
          const scriptBlocks = [];
          let placeholder = text.replace(
            /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
            (_match, attrs, content) => {
              scriptBlocks.push({ attrs, content });
              return `__PROTECTED_SCRIPT_${scriptBlocks.length - 1}__`;
            },
          );

          // 2) HTML 文本部分做 URL 域名剥离(不会碰到 JS regex/string literal)
          placeholder = placeholder
            .replace(/https?:\/\/hdwlszpt\.bjhddsj\.cn/gi, '')
            .replace(/https?:\/\/open\.weixin\.qq\.com/gi, '');

          // 3) script 块内只做 top.location.href 等改写(确保 sandbox iframe 内的跳转能跑通)
          //    不在这里做 URL 域名剥离,免得破坏 JS 字符串/正则字面量
          scriptBlocks.forEach((s) => {
            s.content = s.content
              .replace(/top\.location\.href\b/g, 'location.href')
              .replace(/parent\.location\.href\b/g, 'location.href')
              .replace(/top\.location\.replace\s*\(/g, 'location.replace(')
              .replace(/parent\.location\.replace\s*\(/g, 'location.replace(');
          });

          // 4) 还原 script 块
          text = placeholder.replace(
            /__PROTECTED_SCRIPT_(\d+)__/g,
            (_, idx) => {
              const s = scriptBlocks[parseInt(idx, 10)];
              return `<script${s.attrs}>${s.content}</script>`;
            },
          );

          // 5) 给 HTML 注入 stub 脚本,覆盖 iframe 内 window.top/parent,
          // 防止 hdxgw 登录 JS 访问 top.$ / parent.location 等抛错
          if (/text\/html/i.test(ct)) {
            if (!/head/i.test(text.slice(0, 4096))) {
              text = STUB_INJECT_SCRIPT + text;
            } else {
              text = text.replace(/<head([^>]*)>/i, `<head$1>${STUB_INJECT_SCRIPT}`);
            }
            // 把 iframe 自己加载的 jQuery 共享给父窗口,让 top.$ 走真实 jQuery
            if (/<\/body>/i.test(text)) {
              text = text.replace(/<\/body>/i, `${SHARE_JQUERY_SCRIPT}</body>`);
            } else {
              text = text + SHARE_JQUERY_SCRIPT;
            }
          }
          body = Buffer.from(text, 'utf8');
        }
        respHeaders['content-length'] = String(body.length);
        res.writeHead(proxyRes.statusCode || 502, respHeaders);
        res.end(body);
      });
      proxyRes.on('error', (err) => {
        if (!res.headersSent) res.writeHead(502);
        res.end('Proxy error: ' + err.message);
      });
    }
  );

  proxyReq.on('error', (err) => {
    console.error('[electron] proxy error:', err.message);
    if (!res.headersSent) res.writeHead(502);
    res.end('Proxy error: ' + err.message);
  });

  req.on('aborted', () => proxyReq.destroy());
  req.pipe(proxyReq);
}

// -------------------- 应用菜单(给"新建窗口"加快捷键) --------------------
function setupAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    }] : []),
    {
      label: '文件',
      submenu: [
        {
          label: '新建窗口',
          accelerator: 'CmdOrCtrl+N',
          click: () => createWindow(),
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: '窗口',
      role: 'windowMenu',
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// -------------------- 抢票成功 / 当月新增活动 → 系统通知 + 抢焦点窗口 --------------------
// 抽成内部函数,两个 IPC 通道共用:每个 BrowserWindow 独立触发
// (fromWebContents(event.sender) 找回发消息的窗口,多账号同时跑互不打扰)
// macOS 默认通知中心右上角、Windows 默认右下角,Windows 上需 setAppUserModelId
// 才能显示正确的应用名(否则会变成 "electron.app.xxx")
function focusWindowFromEvent(event) {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return null;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
  win.moveTop();
  // Windows 任务栏图标闪烁直到窗口获焦,作为额外提示
  win.flashFrame(true);
  return win;
}

function showSystemNotification({ event, payload, logTag, onClick }) {
  try {
    const title = String(payload?.title || '系统通知');
    const body = String(payload?.body || '');
    const handleClick = () => {
      focusWindowFromEvent(event);
      // 通道特定扩展(比如发 IPC 通知渲染端跳转/拉取),seckill 不传就不做
      try {
        onClick?.(event, payload);
      } catch (cbErr) {
        log(`${logTag} onClick error:`, cbErr?.message);
      }
    };
    if (Notification.isSupported()) {
      const n = new Notification({
        title,
        body,
        urgency: 'critical',
        timeoutType: 'never',
      });
      // 点击通知 → 抢回对应窗口(并按通道扩展)
      n.on('click', handleClick);
      n.show();
    }
    focusWindowFromEvent(event);
    log(`${logTag} notify: ${title} | ${body}`);
  } catch (e) {
    log(`${logTag} handler error:`, e?.message);
  }
}

ipcMain.on('seckill-success', (event, payload) => {
  showSystemNotification({ event, payload, logTag: 'seckill-success' });
});

// activity-new-listings 点击通知:除了抢焦点,还要通知渲染端跳转到活动列表
// 并触发一次拉取;渲染端监听 'activity-jump-to-list' 通道
ipcMain.on('activity-new-listings', (event, payload) => {
  showSystemNotification({
    event,
    payload,
    logTag: 'activity-new-listings',
    onClick: (e) => {
      e.sender.send('activity-jump-to-list', payload);
    },
  });
});

// -------------------- 生命周期 --------------------
app.whenReady().then(() => {
  setupAppMenu();
  createWindow();
});

app.on('window-all-closed', () => {
  // macOS 保持 app 运行(dock 图标可再次唤起);其他平台全部关闭就退出
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  // macOS dock 图标点击 + 没有窗口时,开一个新窗口
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on('before-quit', () => {
  if (localServer) {
    localServer.close();
    localServer = null;
    localServerPort = null;
  }
});
