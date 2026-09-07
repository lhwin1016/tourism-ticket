import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Empty,
  Input,
  Radio,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from "antd";
import {
  CalendarOutlined,
  LeftOutlined,
  RedoOutlined,
  RightOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { getCalendarDay } from "../api/ticket";
import { parseCalendarHtml } from "../utils/calendarParser";

const { Text } = Typography;

const getWeekday = (y, m, dayNum) => {
  const n = parseInt(dayNum, 10);
  if (!Number.isFinite(n) || n < 1 || n > 31) return null;
  const d = new Date(y, m - 1, n);
  if (Number.isNaN(d.getTime())) return null;
  return d.getDay(); // 0=周日, 6=周六
};

const WEEK_HEADERS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

// sessionStorage key：保存活动列表的状态，让 Tab 切换回来时不丢数据
const STORAGE_KEY = "ticket_activity_list_state";

const loadStoredState = () => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

// 把 localStorage 里的 cookies 字符串写到当前 origin 的 document.cookie
// 让 iframe 加载同源路径时浏览器自动带上 Cookie header
const injectCookiesToDocument = () => {
  if (typeof document === "undefined") return;
  const stored = localStorage.getItem("ticket_cookies");
  if (!stored) return;
  stored.split(/;\s*/).forEach((pair) => {
    if (!pair) return;
    const eq = pair.indexOf("=");
    if (eq <= 0) return;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!name) return;
    // path=/ 让所有路径（包括 iframe 加载的）都能访问
    document.cookie = `${name}=${value}; path=/`;
  });
};

