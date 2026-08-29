// 解析 /Member/Order/myOrder 返回的 HTML
//
// 真实节点结构（每个 .firstbk = 一个订单）：
//   <div class="firstbk">
//     <div class="ddtime">下单时间</div>
//     <div class="xxjbox">  ...活动信息(标题/封面)... </div>
//     <div class="xxjright">
//       <p>地址</p>
//       <p>时间</p>
//     </div>
//     <div class="pwxxbox">
//       <div class="kzbtngd" id="div0">
//         <div class="piaoq">                  ← 每张票一块
//           <div class="piaoqinbkn">
//             <div class="wsyztbox">
//               <input type="checkbox" value="xxx">   ← 只有「未使用」的票才有
//               <label>票 N</label>
//             </div>
//             <p class="yzmbhtt">验票码：xxx</p>     ← 显示用的验票码
//           </div>
//           <p class="bmr">购票人姓名</p>           ← 这张票的具体用户
//           <span class="ddzt">未使用</span>          ← 未使用
//           <!-- 或 <span>已退订</span>              ← 已使用/退订,无 class -->
//         </div>
//         <a class="tding" onclick="outordernew('40852','div0')">退订</a>
//       </div>
//     </div>
//   </div>
//
// 输出（结构化字段）：
//   {
//     orderTime:    string,
//     activity:     { title, image },            // .xxjbox
//     screening:    { address, datetime },        // .xxjright p[0] / p[1]
//     screeningsid: string,                      // outordernew 第一个数字参数
//     tickets: [
//       {
//         str,        // 退订字段:.wsyztbox input.value（已使用为空串）
//         code,       // 验票码:.yzmbhtt 去前缀后的文本
//         user,       // 用户:.bmr 文本（每张票独立,可能不同人）
//         status,     // 使用状态:.ddzt 文本 或 piaoq 内最后那个 span 文本
//         isUsed,     // 推导:无 checkbox input 或状态文本含"已使用/已退订/已验..."
//       },
//     ],
//   }

const ABSOLUTE_BASE = "https://hdwlszpt.bjhddsj.cn";

