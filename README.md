# 文旅票务辅助工具

React + Ant Design 实现的 PC 端小工具，用于把 `https://hdwlszpt.bjhddsj.cn/hdggwh-os` 的"选场次 → 选用户 → 提交订单"流程串联起来。

## 启动

```bash
cd 文旅票务
npm install
npm start
```

默认地址：`http://localhost:3000`

## Cookie 登录

**Electron 桌面客户端**:`npm run dist:all` 打 .dmg / .exe → 双击安装 → 启动后 app 内弹二维码 → 微信扫码登录。登录流程完全在 app 内完成,**普通用户无需任何额外操作**(无需装扩展、无需复制 cookie 头)。详见「使用步骤」第 1 步。

**dev 浏览器调试场景**(在 Chrome / Edge 里直接跑 React dev server,不走 Electron):

- **方式 A(已弃用)**:Chrome 扩展 `extensions/hdggwh-cookie-helper/` 双源合并读取 cookie → 推到工具页 `localhost:3000` 的「从浏览器扩展自动获取」按钮。⚠️ Electron 用户**不需要**这个扩展。
- **方式 B(兜底)**:登录 `https://hdwlszpt.bjhddsj.cn/new-zkdn-vue/PcActivity.html` → DevTools → Network → 任选 `hdggwh-os` 请求 → Copy request headers → 找到 `Cookie:` 一整行 → 粘贴到工具顶部输入框 → 保存。

> 「从浏览器扩展自动获取」按钮仅在 dev 浏览器模式下渲染(由 `window.electronEnv.isElectron` 判定);Electron 客户端下整个隐藏。

## 使用步骤

1. **登录**:
   - **Electron 用户**:首次启动会自动弹出二维码,微信扫码即可登录,后续免登录
   - **dev 浏览器用户**:打开工具页后顶部 Cookie 输入框 → 走上面「Cookie 登录」的 A/B 任一方式获取 → 保存
2. **第一步 - 选择场次**:填入 `contentId`,点击"获取场次"。下方以卡片列表展示场次,点击选中后"确认场次,进入下一步"。
3. **第二步 - 选择用户**:自动拉取该场次下的报名人员,表格支持多选。点击"确认人员,进入下一步"。
4. **第三步 - 提交订单**:核对入参后点击"确认提交订单"。调用 `startSeckill` 接口,返回结果以 JSON 形式展示在弹窗中。成功后会自动从抢票队列删除该活动并跳到该 Tab 验证订单(详见「我的订单」章节的「抢票成功的连锁反应」)。
5. **我的订单**(详见下文):浏览已抢到的订单,按需退订不需要的票。
6. **我的积分**(详见下文):查看当前积分、阅读积分规则、必要时使用 VIP 按钮批量刷积分。

## 我的订单

> Tab 名：「我的订单」。本质上是把 `https://hdwlszpt.bjhddsj.cn/Member/Order/myOrder` 这个 HTML 页面解析成结构化数据展示。

### 入口与基本流程

1. 顶栏点 **「我的订单」** Tab 进入
2. 页面加载时自动请求 `/Member/Order/myOrder`，把返回的 HTML 解析成订单数组
3. 每张订单独立成卡片，**一行显示 2 张**（桌面端宽度足够时；窗口过窄会自动塌缩成单列）
4. 顶部有 **「刷新」** 按钮，可强制重新拉取
5. **抢票成功后** 自动跳转到本 Tab：见下方「抢票成功的连锁反应」一节

### 抢票成功的连锁反应

在「我的预约」Tab 完成一次抢票后，**关闭成功弹窗** 会触发以下连锁：

