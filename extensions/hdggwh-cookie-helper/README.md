# 票务工具 Cookie 助手（Chrome 扩展）MV3 · v1.4.0

> ⚠️ **DEPRECATED / 已弃用(2026-08)**
>
> Electron 桌面客户端已内置完整登录流程(`LoginRedirect` + `PhoneLoginPanel`),cookie 由 app 内的微信扫码 / 短信登录直接写入 `127.0.0.1`,**普通用户不再需要安装本扩展**。
>
> 本扩展**仅保留给 dev 浏览器调试场景**(在 `localhost:3000` 直接跑 React app、不走 Electron 时),以及当 app 内登录出现意外时的兜底通道。Electron 生产模式下,「从浏览器扩展自动获取」按钮已被 `src/components/CookiesDialog.js` 自动隐藏,不会再触发本扩展。
>
> 后续可以考虑彻底删除本目录(目前保留以备不时之需)。

## 作用

通过**双源合并**的方式读取 `hdwlszpt.bjhddsj.cn` 域下的 cookie，合并后推送到票务工具页面（`http://localhost:3000`）：

1. **`chrome.cookies` API**（含 httpOnly） —— 需要 `cookies` 权限 + 域的 `host_permissions`
2. **目标站 content script 的 `document.cookie`** —— 在 `hdwlszpt.bjhddsj.cn` 注入脚本，每 3 秒上报一次（含一切非 httpOnly cookie）

两路结果去重合并，是目前已知能稳定覆盖「httpOnly + 普通 cookie」混用的方案。

## 安装（开发模式）

1. 打开 Chrome，地址栏输入 `chrome://extensions/`
2. 右上角打开 **「开发者模式」** 开关
3. 点击 **「加载已解压的扩展程序」**
4. 选择本目录 `extensions/hdggwh-cookie-helper/`
5. 安装时会弹出权限请求，请仔细查看：
   - `Read and change your data on websites` → `cookies` 权限
   - `Read and change all your data on websites visited` → `host_permissions`（覆盖目标站）
   - **必须全部允许**
6. 安装完成后，扩展 icon 会出现在工具栏

## 使用

1. 在浏览器中**保持打开一个 `hdwlszpt.bjhddsj.cn` 标签页**（必须保持登录态）
2. 打开工具页 `http://localhost:3000`
3. 顶部点 **「从浏览器扩展自动获取」** → 自动填充 cookie 字符串
4. 保存后即可正常调用三个票务接口

## 调试

扩展包含完整的诊断日志。两个 console 分别看：

### A. Service Worker console（关键）

入口：`chrome://extensions/` → 本扩展 → 「Service worker」链接

```
[ticket-cookie-helper] SW top-level execute at ...        ← SW 启动
[ticket-cookie-helper] chrome.cookies API available: true ← cookies API 可用
[ticket-cookie-helper] chrome.permissions available: true
[ticket-cookie-helper] alarm: keep-alive at ...           ← 心跳（30s 一次，避免 SW 被终止）
[ticket-cookie-helper] onMessage: {"type":"TARGET_COOKIES_UPDATE",...} ← 收到目标站上报
[ticket-cookie-helper] TARGET_COOKIES_UPDATE from hdwlszpt.bjhddsj.cn cookies length = 193
```

### B. 目标站 Page console

入口：目标站页面 → DevTools → Console

```
[ticket-target-helper 19:23:01] injected into https://hdwlszpt.bjhddsj.cn/...
[ticket-target-helper 19:23:01] document.cookie length = 193
[ticket-target-helper 19:23:01] sent TARGET_COOKIES_UPDATE
```

每 3 秒一组。如果 `document.cookie length = 0`，说明目标站所有 cookie 都是 `httpOnly`，扩展只能走 `chrome.cookies` API。

## 故障排查

| 现象 | 原因 | 排查方法 |
|---|---|---|
| `chrome.runtime?.id` 在目标站页面是 `undefined` | **正常**：页面主世界本来就不暴露 chrome.runtime；不能据此判定扩展没装 | 不要用这条检查 |
| `window.__ticketTargetHelperLoaded` 在目标站是 `undefined` | **正常**：content script 跑在隔离世界，不向页面 window 暴露变量 | 改用 `document.documentElement.getAttribute('data-ticket-target-helper')` → 应为 `"1"` |
| 工具页点按钮一直 loading | 工具页 `content.js` 未注入 / 扩展升级后未刷新工具页 | F5 刷新工具页 |
| SW 启动后没 `onMessage` 日志 | 目标站标签页是扩展升级**之前**打开的，旧 content script 没 sendMessage | F5 刷新目标站 |
| `document.cookie length = 0` | 目标站关键 cookie 全是 `httpOnly`（如 `JSESSIONID` / `token`） | 改用 `DevTools → Network → Cookie 请求头 → 手动复制` 方案 |
| `chrome.cookies API available: false` | `cookies` 权限未授予 | `chrome://extensions/` → 详情 → 检查「Cookies」权限 |

### 关键背景知识（避免重复踩坑）

1. **MV3 Service Worker 是事件驱动的**。SW 不活跃时不会执行任何代码，需要消息/alarm 等事件唤醒。我们用 `chrome.alarms` 每 30 秒发一次心跳，保证 SW 常驻。
2. **Content script 跑在隔离世界（Isolated World）**。它的 `window.xxx = 1` 不能从页面 DevTools console 看到。检查注入要用 DOM 属性（如本扩展的 `data-ticket-target-helper`）或 postMessage。
3. **页面主世界没有 `chrome.runtime`**。所以在页面 console 手动跑 `chrome.runtime.sendMessage(...)` 会直接 `Cannot read properties of undefined`——这不是 bug，是 Chrome 的隔离设计。扩展内部通信必须从 content script（隔离世界）发起。
4. **扩展升级不会自动重新注入已打开页面的 content script**。每次升级 manifest 后，必须手动刷新目标站和工具页标签页，新脚本才会注入。

## 文件清单

- `manifest.json` —— MV3 配置（含 2 个 content_scripts：工具页 + 目标站、`alarms` 权限）
- `background.js` —— service worker，双源合并 + 心跳 + 诊断日志
- `content.js` —— 注入工具页（localhost:3000），postMessage 桥接
- `target-content.js` —— 注入目标站，每 3 秒上报 document.cookie
- `popup.html` / `popup.js` —— 扩展弹窗（手动测试用）

## 已知限制

- **httpOnly cookie 不能从 document.cookie 读到**，必须依赖 `chrome.cookies` API。如果用户所有关键 cookie 都是 httpOnly 且 chrome.cookies API 拿不到（极少数情况），本方案也会失败，只能走手动复制。
- **`__Host-` / `__Secure-` 前缀的 cookie** 需要 `Secure` + HTTPS，目标站可以拿到，但工具页（`http://localhost`）写入时会失败。
- **Cookie 的 `Domain` 属性** 在跨域（localhost → hdwlszpt.bjhddsj.cn）时浏览器会自动附加 `Domain=目标域`，由后端按域校验。如后端强校验 cookie 的 `Domain` 属性，本扩展方案不会触发该限制（因为是 cookies API 读到原始 cookie 后整体回填）。

## 升级日志

- **v1.4.0**（当前）：SW 增加心跳（alarms 每 30s）+ 启动/接收通用诊断日志
- **v1.3.0**：target-content.js 增加控制台诊断日志、DOM 属性标记
- **v1.2.0**：增加 target-content.js 实现双源合并
- **v1.1.0**：host_permissions 收紧到具体域
- **v1.0.0**：单源（chrome.cookies API）