const toAbsoluteUrl = (path) => {
  if (!path || typeof path !== "string") return "";
  if (/^https?:\/\//i.test(path)) return path;
  return `${ABSOLUTE_BASE}${path.startsWith("/") ? "" : "/"}${path}`;
};

const normalizeText = (el) =>
  (el?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();

// .yzmbhtt 文本是 "验票码：x2088091941507985408",去掉前缀只留号码
const stripCodePrefix = (text) => {
  if (!text) return "";
  return text.replace(/^[^:：]+[:：]\s*/, "").trim();
};

// 屏幕 ID：.kzbtngd（或其内）最后一个 a 的 onclick 中 outordernew 的第一个数字参数
//   outordernew('40852','div0')
const extractScreeningsid = (kzbtngdEl) => {
  if (!kzbtngdEl) return "";
  const links = Array.from(kzbtngdEl.querySelectorAll("a"));
  if (links.length === 0) return "";
  const last = links[links.length - 1];
  const onclick = last.getAttribute("onclick") || "";
  const m = onclick.match(
    /outordernew\s*\(\s*['"]?(\d+)['"]?\s*,/i,
  );
  return m ? m[1] : "";
};

// 使用状态文本.优先取 .ddzt,若没有则取 piaoq 内最后一个 span 的文本
const extractStatusText = (piaoqEl) => {
  if (!piaoqEl) return "";
  const ddzt = piaoqEl.querySelector(".ddzt");
  if (ddzt) return normalizeText(ddzt);
  // 兜底:找 piaoq 直接子节点里的 span（不含 .bmr、.yzmbhtt 嵌套里的）
  const spans = Array.from(piaoqEl.querySelectorAll(":scope > span"));
  for (const sp of spans) {
    const t = normalizeText(sp);
    if (t) return t;
  }
  return "";
};

// 从 .piaoq 解析单张票
const extractTicket = (piaoqEl) => {
  if (!piaoqEl) return null;
  const wsyztbox = piaoqEl.querySelector(".wsyztbox");
  const input = wsyztbox?.querySelector('input[type="checkbox"], input');
  const str = (
    input?.getAttribute("value") ||
    input?.value ||
    ""
  ).trim();

  const codeRaw = normalizeText(piaoqEl.querySelector(".yzmbhtt"));
  const code = stripCodePrefix(codeRaw);

  const user = normalizeText(piaoqEl.querySelector(".bmr"));
  const status = extractStatusText(piaoqEl);

  // 已使用判定:
  //   1) 没有 checkbox input -> 已退订
  //   2) 状态文本含 已使用/已退订/已验/已核/已消/used/ysy
  const isUsed =
    !input ||
    /已使用|已退订|已验|已核|已消|used|ysy/i.test(status) ||
    /已使用|已退订|已验|已核|已消/.test(piaoqEl.textContent || "");

  return { str, code, user, status, isUsed };
};

// ---------- 活动信息（.xxjbox） ----------
const extractActivity = (box) => {
  if (!box) return { title: "", image: "" };
  let title = "";
  const titleEl = box.querySelector(
    'h1, h2, h3, h4, [class*="title" i], [class*="biaot" i], [class*="tit" i]',
  );
  if (titleEl) title = normalizeText(titleEl);
  if (!title) {
    const walker = box.ownerDocument?.createTreeWalker
      ? box.ownerDocument.createTreeWalker(box, 4)
      : null;
    if (walker) {
      let node = walker.nextNode();
      while (node) {
        const t = (node.nodeValue || "").trim();
        if (t) {
          title = t;
          break;
        }
        node = walker.nextNode();
      }
    }
  }
  const img = box.querySelector("img");
  const image = img ? toAbsoluteUrl(img.getAttribute("src") || "") : "";
  return { title, image };
};

// ---------- 场次信息（.xxjright） ----------
//   第一个 <p> = 地址；第二个 <p> = 时间
//   时间那块原始 HTML 通常用 <br> 把日期和时间切开,
//   textContent 不会把 <br> 当成分隔符,会导致 "2026-08-1414:00" 这种粘连。
//   这里克隆节点、把 <br> 替换成空格再取 textContent,得到 "2026-08-14 14:00"。
const extractScreening = (xxjrightEl) => {
  const empty = { address: "", datetime: "" };
  if (!xxjrightEl) return empty;
  const ps = Array.from(xxjrightEl.querySelectorAll("p"));
  const textWithBreaks = (el) => {
    if (!el || !el.ownerDocument) return normalizeText(el);
    const clone = el.cloneNode(true);
    clone
      .querySelectorAll("br")
      .forEach((br) => br.replaceWith(el.ownerDocument.createTextNode(" ")));
    return normalizeText(clone);
  };
  return {
    address: textWithBreaks(ps[0]),
    datetime: textWithBreaks(ps[1]),
  };
};

// ---------- 单个 firstbk 解析 ----------
const parseOrderBlock = (block) => {
  // .ddtime 文本可能是一段混合内容,例如:
  //   "订单号：8cef203cc328db40f11b263de0c4007f 订单时间：2026-08-14 11:25:15"
  // 也可能是 "2026-08-14 11:25:15" 纯时间。这里用宽松的日期时间正则抽出
  // 时间字符串(yyyy-MM-dd HH:mm:ss / yyyy/MM/dd HH:mm / yyyy年MM月dd日 HH:mm 等),
  // 抽不到再退化到去掉 "订单时间[:：]" 前缀的整段。
  const rawTime = block.querySelector(".ddtime")?.textContent?.trim() || "";
  const timeMatch = rawTime.match(
    /\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}(?:日)?\s+\d{1,2}:\d{2}(?::\d{2})?/,
  );
  const orderTime =
    timeMatch?.[0] ||
    rawTime.replace(/^(?:订单时间|下单时间)\s*[:：]\s*/, "");
  const activity = extractActivity(block.querySelector(".xxjbox"));
  const screening = extractScreening(block.querySelector(".xxjright"));

  // .kzbtngd 在 .pwxxbox 内,但也兼容没有 .pwxxbox 包裹的退化结构
  const kzbtngdEl =
    block.querySelector(".pwxxbox > .kzbtngd") ||
    block.querySelector(".kzbtngd");
  const screeningsid = extractScreeningsid(kzbtngdEl);

  const tickets = kzbtngdEl
    ? Array.from(kzbtngdEl.querySelectorAll(".piaoq"))
        .map(extractTicket)
        .filter(Boolean)
    : [];

  return { orderTime, activity, screening, screeningsid, tickets };
};

export const parseOrdersHtml = (html) => {
  if (!html || typeof html !== "string") return [];
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const blocks = Array.from(doc.querySelectorAll(".firstbk"));
  if (typeof console !== "undefined") {
    console.log(
      "[order] html length:",
      html.length,
      "firstbk count:",
      blocks.length,
    );
    if (blocks.length === 0) {
      console.log("[order] html preview:", html.slice(0, 800));
    }
  }
  return blocks.map(parseOrderBlock);
};

export default parseOrdersHtml;