1. 自动从抢票队列删除该活动（`App.js` 中 `handleSeckillSuccess` dispatch 一个 `REMOVE` action，删掉对应 queue）—— 任何授权都会执行
2. **如果当前授权开通了「我的订单」页签（`bulkRefund=true` 或管理员授权）**，自动跳转到 **「我的订单」** Tab，用户立刻能确认刚抢到的票是否已正确入库
3. **如果当前授权未开通「我的订单」**，则不跳转，仅顶部 toast 提示 `订单已提交,当前授权未开通「我的订单」页签,可在弹窗中查看结果`，避免切到一个菜单里点不到的 tab

错误弹窗则不会触发以上任何连锁。

### 卡片信息解读

每张订单卡片包含：

| 区域 | 内容 | 备注 |
|---|---|---|
| 封面 + 标题 | `img` + 活动标题 | 标题超出时省略号 + Tooltip |
| **「未使用」绿色小标签** | 仅可退场次卡片有，挂在标题正下方 | 是「这张卡里有未使用的票」的总标识 |
| 订单时间 | `2026-08-14 11:25:15` 形式 | 内联在 `📅 订单时间` 后面 |
| 地址 | 场次地址 | `📍` 图标 |
| 场次时间 | `📍` 时间 |
| 卡片右上角 | 「可退 N 张」+「N 张票」 | 「可退 N 张」**仅在部分票可退**时出现 |

> 三项信息条（订单时间/地址/场次时间）**单行三列等分宽度**，文字过长自动换行（中文按字符断行，不会撑破布局）。

### 视觉差异：可退 vs 已使用完毕

| 维度 | 可退场次卡片 | 已使用完毕卡片 |
|---|---|---|
| 标题下方 | 绿色「未使用」小标签 | 无 |
| 三项图标颜色 | 蓝色 `var(--tech-blue)` | 灰色 `var(--tech-text-faint)` |
| 卡片背景 | 白色 | 灰色 `#ecedf2` |
| 信息条 + 表头 | 默认浅灰 | 更深一档灰 `#dfe2e8` |
| 阴影 | 蓝色辉光 | 极淡灰 |

整体感觉：「可退卡片」明亮凸出、「已用完卡片」灰一档后置。

### 筛选与排序

顶部 Card 有两个开关：

- **「仅查看可退场次」**：勾选后只显示含「未使用」票的订单。空态文案自动切到「当前过滤下暂无仅查看可退场次 / 尝试关闭「仅查看可退场次」查看全部订单」
- **「全选可退票」**：一键勾选当前可见订单的全部未使用票

排序规则：可退场次**自动靠前**（JS sort 自 ES2019 起稳定，同组内保持原顺序）。即使没勾筛选开关，从上到下、从左到右也能快速定位可退订单。

### 退票流程

```
勾选可退票 → 顶部「退票 (N)」按钮 → 二次确认弹窗 → 「确认退订」
       └─────────────────────────────────────┘
                       │
              支持在弹窗内临时移除某些行
```

详细步骤：

1. **勾选**：每张订单卡片的第一列有 **本单全选** 复选框；也可以单独勾选每张票。已使用完毕的票**无 checkbox**，无法勾选。
2. **打开确认弹窗**：顶部点「退票 (N)」按钮（N = 已选张数）。弹窗宽度 90%，展示要退订的每张票明细（序号 / 活动 / 验票码 / 用户 / 场次 ID / 操作列）。
3. **临时调整**：在弹窗内点每行末的「移除」可临时取消勾选（不影响外层已选状态）；全部移除后确认按钮自动 disabled。
4. **确认退订**：点「确认退订」开始**逐张调用** `/Member/Order/outcodenew` 接口，每张间隔 **2 秒**（避免风控）。每张的入参：
   ```js
   { str: `${ticket.str},`, screeningsid: order.screeningsid }
   ```
   注意 `str` 末尾必须**带英文逗号**，这是后端约定。
5. **结果汇总**：弹窗关闭后顶部 toast 报告：`已退订 N 张` / `全部 N 张退订失败` / `完成 X/N 张，失败 Y 张`；同时**自动重新拉取**订单列表刷新数据。