const ActivityListPage = ({
  onPick,
  previewItem,
  setPreviewItem,
  onItemsRefreshed,
  onClearHighlight,
  listRefreshTick = 0,
  highlightIds,
  pendingPreviewCid,
  onPendingPreviewConsumed,
}) => {
  // 初始化时读一次存储（用 ref 避免 useState 懒初始化函数在每次 render 时跑）
  const storedRef = useRef(loadStoredState());

  const [date, setDate] = useState(() =>
    storedRef.current?.date ? dayjs(storedRef.current.date) : dayjs(),
  );
  const [items, setItems] = useState(() => storedRef.current?.items || []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [queriedMonth, setQueriedMonth] = useState(
    () => storedRef.current?.queriedMonth || null,
  ); // {y, m}
  // 周末/工作日筛选：all=全部, weekend=仅周末, weekday=仅工作日
  const [dayFilter, setDayFilter] = useState(
    () => storedRef.current?.dayFilter || "all",
  );
  // 关键词筛选：按输入框内容过滤 title
  const [keywordFilter, setKeywordFilter] = useState(
    () => storedRef.current?.keywordFilter || "",
  );


  // state 变化时同步到 sessionStorage（loading 不持久）
  useEffect(() => {
    try {
      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          date: date.toISOString(),
          items,
          queriedMonth,
          dayFilter,
          keywordFilter,
        }),
      );
    } catch {
      // 写入失败（quota 等）静默忽略
    }
  }, [date, items, queriedMonth, dayFilter, keywordFilter]);

  // 选择月份即自动查询；首次进入也是 date 变化触发
  useEffect(() => {
    if (!date) return;
    const y = date.year();
    const m = date.month() + 1;
    // 已经是该月份的结果就不重查（避免刚查完又触发一次）
    if (queriedMonth && queriedMonth.y === y && queriedMonth.m === m) return;
    handleQuery();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, queriedMonth]);

  // items / queriedMonth 一旦确定就同步给 App:
  // - handleQuery 写完后会触发这里
  // - sessionStorage 恢复的 items + queriedMonth(刷新页面场景)也会触发这里
  // 缺这一步会导致刷新后打开弹窗看不到上下按钮(tabItemsByTab["activities"] 是空的)
  useEffect(() => {
    if (!queriedMonth) return;
    onItemsRefreshed?.({
      y: queriedMonth.y,
      m: queriedMonth.m,
      items,
    });
  }, [items, queriedMonth, onItemsRefreshed]);

  // App 层点击"新增活动通知"时:递增 listRefreshTick 触发一次强制拉取(不论 queriedMonth 是否对应当前月)
  useEffect(() => {
    if (!listRefreshTick) return; // 0 = 初始挂载,不触发
    handleQuery();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listRefreshTick]);

  // App 端点击通知时设了 pendingPreviewCid,期望拉完列表后自动打开对应活动预览。
  // 拉完后(queriedMonth + items 就绪)若 cid 在 items 里就调 setPreviewItem 弹窗,
  // 并通知 App 清掉 pending,避免下次切月 / 翻页时旧 cid 误触发
  useEffect(() => {
    if (!pendingPreviewCid || !queriedMonth) return;
    const found = items.find(
      (it) => it && String(it.contentId ?? "") === String(pendingPreviewCid),
    );
    if (!found) return;
    setPreviewItem(found);
    onPendingPreviewConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPreviewCid, queriedMonth, items]);

  // 过滤单条活动（用于筛选按钮 + 日历 cell 渲染）
  const passesDayFilter = (it, y, m) => {
    if (dayFilter === "all") return true;
    if (!it.dayNum) return true;
    const wd = getWeekday(y, m, it.dayNum);
    if (wd === null) return true;
    return dayFilter === "weekend" ? wd === 0 || wd === 6 : wd !== 0 && wd !== 6;
  };

  // 关键词筛选：title 包含 keywordFilter 即通过（区分大小写，沿用源数据原文）
  const passesKeywordFilter = (it) => {
    if (!keywordFilter) return true;
    return typeof it.title === "string" && it.title.includes(keywordFilter);
  };

  // 日历网格：weeks[行][列]，每格 {dayNum, items} 或 null（空格）
  const calendarWeeks = useMemo(() => {
    if (!queriedMonth) return [];
    const { y, m } = queriedMonth;
    // 按 dayNum 分组
    const byDay = new Map();
    items.forEach((it) => {
      if (!it.dayNum) return;
      const n = parseInt(it.dayNum, 10);
      if (!Number.isFinite(n)) return;
      const key = String(n);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key).push(it);
    });
    // JS getDay: 0=周日, 1=周一 ... 6=周六 → 转成 [周一=0, ..., 周日=6]
    const firstDayJs = new Date(y, m - 1, 1).getDay();
    const firstDayIndex = firstDayJs === 0 ? 6 : firstDayJs - 1;
    const lastDay = new Date(y, m, 0).getDate();

    const weeks = [];
    let week = new Array(firstDayIndex).fill(null);
    for (let d = 1; d <= lastDay; d++) {
      if (week.length === 7) {
        weeks.push(week);
        week = [];
      }
      week.push({ dayNum: d, items: byDay.get(String(d)) || [] });
    }
    while (week.length < 7 && week.length > 0) week.push(null);
    if (week.length > 0) weeks.push(week);
    return weeks;
  }, [items, queriedMonth]);

  // 头部统计用的过滤总数
  const filteredCount = useMemo(() => {
    if (!queriedMonth) return 0;
    return items.filter(
      (it) =>
        passesDayFilter(it, queriedMonth.y, queriedMonth.m) &&
        passesKeywordFilter(it),
    ).length;
  }, [items, dayFilter, keywordFilter, queriedMonth]);

  // 今天的日历单元索引（仅当查询的就是当前月时高亮）
  const todayInfo = useMemo(() => {
    if (!queriedMonth) return null;
    const now = new Date();
    if (now.getFullYear() !== queriedMonth.y || now.getMonth() + 1 !== queriedMonth.m) {
      return null;
    }
    return now.getDate();
  }, [queriedMonth]);

  const handleQuery = async (opts = {}) => {
    if (!date) {
      message.warning("请先选择年月");
      return;
    }
    const y = date.year();
    const m = date.month() + 1;
    setLoading(true);
    setError("");
    setItems([]);
    try {
      const { data } = await getCalendarDay(y, m);
      console.log("[ActivityList] raw data:", {
        type: typeof data,
        length: typeof data === "string" ? data.length : "(not string)",
        preview:
          typeof data === "string"
            ? data.slice(0, 300)
            : JSON.stringify(data).slice(0, 300),
      });
      const list = parseCalendarHtml(data);
      setItems(list);
      setQueriedMonth({ y, m });
      // baseline / 同步 siblingItems 由 items / queriedMonth 变化的 useEffect 统一触发
      // 只有用户主动点"查询"按钮才清红框 —— 通知点击跳转 / 自动换月触发的
      // handleQuery 不能清,否则用户看不到红框
      if (opts.clearHighlight) onClearHighlight?.();
      if (list.length === 0) {
        message.info(`${y}年${m}月暂无活动`);
      } else {
        message.success(`查询到 ${list.length} 个活动`);
      }
    } catch (err) {
      const msg = err?.message || "请求失败";
      setError(msg);
      message.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handlePick = (item) => {
    // 把 localStorage 里的 cookies 同步到 document.cookie，
    // 这样后续同源的 activityInfo 等接口才能带上登录态
    injectCookiesToDocument();
    setPreviewItem(item);
  };


  const goGrabFromPreview = () => {
    if (!previewItem) return;
    const id = previewItem.contentId;
    console.log("[ActivityList] goGrabFromPreview", {
      id,
      type: typeof id,
      ctor: id?.constructor?.name,
      previewItemContentId: previewItem.contentId,
      previewItemKeys: previewItem ? Object.keys(previewItem) : null,
    });
    // 兜底:如果 contentId 是对象,转字符串
    const safeId = String(id ?? "").trim();
    if (safeId === "[object Object]") {
      message.error(
        `DEBUG previewItem.contentId 是对象:${JSON.stringify(id)} keys=${JSON.stringify(Object.keys(id || {}))}`,
        10,
      );
      return;
    }
    onPick?.({ contentId: safeId, title: previewItem.title || "" });
  };

  // 注意：这里不再 setPreviewItem(null)。
  // previewItem 由 App 层持有，ActivityListPage 卸载（切到我的预约）后
  // 再切回活动列表时仍能从 props 拿到同一个活动，弹窗自动重显。

  return (
    <Card>
      {/* 顶部：月份选择 + 查询按钮 */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: 16,
        }}
      >
        <Space size={6} wrap style={{ alignItems: "center" }}>
          <Button
            icon={<LeftOutlined />}
            onClick={() => setDate(date.subtract(1, "month"))}
            disabled={!date}
            title="上一月"
            aria-label="上一月"
          />
          <DatePicker
            picker="month"
            value={date}
            onChange={setDate}
            allowClear={false}
            format="YYYY 年 M 月"
            monthCellRender={(current) => (
              <span className="ant-picker-cell-inner">
                {current.month() + 1}月
              </span>
            )}
            placeholder="选择月份"
            style={{ width: 160 }}
          />
          <Button
            icon={<RightOutlined />}
            onClick={() => setDate(date.add(1, "month"))}
            disabled={!date}
            title="下一月"
            aria-label="下一月"
          />
          <Button
            icon={<CalendarOutlined />}
            onClick={() => setDate(dayjs())}
            disabled={!date}
            title="回到当前月"
          >
            今天
          </Button>
          <Radio.Group
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
            optionType="button"
            buttonStyle="solid"
            size="small"
          >
            <Radio.Button value="all">全部</Radio.Button>
            <Radio.Button value="weekend">仅周末</Radio.Button>
            <Radio.Button value="weekday">仅工作日</Radio.Button>
          </Radio.Group>
          <Input
            allowClear
            placeholder="按关键字过滤活动标题"
            prefix={<SearchOutlined style={{ color: "var(--tech-text-faint)" }} />}
            value={keywordFilter}
            onChange={(e) => setKeywordFilter(e.target.value)}
            style={{ width: 200 }}
          />
          {queriedMonth && !loading && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {queriedMonth.y} 年 {queriedMonth.m} 月 · 共{" "}
              <Text
                strong
                className="tech-num"
                style={{ fontSize: 13 }}
              >
                {filteredCount}
              </Text>{" "}
              个活动
              {dayFilter !== "all" && items.length !== filteredCount && (
                <Text type="secondary" style={{ fontSize: 11 }}>
                  {" "}
                  / 共 {items.length} 个
                </Text>
              )}
            </Text>
          )}
        </Space>

        <Button
          icon={<RedoOutlined />}
          onClick={() => handleQuery({ clearHighlight: true })}
          disabled={!date || loading}
          loading={loading}
          title="刷新当前月活动"
        >
          刷新
        </Button>
      </div>

      {error && (
        <Alert
          type="error"
          showIcon
          message="活动列表查询失败"
          description={error}
          style={{ marginBottom: 16 }}
        />
      )}

      <Spin spinning={loading}>
        {!loading && queriedMonth && items.length === 0 && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <Space direction="vertical" size={2}>
                <Text>该月份暂无活动</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  切换其他月份再试试
                </Text>
              </Space>
            }
            style={{ padding: "32px 0" }}
          />
        )}

        {!loading && !queriedMonth && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              <Space direction="vertical" size={2}>
                <Text>请选择月份并点击「查询活动」</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  默认显示当前月份，可切换任意历史/未来月份
                </Text>
              </Space>
            }
            style={{ padding: "32px 0" }}
          />
        )}

        {!loading && queriedMonth && calendarWeeks.length > 0 && (
          <div className="calendar-grid">
            <div className="calendar-row">
              {WEEK_HEADERS.map((d) => (
                <div
                  key={d}
                  className="calendar-cell calendar-cell-header"
                >
                  {d}
                </div>
              ))}
            </div>
            {calendarWeeks.map((week, wi) => (
              <div key={wi} className="calendar-row">
                {week.map((cell, ci) => {
                  if (!cell) {
                    return (
                      <div
                        key={ci}
                        className="calendar-cell calendar-cell-empty"
                      />
                    );
                  }
                  const isWeekend = ci >= 5;
                  const isToday = todayInfo === cell.dayNum;
                  const visibleItems = cell.items.filter(
                    (it) =>
                      passesDayFilter(it, queriedMonth.y, queriedMonth.m) &&
                      passesKeywordFilter(it),
                  );
                  const cellClass = [
                    "calendar-cell",
                    isWeekend ? "calendar-cell-weekend" : "",
                    isToday ? "calendar-cell-today" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <div key={ci} className={cellClass}>
                      {isToday && (
                        <span className="calendar-today-tag">今天</span>
                      )}
                      <div className="calendar-day-num">{cell.dayNum}</div>
                      {visibleItems.length > 0 && (
                        <div className="calendar-cell-items">
                          {visibleItems.map((item) => {
                            // 新增活动高亮:contentId 在 highlightIds 集合里就加红框 + "新" 角标
                            const isNew =
                              highlightIds instanceof Set &&
                              item.contentId &&
                              highlightIds.has(String(item.contentId));
                            const itemClass = [
                              "calendar-item",
                              item.img ? "has-thumb" : "",
                              isNew ? "calendar-item-new" : "",
                            ]
                              .filter(Boolean)
                              .join(" ");
                            return (
                              <div
                                key={item.contentId}
                                className={itemClass}
                                onClick={() => handlePick(item)}
                                title={`${item.title}\nID: ${item.contentId}`}
                                style={
                                  isNew
                                    ? {
                                        border: "2px solid #ff4d4f",
                                        boxShadow:
                                          "0 0 0 2px rgba(255, 77, 79, 0.18), 0 2px 8px rgba(255, 77, 79, 0.25)",
                                        position: "relative",
                                      }
                                    : undefined
                                }
                              >
                                {isNew && (
                                  <span
                                    style={{
                                      position: "absolute",
                                      top: -1,
                                      right: -1,
                                      background: "#ff4d4f",
                                      color: "#fff",
                                      fontSize: 10,
                                      fontWeight: 700,
                                      padding: "1px 5px",
                                      borderRadius: "0 4px 0 6px",
                                      letterSpacing: 0.5,
                                      boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
                                      pointerEvents: "none",
                                      lineHeight: 1.4,
                                    }}
                                  >
                                    新
                                  </span>
                                )}
                                {item.img && (
                                  <img
                                    src={item.img}
                                    alt=""
                                    className="calendar-item-thumb"
                                    loading="lazy"
                                    onError={(e) => {
                                      e.currentTarget.style.display = "none";
                                    }}
                                  />
                                )}
                                <span className="calendar-item-title">
                                  {item.title}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </Spin>

    </Card>
  );
};

export default ActivityListPage;