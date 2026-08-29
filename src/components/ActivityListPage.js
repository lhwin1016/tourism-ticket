import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Empty,
  Input,
  Modal,
  Radio,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from "antd";
import {
  CalendarOutlined,
  ExportOutlined,
  LeftOutlined,
  RedoOutlined,
  RightOutlined,
  SearchOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { getCalendarDay } from "../api/ticket";
import { parseCalendarHtml } from "../utils/calendarParser";

const { Text } = Typography;
const { Item: DescItem } = Descriptions;

// 渲染后端 HTML 字段前的轻量清洗：去掉 script/style 与 on* 事件 / javascript: 协议
// 内网自用工具，不引入 DOMPurify；足够过滤常见 XSS 向量
const sanitizeHtml = (html) => {
  if (!html || typeof html !== "string") return "";
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "");
};

// 把 button_txt（活动状态文案）映射为带颜色的 Tag
// 规则基于已知关键词命中，未命中则用默认色
const renderStatusTag = (txt) => {
  if (!txt) return null;
  let color = "default";
  if (/(进行中|进行 |进行)/.test(txt)) color = "green";
  else if (/(开始|即将|未开始|预约)/.test(txt)) color = "blue";
  else if (/(结束|已结束|完|满|截止|售罄|抢完)/.test(txt)) color = "red";
  return <Tag color={color}>{txt}</Tag>;
};