### 数据解析（`src/utils/orderParser.js`）

源 HTML 用 `DOMParser` 解析后按 `.firstbk` 拆成订单块，每个块里再分别提取：

| 字段 | 来源 | 处理要点 |
|---|---|---|
| `orderTime` | `.ddtime` 文本 | 正则抽出 `yyyy-MM-dd HH:mm[:ss]`，避免把「订单号：xxx」也带出来 |
| `activity.{title,image}` | `.xxjbox` | 标题走 `h1-h4 / [class*=title]` 多种选择器兜底，封面 `src` 自动补全为绝对 URL |
| `screening.{address,datetime}` | `.xxjright p[0] / p[1]` | 克隆节点后把 `<br>` 替成空格再取 textContent，避免出现 `2026-08-1414:00` 这种粘连 |
| `screeningsid` | `.kzbtngd` 内最后一个 `<a>` 的 `onclick` | 正则匹配 `outordernew('40852','div0')` 第一个数字参数 |
| `tickets[]` | `.kzbtngd > .piaoq` | 每张票包含 str / code / user / status / isUsed |

`isUsed` 判定逻辑（任一满足即视为已使用）：
- 没有 `.wsyztbox input[type=checkbox]` —— 已退订
- 状态文本含 `已使用 / 已退订 / 已验 / 已核 / 已消 / used / ysy`（中英文 + 拼音前缀兜底）

### 接口清单

| 接口 | 用途 | 文件 |
|---|---|---|
| `GET /Member/Order/myOrder` | 拉取订单 HTML | `src/api/ticket.js` → `getMyOrders()` |
| `POST /Member/Order/outcodenew` | 退订单张票 | `src/api/ticket.js` → `postRefund({ str, screeningsid })` |

退订接口**不支持批量**（即使把多张票的 str 拼一起也只会退第一张），所以工具里走的是**循环逐张调用**方案。

## 我的积分

> Tab 名：「我的积分」。展示当前积分 + 积分规则 + 自动「刷积分」功能。

### 入口与基本流程

1. 顶栏点 **「我的积分」** Tab 进入
2. 页面加载时自动请求 `/Member/index/myIntegral`，解析 `.jftit`（积分标题）与 `.jfalert`（积分规则 HTML）
3. 顶部 Card 显示当前积分大数字 + 「积分规则」按钮 + 「获得更多积分」VIP 按钮
4. 切换 Tab 时**不卸载**本组件（仅 `display: none`），从而保证后台"刷积分"循环和进度条不被打断

> 实现细节：切到别的 Tab 时，本组件仍挂载在 DOM 中；`fetchIntegral` / `handleFarmPoints` 内部的 `useEffect` / `useState` 不会重新初始化。

### 显示当前积分

- 大字号（40px、700 weight、`var(--tech-blue)`）展示 `pointsNum`
- 解析失败时回退展示原始文本（如「当前积分 加载中…」）
- 解析规则支持：千分位逗号（`1,234`）、中文逗号（`1，234`）、全角数字（`１`）

### 查看积分规则

点击 **「积分规则」** 按钮，弹出 90% 宽 Modal：

- 内容是后端 `.jfalert` 节点的 `innerHTML`
- 注入远端样式表 `https://hdwlszpt.bjhddsj.cn/Public/home/css/updata.css`，**进入页面时挂载、离开时移除**（避免样式污染其它页面）
- 内置简易 XSS 过滤：剥掉 `<script>` / `<style>` / `on*` 事件属性 / `javascript:` 协议（内网自用工具，未引 DOMPurify）
- Modal 默认隐藏顶栏 footer

### 自动刷积分（VIP 按钮）

点击 **「获得更多积分」** 金色按钮，触发 `handleFarmPoints`：

