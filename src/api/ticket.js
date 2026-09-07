import client from './client';
import dayjs from 'dayjs';

const BASE = '/hdggwh-os';

let __alerted = false;
export const getScreenList = (contentId) => {
  const cid = contentId == null ? "" : String(contentId);
  if (cid === "[object Object]" || (contentId && typeof contentId === "object")) {
    // eslint-disable-next-line no-console
    console.error("[api] getScreenList 收到对象 contentId!", {
      contentId,
      type: typeof contentId,
      constructorName: contentId?.constructor?.name,
      isArray: Array.isArray(contentId),
      keys: contentId && typeof contentId === "object" ? Object.keys(contentId) : null,
      proto: Object.getPrototypeOf(contentId)?.constructor?.name,
      entries: contentId && typeof contentId === "object"
        ? Object.fromEntries(Object.entries(contentId))
        : null,
      toJSON: typeof contentId?.toJSON === "function" ? "[has toJSON]" : "no toJSON",
      toStringResult: Object.prototype.toString.call(contentId),
      symbolProps: contentId && typeof contentId === "object"
        ? Object.getOwnPropertySymbols(contentId).map(String)
        : [],
    });
    if (typeof window !== "undefined") {
      window.__lastBadContentId = contentId;
    }
    throw new Error(
      `[api] getScreenList 收到非法 contentId (type=${typeof contentId}, ctor=${contentId?.constructor?.name}, toString=${Object.prototype.toString.call(contentId)})。请打开 DevTools Console 看完整对象,或在控制台输入 window.__lastBadContentId 查看。`,
    );
  }
  return client.get(`${BASE}/content/activity/screenList`, {
    params: { contentId: cid },
  });
};

export const getActivityInfo = (contentId) => {
  return client.get(`${BASE}/content/activity/activityInfo/_PUB`, {
    params: { contentId: String(contentId ?? "") },
  });
};

// 热门活动列表:GET /hdggwh-os/content/activity/activityList/_PUB
// 默认查询参数: type=0&timeGroup=0&issign=0&people=0&process=0&hot=0&rem=false
//   &perfseason=0&cycle=0&areaid=0&from=p&orderby=new
// 返回 { total, current, records: Activity[] },records 内含 contentId / title / ...
// pageSize 默认 30
export const getActivityList = ({ pageNo = 1, pageSize = 30 } = {}) => {
  return client.get(`${BASE}/content/activity/activityList/_PUB`, {
    params: {
      type: 0,
      timeGroup: 0,
      issign: 0,
      people: 0,
      process: 0,
      hot: 0,
      rem: "false",
      perfseason: 0,
      cycle: 0,
      areaid: 0,
      from: "p",
      orderby: "new",
      pageNo,
      pageSize,
    },
  });
};

export const getPersonalList = (contentId, screenId, { signal } = {}) => {
  return client.get(`${BASE}/content/activity/personalList`, {
    params: { contentId: String(contentId ?? ""), screenId: String(screenId ?? "") },
    signal,
  });
};

export const submitSeckill = (payload) => {
  return client.post(`${BASE}/ticket/startSeckill`, payload, {
    headers: { 'Content-Type': 'application/json' },
  });
};

// 检测登录态，命中 /sys/checkLogin/_PUB，返回当前用户 username / mobile
export const checkLogin = () => {
  return client.get(`${BASE}/sys/checkLogin/_PUB`);
};

// 我的积分：GET /Member/index/myIntegral，后端返回 text/html
// 解析出 .jftit（积分标题）和 .jfalert（积分规则）
export const getMyIntegral = () => {
  return client.get('/Member/index/myIntegral', {
    responseType: 'text',
    transformResponse: [(data) => data],
  });
};

// 活动评论 / 点赞：POST /home/home/Comment
// 服务端按内容评价打分,刷积分场景需要逐条 roomid 调用
// roomid = 活动 contentId；type=4（评论/点赞类）
// comment 末尾拼上秒级时间戳,避免服务端命中"重复评论"去重逻辑
export const postComment = (roomid) => {
  const ts = dayjs().format('YYYY-MM-DD HH:mm:ss');
  const form = new URLSearchParams();
  form.append('roomid', String(roomid));
  form.append('type', '4');
  form.append(
    'forward',
    'LzIwMjQvMDkyNy8xMjkzMzUuaHRtbA=='
  );
  form.append('comment', `海淀文旅经常组织丰富多彩的文化活动，值得点赞 [${ts}]`);
  form.append('img', '');
  form.append('file', '');
  form.append('star_num', '5');
  return client.post('/home/home/Comment', form, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
};

// 按月份查询活动日历，POST 到 /Home/Calendar/getDay
// 后端返回 text/html，需要客户端解析 DOM 提取 contentId
//   y  年（4 位，例如 2026）
//   m  月（1-12）
export const getCalendarDay = (year, month) => {
  const form = new URLSearchParams();
  form.append('y', String(year));
  form.append('m', String(month));
  return client.post('/Home/Calendar/getDay', form, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    responseType: 'text',
    transformResponse: [(data) => data],
  });
};

// 我的订单列表:GET /Member/Order/myOrder,后端返回 text/html
// 解析 .firstbk 节点下的 .ddtime / .xxjbox / .kzbtngd / .wsyztbox 等结构
export const getMyOrders = () => {
  return client.get('/Member/Order/myOrder', {
    responseType: 'text',
    transformResponse: [(data) => data],
  });
};

// 退票:POST /Member/Order/outcodenew
// 表单字段:
//   str          验票码,多条用英文逗号拼接(如 "8258023,8258024")
//   screeningsid 场次 ID(单值,与 str 中的验票码所属场次一致)
export const postRefund = ({ str, screeningsid }) => {
  const form = new URLSearchParams();
  form.append('str', String(str ?? ''));
  form.append('screeningsid', String(screeningsid ?? ''));
  return client.post('/Member/Order/outcodenew', form, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
};