// 解析 /Home/Calendar/getDay 接口返回的 HTML 文本
//
// 数据结构（按用户描述）：
//   每个 tr 行的最后两个 td 中查找 class="czimgbox" 的 div，
//   从该 div 的 onclick 中提取 window.open 内的 URL，URL ? 后的 id 即为 contentId。
//
// 示例 HTML：
//   <tr>
//     <td>...</td>
//     <td>
//       <div class="czimgbox"
//            onclick="javascript:window.open('new-zkdn-vue/PcDetails.html?id=134922');">
//         <p class="czimgtit">15</p>
//         <img src="/uploadfile//strfile/2026/0122/6971dd5999b68.png">
//         <p class="czbiaot">2026年西北旺镇…</p>
//         <div class="xfcyy"><p>2026年西北旺镇DIY生态海藻瓶手工活动</p></div>
//       </div>
//     </td>
//   </tr>
//
// 返回的每条记录：
//   { contentId, dayNum, title, img }

const ABSOLUTE_BASE = 'https://hdwlszpt.bjhddsj.cn';

// 将后端返回的相对路径（/uploadfile/...）转成可被 <img src> 直接使用的绝对 URL
export const toAbsoluteUrl = (path) => {
  if (!path || typeof path !== 'string') return '';
  if (/^https?:\/\//i.test(path)) return path;
  return `${ABSOLUTE_BASE}${path.startsWith('/') ? '' : '/'}${path}`;
};

// 从 onclick 字符串中提取 id=NUMBER，返回字符串（保持原样，避免精度丢失）
const extractContentId = (onclick) => {
  if (!onclick) return null;
  // 匹配 ?id=数字 或 &id=数字，避免误中其他参数（如 otherId）
  const m = onclick.match(/[?&]id=(\d+)/);
  return m ? m[1] : null;
};

// 从 .sybccbox > ul > li > a 这种结构里提取活动（href 含 id=NUMBER）
// 标题直接取 a 的文本；如果 a 在某个 td 内或 .sybccbox 内，尝试推断 dayNum
const extractFromUList = (doc) => {
  const items = [];
  const seen = new Set();
  // a 都在 class="sybccbox" 的 div 内
  const links = Array.from(
    doc.querySelectorAll('.sybccbox ul li a[href*="id="]'),
  );
  links.forEach((a) => {
    const href = a.getAttribute('href') || '';
    const m = href.match(/[?&]id=(\d+)/);
    if (!m) return;
    const contentId = m[1];
    if (seen.has(contentId)) return;
    seen.add(contentId);
    const title = a.textContent?.trim() || '';

    // 推断 dayNum：先看 td 祖先，没有再退回 .sybccbox 容器
    const dayNum =
      inferDayNumFromTd(a) || inferDayNumFromSybccbox(a);

    items.push({ contentId, dayNum, title, img: '' });
  });
  return items;
};

// 从 a 标签最近的 td 祖先里推断 dayNum
// 优先级：
//   1. td 里 .czimgtit 的数字
//   2. td 里非 a 子元素中第一个纯数字文本
const inferDayNumFromTd = (a) => {
  const td = a.closest('td');
  if (!td) return '';
  const czimgtit = td.querySelector('.czimgtit')?.textContent?.trim();
  if (czimgtit && /^\d+$/.test(czimgtit)) return czimgtit;
  const children = Array.from(td.children);
  for (const el of children) {
    if (el === a) continue;
    if (a.contains(el)) continue;
    const t = (el.textContent || '').trim();
    const m = t.match(/^\d{1,2}$/);
    if (m) return m[0];
  }
  for (const node of Array.from(td.childNodes)) {
    if (node.nodeType !== 3) continue;
    if (a.contains(node)) continue;
    const t = (node.textContent || '').trim();
    if (/^\d+$/.test(t)) return t;
  }
  return '';
};

// 从 .sybccbox 容器内推断 dayNum（兜底）
// 规则：sybccbox 下的第一个 <p> 元素包裹的数值就是对应日期
const inferDayNumFromSybccbox = (a) => {
  const box = a.closest('.sybccbox');
  if (!box) return '';
  const firstP = box.querySelector('p');
  if (!firstP) return '';
  const t = (firstP.textContent || '').trim();
  const m = t.match(/^\d+$/);
  return m ? m[0] : '';
};

// 从 div.czimgbox 里提取活动
const extractFromCzimgbox = (doc) => {
  const items = [];
  const boxes = Array.from(doc.querySelectorAll('div.czimgbox'));
  boxes.forEach((box) => {
    const contentId = extractContentId(box.getAttribute('onclick'));
    if (!contentId) return;

    const dayNum = box.querySelector('.czimgtit')?.textContent?.trim() || '';
    const imgRel = box.querySelector('img')?.getAttribute('src') || '';
    const titleFull = box.querySelector('.xfcyy p')?.textContent?.trim();
    const titleShort = box.querySelector('.czbiaot')?.textContent?.trim();
    const title = titleFull || titleShort || '';

    items.push({
      contentId,
      dayNum,
      title,
      img: toAbsoluteUrl(imgRel),
    });
  });
  return items;
};

export const parseCalendarHtml = (html) => {
  if (!html || typeof html !== 'string') return [];
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  // 先解析 czimgbox（更完整的字段），再补 ul/li/a（合并去重）
  const fromBoxes = extractFromCzimgbox(doc);
  const fromLinks = extractFromUList(doc);
  const seen = new Set(fromBoxes.map((b) => b.contentId));
  const merged = [...fromBoxes];
  fromLinks.forEach((it) => {
    if (!seen.has(it.contentId)) {
      merged.push(it);
      seen.add(it.contentId);
    }
  });

  // 调试日志：定位解析问题
  if (typeof console !== 'undefined') {
    const ulWithDay = fromLinks.filter((it) => it.dayNum).length;
    console.log(
      '[calendar] html length:', html.length,
      'czimgbox:', fromBoxes.length,
      'ul-link:', fromLinks.length,
      'ul-link有日期:', ulWithDay,
      'merged:', merged.length,
    );
    if (merged.length === 0) {
      console.log('[calendar] html preview:', html.slice(0, 800));
    }
    // 详细：每个 ul/li/a 的祖先上下文（排查 dayNum 推断）
    if (fromLinks.length > 0) {
      console.groupCollapsed('[calendar] ul-link 上下文（点击展开）');
      fromLinks.slice(0, 5).forEach((it, i) => {
        const a = doc.querySelector(
          `.sybccbox ul li a[href*="id=${it.contentId}"]`,
        );
        const box = a?.closest('.sybccbox');
        const td = a?.closest('td');
        const tr = a?.closest('tr');
        console.log(
          `[#${i}] contentId=${it.contentId} dayNum="${it.dayNum}"`,
        );
        if (box) {
          console.log('    sybccbox outerHTML:', box.outerHTML.slice(0, 400));
        }
        if (td) {
          console.log('    td outerHTML:', td.outerHTML.slice(0, 400));
        } else {
          console.log('    ⚠️ 没有 td 祖先');
        }
        if (tr) {
          console.log('    tr outerHTML:', tr.outerHTML.slice(0, 500));
        }
      });
      console.groupEnd();
    }
  }

  return merged;
};

export default parseCalendarHtml;