1. **收集 roomid** —— 按月份向上回溯调用 `/Home/Calendar/getDay` 拿活动列表，**最多回溯 24 个月**，收集最多 **200 条不重复**的 `contentId` 作为 roomid
2. **逐条评论** —— 每条调用 `/home/home/Comment`，间隔 **2 秒**（防风控）

   入参（form-urlencoded）：
   ```
   roomid=<contentId>
   type=4                              # 评论/点赞类
   forward=LzIwMjQvMDkyNy8xMjkzMzUuaHRtbA==
   comment=很好棒的活动，给举办方点赞 [2026-08-14 11:25:15]  # 末尾拼秒级时间戳,避免去重
   img=&file=
   star_num=5
   ```
3. **进度显示** —— 顶部进度条 + `当前 N / 总数 M` 实时刷新
4. **可停止** —— 进度区右侧有「停止」按钮，设 `farmCancelRef.current = true`，当前请求结束后跳出循环
5. **结束后** 自动 `fetchIntegral()` 刷新当前积分值，结果通过 toast 报告：`完成 X 条评论,失败 Y 条` 或 `已停止,完成 X 条,失败 Y 条`

> 如果近 24 个月没活动，提示「近 24 个月暂无活动」，不会真去请求 `Comment` 接口。

### 接口清单

| 接口 | 用途 | 文件 |
|---|---|---|
| `GET /Member/index/myIntegral` | 拉取积分 HTML | `src/api/ticket.js` → `getMyIntegral()` |
| `POST /Home/Calendar/getDay` | 按月份查活动列表 | `src/api/ticket.js` → `getCalendarDay(y, m)` |
| `POST /home/home/Comment` | 评论/点赞（刷积分场景的"工具动作"） | `src/api/ticket.js` → `postComment(roomid)` |

## 抢票成功弹窗：撒花效果

成功弹窗顶部挂了一个 `<Confetti>` 组件（`src/components/Confetti.js`），0 新依赖：

- 60 个粒子，每个随机分配角度、距离、颜色（7 色）、大小、延迟、时长
- ~35% 概率用 emoji（🎉 🎊 ✨ 🎈 ⭐），其余是彩色小方块
- CSS `@keyframes confetti-fly` 走「放射 → 受重力下落 → 渐隐」三段动画，1.5-2.5 秒播完自动消失
- 仅在 `SuccessModal` 挂载，错误弹窗不挂



每张订单卡片包含：

| 区域 | 内容 | 备注 |
|---|---|---|
| 封面 + 标题 | `img` + 活动标题 | 标题超出时省略号 + Tooltip |
| **「未使用」绿色小标签** | 仅可退场次卡片有，挂在标题正下方 | 是「这张卡里有未使用的票」的总标识 |
| 订单时间 | `2026-08-14 11:25:15` 形式 | 内联在 `📅 订单时间` 后面 |
| 地址 | 场次地址 | `📍` 图标 |
| 场次时间 | `📍` 时间 |
| 卡片右上角 | 「可退 N 张」+「N 张票」 | 「可退 N 张」**仅在部分票可退**时出现 |

> 三项信息条（订单时间/地址/场次时间）**单行三列等分宽度**，文字过长自动换行（中文按字符断行，不会撑破布局）。

### 视觉差异：可退 vs 已使用完毕

| 维度 | 可退场次卡片 | 已使用完毕卡片 |
|---|---|---|
| 标题下方 | 绿色「未使用」小标签 | 无 |
| 三项图标颜色 | 蓝色 `var(--tech-blue)` | 灰色 `var(--tech-text-faint)` |
| 卡片背景 | 白色 | 灰色 `#ecedf2` |
| 信息条 + 表头 | 默认浅灰 | 更深一档灰 `#dfe2e8` |
| 阴影 | 蓝色辉光 | 极淡灰 |

整体感觉：「可退卡片」明亮凸出、「已用完卡片」灰一档后置。

### 筛选与排序

顶部 Card 有两个开关：

