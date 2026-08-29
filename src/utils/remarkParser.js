// 解析活动 remark 字段，提取"最多选择几个人"、"最多选择几个场次"。
// remark 文本格式可能多种多样（后端运营人员手填），尽量做模糊匹配。

const CHINESE_NUMS = {
  '零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4,
  '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10,
};

// 把 "一" / "二十" / "十五" 等转成阿拉伯数字。仅覆盖常见场景。
const chineseToNumber = (s) => {
  if (!s) return null;
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (CHINESE_NUMS[s] !== undefined) return CHINESE_NUMS[s];
  if (s.includes('十')) {
    const [a, b] = s.split('十');
    const tens = a === '' ? 1 : (CHINESE_NUMS[a] || 0);
    const ones = b ? (CHINESE_NUMS[b] || 0) : 0;
    return tens * 10 + ones;
  }
  return null;
};

// "1票" / "1张票" / "1人" / "1个人" / "一张票" / "两个人"
// 优先阿拉伯数字，再退化到中文数字
const matchCount = (text, units) => {
  const unitGroup = units.join('|');
  let m = text.match(new RegExp(`(\\d+)\\s*张?\\s*(?:${unitGroup})`));
  if (m) return parseInt(m[1], 10);
  m = text.match(new RegExp(`([一二三四五六七八九十两]+)\\s*张?\\s*(?:${unitGroup})`));
  if (m) return chineseToNumber(m[1]);
  return null;
};

// 兜底:"限报3张" / "最多2张" / "每人不超过2张" —— 只有"张"没有"票/人/个人"也认作票数
// 仅在"限/最多/不超过/允许/每人/每用户"等限定词后匹配,避免误匹配"1 张桌子"这类无关文本
const matchZhangOnly = (text) => {
  const m = text.match(
    /(?:限|最多|不超过|允许|每[人用户])\s*(\d+)\s*张(?![天人个票])/,
  );
  if (m) return parseInt(m[1], 10);
  const cn = text.match(
    /(?:限|最多|不超过|允许|每[人用户])\s*([一二三四五六七八九十两]+)\s*张(?![天人个票])/,
  );
  if (cn) return chineseToNumber(cn[1]);
  return null;
};

export const parseRemark = (remark) => {
  if (!remark || typeof remark !== 'string') {
    return { maxPersonCount: null, maxSessionCount: null, raw: '' };
  }
  // 人员限制单位：票 / 人 / 个人（一张票 = 一个人）
  let personCount = matchCount(remark, ['票', '个人', '人']);
  // 兜底:"限报 N 张"等仅有"张"的模式(语义上仍是票数限制)
  if (!Number.isFinite(personCount)) {
    personCount = matchZhangOnly(remark);
  }
  // 场次限制单位：场次 / 场
  const sessionCount = matchCount(remark, ['场次', '场']);
  return {
    maxPersonCount: personCount,
    maxSessionCount: sessionCount,
    raw: remark,
  };
};

export { matchCount, chineseToNumber, matchZhangOnly };

export default parseRemark;