// 根据年月和日期数字算出星期几；dayNum 无效时返回 null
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
  previewData,
  previewLoading,
  previewError,
  onItemsRefreshed,
  onClearHighlight,
  listRefreshTick = 0,
  highlightIds,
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

  // 注意：弹窗相关的 previewItem / previewData / previewLoading / previewError 都从
  // App 透传进来；fetch 也在 App 层完成。这样 ActivityListPage 卸载重挂（比如切到
  // 我的预约再切回来）后能立即复用已加载的详情数据，不会再次闪 loading。

  // ---------- 弹窗拖拽：偏移量 + 拖拽过程状态 ----------
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragStateRef = useRef({
    isDragging: false,
    startX: 0,
    startY: 0,
    baseX: 0,
    baseY: 0,
  });
  // 持有当前挂到 document 上的 mousemove / mouseup 句柄，便于清理
  const dragHandlersRef = useRef({ move: null, up: null });
  // 用 ref 持有最新 dragOffset，避免 document 监听每次重绑
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  useEffect(() => {
    dragOffsetRef.current = dragOffset;
  }, [dragOffset]);

  // 切换到不同的活动时把拖拽偏移归零，让新弹窗从默认位置出现
  useEffect(() => {
    setDragOffset({ x: 0, y: 0 });
  }, [previewItem?.contentId]);

  const cleanupDrag = useCallback(() => {
    if (dragHandlersRef.current.move) {
      document.removeEventListener("mousemove", dragHandlersRef.current.move);
      dragHandlersRef.current.move = null;
    }
    if (dragHandlersRef.current.up) {
      document.removeEventListener("mouseup", dragHandlersRef.current.up);
      dragHandlersRef.current.up = null;
    }
  }, []);

  // 文档级 mousedown 监听：antd Modal 不会把外部 onMouseDown 透传到 dialog 元素
  // （rc-dialog 在 wrap 上覆盖了 onClickMask），所以改在 document 上监听，再
  // 自己判断点击是否落在 .activity-preview-wrap .ant-modal-header（排除关闭按钮）。
  useEffect(() => {
    if (!previewItem) return;

    const handleMouseDown = (e) => {
      // 仅响应左键
      if (e.button !== 0) return;
      // 点关闭按钮时不触发拖拽
      if (e.target.closest(".activity-preview-wrap .ant-modal-close")) return;
      // 只允许从头部（标题栏）拖动，body 内的点击用于交互按钮 / 滚动
      if (!e.target.closest(".activity-preview-wrap .ant-modal-header")) return;

      // 先清理上一轮可能残留的监听（极端情况：mouseup 没触发就再次 mousedown）
      cleanupDrag();

      dragStateRef.current = {
        isDragging: true,
        startX: e.clientX,
        startY: e.clientY,
        baseX: dragOffsetRef.current.x,
        baseY: dragOffsetRef.current.y,
      };

      const handleMouseMove = (ev) => {
        if (!dragStateRef.current.isDragging) return;
        const dx = ev.clientX - dragStateRef.current.startX;
        const dy = ev.clientY - dragStateRef.current.startY;
        setDragOffset({
          x: dragStateRef.current.baseX + dx,
          y: dragStateRef.current.baseY + dy,
        });
      };

      const handleMouseUp = () => {
        dragStateRef.current.isDragging = false;
        cleanupDrag();
      };

      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      dragHandlersRef.current.move = handleMouseMove;
      dragHandlersRef.current.up = handleMouseUp;
    };

    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      cleanupDrag();
    };
  }, [previewItem, cleanupDrag]);

  // 测量弹窗高度(用于把箭头垂直对齐到弹窗中心,挂在 .ant-modal-content 上)
  const [modalHeight, setModalHeight] = useState(0);
  useEffect(() => {
    if (!previewItem) {
      setModalHeight(0);
      return;
    }
    const timer = setTimeout(() => {
      const el = document.querySelector(
        ".activity-preview-wrap .ant-modal-content",
      );
      if (!el) return;
      const update = () => setModalHeight(el.offsetHeight);
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      el.__previewNavRO = ro;
    }, 0);
    return () => {
      clearTimeout(timer);
      const el = document.querySelector(
        ".activity-preview-wrap .ant-modal-content",
      );
      if (el?.__previewNavRO) {
        el.__previewNavRO.disconnect();
        delete el.__previewNavRO;
      }
    };
  }, [previewItem]);

  // 测量页面顶部 banner + tabs 的高度,遮罩从这之下开始,这样不挡住 header / 切 tab
  const [maskTopOffset, setMaskTopOffset] = useState(0);
  useEffect(() => {
    const header = document.querySelector(".tech-header");
    const nav = document.querySelector(".tech-nav");
    if (!header || !nav) return;
    const update = () => {
      setMaskTopOffset(
        header.getBoundingClientRect().height +
          nav.getBoundingClientRect().height,
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(header);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [previewItem]);

  // 兜底:rc-dialog 9.6.0 的 onWrapperClick 只在 e.target === wrap 时才关弹窗,
  // 点 mask(它是 wrap 的子元素)不会触发关闭。这里直接给 .ant-modal-mask 绑 click。
  useEffect(() => {
    if (!previewItem) return;
    const timer = setTimeout(() => {
      const mask = document.querySelector(
        ".activity-preview-wrap .ant-modal-mask",
      );
      if (!mask || mask.__previewMaskClickBound) return;
      const handleClick = () => closePreview();
      mask.addEventListener("click", handleClick);
      mask.__previewMaskClickBound = handleClick;
    }, 0);
    return () => {
      clearTimeout(timer);
      const mask = document.querySelector(
        ".activity-preview-wrap .ant-modal-mask",
      );
      if (mask?.__previewMaskClickBound) {
        mask.removeEventListener("click", mask.__previewMaskClickBound);
        delete mask.__previewMaskClickBound;
      }
    };
  }, [previewItem]);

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

  // App 层点击"新增活动通知"时:递增 listRefreshTick 触发一次强制拉取(不论 queriedMonth 是否对应当前月)
  useEffect(() => {
    if (!listRefreshTick) return; // 0 = 初始挂载,不触发
    handleQuery();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listRefreshTick]);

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
      // 通知 App:手动刷新的最新数据已写入 baseline,避免下次轮询把这些已经
      // 手动看过的活动当成"新增"重复通知
      onItemsRefreshed?.(list);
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

  const closePreview = () => setPreviewItem(null);

  // 上一个 / 下一个 活动（环形导航：第一个的"上一个"是最后一个）
  // 只在"格子中实际显示"的活动之间翻页：要求有 dayNum 且 contentId 有效，
  // 避免翻到 ul/li/a 解析后 dayNum 为空的孤儿条目（这些不会出现在日历格子里）
  //
  // 排序：parseCalendarHtml 把 czimgbox(带图)全放在前、ul/li/a(纯链接)追加在末尾，
  // 所以"按数组下标"导航会把同一天的纯链接活动甩在队尾,跨日切换时直接跳过。
  // 这里按 dayNum 数值升序重排(JS Array.sort 稳定,同日内的原顺序保留),
  // 让 prev/next 严格按"日期→下一日"的顺序走,纯链接日也不会被遗漏。
  const navigableItems = useMemo(() => {
    const filtered = items.filter(
      (it) =>
        it &&
        it.contentId !== undefined &&
        it.contentId !== null &&
        it.contentId !== "" &&
        typeof it.dayNum === "string" &&
        it.dayNum.length > 0,
    );
    return [...filtered].sort(
      (a, b) => parseInt(a.dayNum, 10) - parseInt(b.dayNum, 10),
    );
  }, [items]);
  const currentPreviewIdx = useMemo(() => {
    if (!previewItem || !navigableItems.length) return -1;
    return navigableItems.findIndex(
      (it) => it.contentId === previewItem.contentId,
    );
  }, [previewItem, navigableItems]);
  const canNav = navigableItems.length > 1 && currentPreviewIdx >= 0;
  const goPrev = () => {
    if (!canNav) return;
    const prevIdx =
      (currentPreviewIdx - 1 + navigableItems.length) % navigableItems.length;
    const it = navigableItems[prevIdx];
    if (it) setPreviewItem(it);
  };
  const goNext = () => {
    if (!canNav) return;
    const nextIdx = (currentPreviewIdx + 1) % navigableItems.length;
    const it = navigableItems[nextIdx];
    if (it) setPreviewItem(it);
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

      {/* 活动详情预览（调 activityInfo 接口渲染结构化字段）
          弹窗只在「活动列表」页签下渲染（previewItem 由 App 层持有，Modal 在
          ActivityListPage 内，离开该页签时随组件一起卸载，不显示） */}
      <Modal
        open={!!previewItem}
        onCancel={closePreview}
        title={
          previewItem ? (
            <Space size={8}>
              <span>
                {(previewData && previewData.title) ||
                  previewItem.title ||
                  "(无标题)"}
              </span>
              <Text
                type="secondary"
                className="tech-mono"
                style={{ fontSize: 12 }}
              >
                ID {previewItem.contentId}
              </Text>
            </Space>
          ) : null
        }
        width="70%"
        style={{
          top: 130,
          transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)`,
        }}
        mask
        maskClosable
        keyboard
        wrapClassName="activity-preview-wrap"
        styles={{
          content: {
            height: "calc(100vh - 180px)",
            display: "flex",
            flexDirection: "column",
          },
          mask: {
            top: maskTopOffset,
            height: `calc(100vh - ${maskTopOffset}px)`,
          },
          footer: {
            borderTop: "1px solid var(--tech-line)",
            paddingTop: 12,
            marginTop: 8,
          },
        }}
        bodyStyle={{
          flex: "1 1 0",
          minHeight: 0,
          maxHeight: "none",
          overflowY: "auto",
        }}
        footer={
          previewItem
            ? [
                <Button
                  key="open"
                  icon={<ExportOutlined />}
                  onClick={() =>
                    window.open(
                      `https://hdwlszpt.bjhddsj.cn/new-zkdn-vue/PcDetails.html?id=${previewItem.contentId}`,
                      "_blank",
                      "noopener,noreferrer",
                    )
                  }
                >
                  新窗口查看详细信息
                </Button>,
                <Button
                  key="grab"
                  type="primary"
                  icon={<ThunderboltOutlined />}
                  onClick={goGrabFromPreview}
                >
                  选择场次
                </Button>,
              ]
            : null
        }
        destroyOnClose
      >
        {previewItem && (
          <Spin spinning={previewLoading}>
            {previewError && (
              <Alert
                type="error"
                showIcon
                message="详情加载失败"
                description={previewError}
                style={{ marginBottom: 12 }}
              />
            )}

            {previewData && !previewError && (
              <Space
                direction="vertical"
                size={16}
                style={{ width: "100%" }}
              >
                {/* 头部：封面 + 标题 + 状态徽章 */}
                <div className="preview-cover-row">
                  {(previewData.thumb || previewItem.img) ? (
                    <img
                      src={previewData.thumb || previewItem.img}
                      alt=""
                      className="preview-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  ) : (
                    <div className="preview-cover preview-cover-empty">
                      暂无封面
                    </div>
                  )}
                  <Space
                    direction="vertical"
                    size={6}
                    style={{ flex: 1, minWidth: 0 }}
                  >
                    <div
                      className="preview-title"
                      title={
                        previewData.title ||
                        previewItem.title ||
                        "(无标题)"
                      }
                    >
                      {previewData.title ||
                        previewItem.title ||
                        "(无标题)"}
                    </div>
                    <Space size={8} wrap>
                      {previewData.button_txt &&
                        renderStatusTag(previewData.button_txt)}
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        日期{" "}
                        <Text
                          className="tech-mono"
                          strong
                          style={{ fontSize: 12 }}
                        >
                          {previewItem.dayNum
                            ? `${previewItem.dayNum} 日`
                            : "—"}
                        </Text>
                      </Text>
                    </Space>
                  </Space>
                </div>

                {/* 结构化字段表 */}
                <Descriptions
                  size="small"
                  column={1}
                  bordered
                  style={{ marginTop: 4 }}
                >
                  {(previewData.date || previewData.endDate) && (
                    <DescItem label="活动时间">
                      <Text className="tech-mono" style={{ fontSize: 13 }}>
                        {previewData.date || "—"}
                        {previewData.endDate
                          ? `  ~  ${previewData.endDate}`
                          : ""}
                      </Text>
                    </DescItem>
                  )}
                  {previewData.address && (
                    <DescItem label="活动地址">
                      {previewData.address}
                    </DescItem>
                  )}
                  {previewData.tel && (
                    <DescItem label="咨询电话">
                      <Text className="tech-mono">{previewData.tel}</Text>
                    </DescItem>
                  )}
                  {previewData.totalvotes != null && (
                    <DescItem label="余票">
                      <Text
                        className={
                          Number(previewData.votes) > 0
                            ? "tech-num tech-num-green"
                            : "tech-num tech-num-red"
                        }
                        style={{ fontSize: 15 }}
                      >
                        {previewData.votes ?? 0}
                      </Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {" "}
                        / {previewData.totalvotes}
                      </Text>
                      <Text
                        type="secondary"
                        style={{ fontSize: 12, marginLeft: 8 }}
                      >
                        （剩余 / 总票数）
                      </Text>
                    </DescItem>
                  )}
                </Descriptions>

                {/* 富文本详情 */}
                {previewData.content && (
                  <div>
                    <div className="preview-section-title">活动详情</div>
                    <div
                      className="preview-content-html"
                      dangerouslySetInnerHTML={{
                        __html: sanitizeHtml(previewData.content),
                      }}
                    />
                  </div>
                )}

                {/* 备注 */}
                {previewData.remarks && (
                  <Alert
                    type="warning"
                    showIcon
                    message="备注"
                    description={previewData.remarks}
                  />
                )}
              </Space>
            )}
          </Spin>
        )}
      </Modal>

      {/* 上下活动导航箭头:用 Portal 渲染到 body,绕开 Modal 的 overflow 裁剪,
          定位在弹窗左右外缘,垂直对齐到弹窗中心,跟随 dragOffset */}
      {previewItem &&
        createPortal(
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              pointerEvents: "none",
              transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)`,
              zIndex: 1100,
            }}
          >
            <Button
              className="preview-nav-arrow preview-nav-arrow-left"
              type="primary"
              shape="circle"
              size="large"
              icon={<LeftOutlined />}
              onClick={goPrev}
              disabled={!canNav}
              aria-label="上一个活动"
              style={{
                position: "absolute",
                left: "calc(15% - 64px)",
                top: modalHeight ? `calc(130px + ${modalHeight / 2}px)` : "50%",
                transform: "translateY(-50%)",
                width: 56,
                height: 56,
                fontSize: 22,
                pointerEvents: "auto",
                boxShadow: "0 2px 10px rgba(0,0,0,0.18)",
              }}
            />
            <Button
              className="preview-nav-arrow preview-nav-arrow-right"
              type="primary"
              shape="circle"
              size="large"
              icon={<RightOutlined />}
              onClick={goNext}
              disabled={!canNav}
              aria-label="下一个活动"
              style={{
                position: "absolute",
                right: "calc(15% - 64px)",
                top: modalHeight ? `calc(130px + ${modalHeight / 2}px)` : "50%",
                transform: "translateY(-50%)",
                width: 56,
                height: 56,
                fontSize: 22,
                pointerEvents: "auto",
                boxShadow: "0 2px 10px rgba(0,0,0,0.18)",
              }}
            />
          </div>,
          document.body,
        )}
    </Card>
  );
};

export default ActivityListPage;