- **「仅查看可退场次」**：勾选后只显示含「未使用」票的订单。空态文案自动切到「当前过滤下暂无仅查看可退场次 / 尝试关闭「仅查看可退场次」查看全部订单」
- **「全选可退票」**：一键勾选当前可见订单的全部未使用票

排序规则：可退场次**自动靠前**（JS sort 自 ES2019 起稳定，同组内保持原顺序）。即使没勾筛选开关，从上到下、从左到右也能快速定位可退订单。

### 退票流程

```
勾选可退票 → 顶部「退票 (N)」按钮 → 二次确认弹窗 → 「确认退订」
       └─────────────────────────────────────┘
                       │
              支持在弹窗内临时移除某些行
```

详细步骤：

1. **勾选**：每张订单卡片的第一列有 **本单全选** 复选框；也可以单独勾选每张票。已使用完毕的票**无 checkbox**，无法勾选。
2. **打开确认弹窗**：顶部点「退票 (N)」按钮（N = 已选张数）。弹窗宽度 90%，展示要退订的每张票明细（序号 / 活动 / 验票码 / 用户 / 场次 ID / 操作列）。
3. **临时调整**：在弹窗内点每行末的「移除」可临时取消勾选（不影响外层已选状态）；全部移除后确认按钮自动 disabled。
4. **确认退订**：点「确认退订」开始**逐张调用** `/Member/Order/outcodenew` 接口，每张间隔 **2 秒**（避免风控）。每张的入参：
   ```js
   { str: `${ticket.str},`, screeningsid: order.screeningsid }
   ```
   注意 `str` 末尾必须**带英文逗号**，这是后端约定。
5. **结果汇总**：弹窗关闭后顶部 toast 报告：`已退订 N 张` / `全部 N 张退订失败` / `完成 X/N 张，失败 Y 张`；同时**自动重新拉取**订单列表刷新数据。

### 数据解析（`src/utils/orderParser.js`）

源 HTML 用 `DOMParser` 解析后按 `.firstbk` 拆成订单块，每个块里再分别提取：

| 字段 | 来源 | 处理要点 |
|---|---|---|
| `orderTime` | `.ddtime` 文本 | 正则抽出 `yyyy-MM-dd HH:mm[:ss]`，避免把「订单号：xxx」也带出来 |
| `activity.{title,image}` | `.xxjbox` | 标题走 `h1-h4 / [class*=title]` 多种选择器兜底，封面 `src` 自动补全为绝对 URL |
| `screening.{address,datetime}` | `.xxjright p[0] / p[1]` | 克隆节点后把 `<br>` 替成空格再取 textContent，避免出现 `2026-08-1414:00` 这种粘连 |
| `screeningsid` | `.kzbtngd` 内最后一个 `<a>` 的 `onclick` | 正则匹配 `outordernew('40852','div0')` 第一个数字参数 |
| `tickets[]` | `.kzbtngd > .piaoq` | 每张票包含 str / code / user / status / isUsed |

`isUsed` 判定逻辑（任一满足即视为已使用）：
- 没有 `.wsyztbox input[type=checkbox]` —— 已退订
- 状态文本含 `已使用 / 已退订 / 已验 / 已核 / 已消 / used / ysy`（中英文 + 拼音前缀）

### 接口清单

| 接口 | 用途 | 文件 |
|---|---|---|
| `GET /Member/Order/myOrder` | 拉取订单 HTML | `src/api/ticket.js` → `getMyOrders()` |
| `POST /Member/Order/outcodenew` | 退订单张票 | `src/api/ticket.js` → `postRefund({ str, screeningsid })` |

退订接口**不支持批量**（即使把多张票的 str 拼一起也只会退第一张），所以工具里走的是**循环逐张调用**方案。

> 浏览器出于安全考虑，禁止 JS 通过 `fetch` / `axios` 等设置 `Cookie` 请求头（即便显式 `headers: { Cookie: '...' }` 也会被忽略）。

