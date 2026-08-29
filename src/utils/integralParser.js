// 解析 /Member/index/myIntegral 返回的 HTML
//   .jftit  - 积分标题节点,文本形如 "当前积分 1234" 或纯数字
//   .jfalert - 积分规则节点,保留 outerHTML 在 Modal 里渲染
export const parseIntegralHtml = (html) => {
  if (!html || typeof html !== "string") {
    return { pointsText: "", rulesHtml: "" };
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const titleEl = doc.querySelector(".jftit");
  const alertEl = doc.querySelector(".jfalert");
  // 去掉 .jfalertit 元素(常见是「标题/角标」类装饰,规则正文里不要)
  if (alertEl) {
    alertEl.querySelectorAll(".jfalertit").forEach((node) => node.remove());
  }
  return {
    pointsText: (titleEl?.textContent || "").trim(),
    rulesHtml: alertEl ? alertEl.innerHTML : "",
  };
};

// 从 .jftit 的文本里抠出第一个整数(允许千分位逗号 / 中文逗号 / 全角数字)
// 找不到返回 null
export const extractPointsNumber = (text) => {
  if (!text || typeof text !== "string") return null;
  const m = text.match(/[0-9][0-9,，０-９]*/);
  if (!m) return null;
  const cleaned = m[0].replace(/[,，]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
};

// 把积分规则 HTML 里的 script/style/on* 事件/javascript: 协议滤掉
// 不引 DOMPurify,内网自用工具足够防常见 XSS
export const sanitizeIntegralHtml = (html) => {
  if (!html || typeof html !== "string") return "";
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "");
};