所以本工具的实现方式是：

1. 解析用户粘贴的字符串为 `name=value` 列表（自动剥离 `Cookie:` 前缀和 `path/domain/expires` 等属性）；
2. 通过 `document.cookie = "name=value; path=/"` 写入当前 `localhost` 域；
3. 浏览器发请求时自动带上这些 cookie；
4. CRA proxy（`webpack-dev-server` + `http-proxy-middleware`）将 cookie 头原样转发到 `hdwlszpt.bjhddsj.cn`。

保存后会显示"当前浏览器已生效 cookie 数"，可据此确认是否写入成功。

### 注意事项
- `__Host-` / `__Secure-` 前缀的 cookie 必须 `Secure` + HTTPS，本工具在 `http://localhost` 下会被浏览器拒绝写入。如目标域使用了这类 cookie，请改用浏览器原页面进行操作。
- 若后端校验 cookie 的 `Domain` 属性，必须从 `hdwlszpt.bjhddsj.cn` 域名访问才能通过。这种情况本工具无法绕过，需要改为"自己写 Node 中间层代理"方案。

## 跨域说明

- 本工具 dev 模式下通过 `package.json` 的 `proxy` 字段将所有 `/hdggwh-os/**` 请求转发到目标域名，避免浏览器 CORS 限制。
- 生产部署需要自行配置 nginx / 反向代理到 `https://hdwlszpt.bjhddsj.cn`。

## 常见错误与解决

### "Token失效，请重新登录！"

- **Electron 客户端**:顶部「切换账号」下拉 → 重新走 app 内登录流程
- **dev 浏览器**:目标站 cookie 已过期或不正确。回目标站标签页刷新 → 重新登录 → 再次点「自动获取」,或粘贴新的 Cookie 字符串到顶部输入框 → 保存

### (dev 浏览器场景)工具页点「从浏览器扩展自动获取」一直 loading

> 仅 dev 浏览器模式有效,Electron 客户端已自动隐藏此入口。

- 工具页 `content.js` 失效。F5 刷新工具页
- 检查扩展是否仍启用:`chrome://extensions/` → 本扩展 → 「已启用」开关

### (dev 浏览器场景)工具页拿到 0 条 cookie / 提示「未找到目标域 cookie」

> 仅 dev 浏览器模式有效。

- 目标站标签页未打开或未登录
- 扩展 host_permissions 没生效:移除并重新加载扩展
- 目标站所有 cookie 都是 httpOnly 且 `chrome.cookies` API 也拿不到(极少见)→ 改走手动复制
- 打开 Service worker console 看日志:`chrome://extensions/` → 本扩展 → 「Service worker」链接

### 内容脚本 / 扩展开发的常见陷阱(dev 浏览器模式)

> 这些只对维护 `extensions/hdggwh-cookie-helper/` 的开发者有意义,普通用户可跳过。

- **content script 跑在隔离世界**:`window.xxx = 1` 不能从页面 DevTools console 看到
- **页面主世界没有 `chrome.runtime`**:在页面 console 手动跑 `chrome.runtime.sendMessage` 会直接 `Cannot read properties of undefined`
- **MV3 service worker 是事件驱动的**:默认不活跃,需要消息/alarm 唤醒
- **扩展升级不会自动重新注入已打开页面的 content script**:每次升级 manifest 后必须手动刷新目标站和工具页

详细说明见 `extensions/hdggwh-cookie-helper/README.md` 的「故障排查」章节。

## 打包桌面客户端（Electron）

工具已经打包成 Electron 桌面应用，支持 Mac / Windows / Linux。

### 多窗口 / 多账号

桌面客户端支持打开多个窗口同时登录不同账号。实现要点（`electron/main.js`）：

- 每个 BrowserWindow 用**独立的 session 分区**（`win-<UUID>`，不带 `persist:` 前缀 → 进程退出后清空，避免上次账号串号）
  → cookies / localStorage / cache 全隔离
- React 代码零改动：`localStorage` 里的授权码、`document.cookie` 写入的用户态，都是浏览器原生按 session 分区存的
- 本地代理层（`127.0.0.1:随机端口`）仍是**单例共享** —— 代理层无状态，cookies 由请求所属窗口的 session 天然带过来
- 打开新窗口的方式：菜单 **文件 → 新建窗口** 或快捷键 **Cmd+N / Ctrl+N**
- 窗口标题带序号：`文旅票务 · 抢票终端 · 窗口 N`，每个窗口位置错开 30px 避免完全重叠
- 每个窗口的授权激活也是独立的（localStorage 隔离），一张授权码可在 N 个窗口分别激活（目前没有"1 设备"服务端校验）

### 1. Dev 模式（边开发边调试）

```bash
nvm use 20          # electron-builder 要求 Node 20+
npm install
npm run electron-dev
```

会自动起 React dev server (3000) + Electron 窗口，DevTools 自动打开。改了 React 代码热更新，改了 `electron/main.js` 需要重启。

### 2. 生产模式（生成可分发的客户端）

```bash
nvm use 20

# 一键打包当前平台（macOS 自动 .app / .dmg，Windows 自动 NSIS .exe，Linux 自动 AppImage）
npm run dist

# 按需打特定平台
npm run dist -- --mac       # Mac
npm run dist -- --win       # Windows
npm run dist -- --linux     # Linux

# ⭐ 一键打包 mac + windows 两个版本（推荐）
npm run dist:all
```

> **重要**：`npm run dist` 内部会先 `npm run build`（重新构建 React 到 `build/`）再调用 `electron-builder`。
>
> **永远不要单独跑 `electron-builder --dir --mac`** —— 那会跳过 build，直接打进过期的 `build/` 目录，导致样式/功能缺失。

### 3. 产物位置

```
dist/
├── mac/
│   ├── 文旅票务.app/                 # 目录版，macOS 直接双击启动
│   └── 文旅票务-0.1.0.dmg            # 安装包版（如选了 dmg target）
├── win-unpacked/                     # Windows 目录版
│   └── 文旅票务.exe
├── win/                              # Windows NSIS 安装包
│   └── 文旅票务 Setup 0.1.0.exe
└── linux-unpacked/
    └── 文旅票务-0.1.0.AppImage
```

### 4. 本地启动目录版（自测）

```bash
# macOS
open dist/mac/文旅票务.app

# 或直接跑二进制（终端能看 stdout/stderr）
dist/mac/文旅票务.app/Contents/MacOS/文旅票务
```

### 5. 未签名应用的运行问题

`npm run dist` 默认**不做代码签名**（需要 Apple / Windows 证书）。后果：

- **macOS**：双击 .app 弹出「无法验证开发者」或「已阻止使用 文旅票务」。
  - `xattr -cr dist/mac/文旅票务.app`（清掉 quarantine 标记）
  - 或「系统设置 → 隐私与安全性 → 仍要打开」
- **Windows**：SmartScreen 弹窗 → 「更多信息 → 仍要运行」

正式签名见 [electron-builder 代码签名文档](https://www.electron.build/code-signing.html)。

### 6. 日常修改 → 重新生成客户端

源码修改后重新生成客户端的标准流程：

```bash
# 1. 切换 Node 版本（每次新 shell 都要做）
nvm use 20

# 2. 改了 src/** 后直接打包（会自动 build React）
npm run dist:all              # ⭐ 一键打包 mac + windows 两个版本
# 或单独打包
npm run dist -- --mac         # 只打 Mac
npm run dist -- --win         # 只打 Windows

# 3. 改了 package.json / electron/** / 新增依赖后
npm install
npm run dist:all

# 4. 把新产物给用户
#    Mac:      dist/文旅票务-0.1.0.dmg  /  dist/文旅票务-0.1.0-arm64.dmg
#    Windows:  dist/文旅票务 Setup 0.1.0.exe
```

`npm run dist:all` 实际调用 `scripts/build-desktop.sh`，内部：

1. 检查 Node 版本（< 18 直接报错提示 `nvm use 20`）
2. 清掉旧 `dist/`
3. `npm run build` 重 build React
4. 设 `ELECTRON_MIRROR`（国内镜像，加速下载）
5. `electron-builder --mac --win` 同时打两个平台

### 7. 故障排查

#### 7.1 进程跑着但窗口看不到

通常窗口被创建到了不在当前 Space 的外接显示器。修复 `electron/main.js` 的 `BrowserWindow` 配置，显式 `show: true` + 主屏坐标：

```js
const { screen } = require('electron');
const display = screen.getPrimaryDisplay();
const { width: sw, height: sh } = display.workAreaSize;

mainWindow = new BrowserWindow({
  show: true,
  x: Math.round((sw - 1440) / 2),
  y: Math.round((sh - 900) / 2),
  ...
});
```

#### 7.2 主进程启动后立刻退出 / 看不到窗口

主进程崩溃会在 `~/Library/Application Support/<appName>/electron.log` 留日志（macOS）。常见原因：

- 生产模式 `require()` 了一个 devDependency（devDep 默认不会被 electron-builder 打进 asar）
  - 例：`require('electron-is-dev')` ❌ → 用 `app.isPackaged` ✓
- `package.json` 的 `build.files` 没覆盖到当前文件

```bash
# macOS 看主进程日志
cat ~/Library/Application\ Support/ticket-tool/electron.log
```

#### 7.3 打包后样式 / 功能丢失（变成"初始版本"）

**99% 是 `build/` 目录过期**。手动跑 `electron-builder --dir --mac` 会跳过 build、打进旧 build。修法：

```bash
npm run build && npm run dist -- --mac
```

#### 7.4 `Cannot find module 'node:url'`

Node 版本太低（< 16）。`electron-builder` 24 要求 Node 18+。用 nvm 切到 20：

```bash
nvm use 20
node -v
```

## 目录

```
src/
├── api/
│   ├── client.js       # axios 实例（带 withCredentials）
│   └── ticket.js       # 所有接口封装（含 getMyOrders / postRefund / getMyIntegral / postComment / getCalendarDay）
├── context/
│   └── CookieContext.js  # cookies 状态 + localStorage + document.cookie 同步
├── utils/
│   ├── cookieFetcher.js    # [DEPRECATED] dev 浏览器模式下的 Chrome 扩展通信;Electron 已不再需要
│   ├── orderParser.js      # 我的订单 HTML 解析器
│   ├── integralParser.js   # 我的积分 HTML 解析器（含 XSS 过滤）
│   └── calendarParser.js   # 按月活动日历 HTML 解析器
├── components/
│   ├── CookieBar.js          # 顶部 cookies 输入 + 自动获取按钮
│   ├── Step1ScreenList.js    # 场次卡片
│   ├── Step2PersonalList.js  # 用户表格
│   ├── Step3SubmitOrder.js   # 订单提交（含撒花效果 / 成功后自动跳订单）
│   ├── MyOrdersPage.js       # 我的订单 Tab（卡片列表 / 筛选 / 退票流程）
│   ├── MyIntegralPage.js     # 我的积分 Tab（积分展示 / 规则 / 刷积分）
│   └── Confetti.js           # 撒花组件（CSS 动画，0 依赖）
├── App.js              # 主编排（Steps 横向三步 + 5 个 Tab）
└── index.js            # 入口

extensions/
└── hdggwh-cookie-helper/  # [DEPRECATED] Chrome 扩展,Electron 客户端不再依赖;仅 dev 浏览器模式可作为 cookie 获取兜底
```
