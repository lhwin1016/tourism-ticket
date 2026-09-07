import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  Button,
  Card,
  Dropdown,
  Input,
  Layout,
  Menu,
  Modal,
  Popconfirm,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import { DownOutlined, EnterOutlined, SwapOutlined, ThunderboltOutlined, UserOutlined } from "@ant-design/icons";
import ActivityListPage from "./components/ActivityListPage";
import ActivityPreviewModal from "./components/ActivityPreviewModal";
import CookiesDialog from "./components/CookiesDialog";
import { formatQptime } from "./components/CountdownPanel";
import InstructionsPanel from "./components/InstructionsPanel";
import LicenseGate from "./components/LicenseGate";
import LicenseStudio from "./components/LicenseStudio";
import MyIntegralPage from "./components/MyIntegralPage";
import MyOrdersPage from "./components/MyOrdersPage";
import { isAdminLicenseCode } from "./utils/licenseCode";
import LoginRedirect from "./components/LoginRedirect";
import QueueCard from "./components/QueueCard";
import SessionSelectDialog from "./components/SessionSelectDialog";
import WaitlistPage from "./components/WaitlistPage";
import HotActivitiesPage from "./components/HotActivitiesPage";
import { useCookies } from "./context/CookieContext";
import { getActivityInfo, getCalendarDay, getScreenList } from "./api/ticket";
import { DEFAULT_COOKIES } from "./config/defaults";
import { parseRemark } from "./utils/remarkParser";
import { parseCalendarHtml } from "./utils/calendarParser";
import { getActiveLicense, clearActiveLicense } from "./utils/licenseValidator";

const { Header, Content } = Layout;
const { Text } = Typography;

const MAX_QUEUES = 6;
const MAX_WAITLISTS = 30; // 候补上限,防止极端场景下用户加入过多

// 免授权码管理员手机号:这些手机号登录后直接视为管理员,跳过 LicenseGate 与授权判断。
// 走 isAdminByPhone 进入 admin 模式后,isUnlocked 自动为 true,LenderGate 不渲染。
const ADMIN_PHONES = ["15727374767", "15727376826"];

// ---- Waitlist 数据模型 ----
// 用户对「活动+场次」加入候补:后台 90s 轮询 getScreenList 检测余票,
// 命中(remain > 0)时自动入抢票队列 + 系统通知。
//   kind === "session"  → 盯具体场次(用户在场次选择弹窗里点「加入候补」)
//   kind === "activity" → 盯整个活动(活动级 buttonStatus=full 时添加,命中挑首个有票场次入队)
//   notifiedAt 非 null   → 命中过,可手动「重新候补」清零
//   expired = true       → 后端已不返回该场次(仅 session 级有意义)
const makeWaitlist = ({
  contentId,
  title = "",
  screenId,
  screenName,
  screenDate = "",
  screenStartTime = "",
  mode = "other",
  kind = "session",
  id,
}) => ({
  id,
  kind,
  contentId: String(contentId ?? ""),
  title,
  // 仅 session 级有值;activity 级为空字符串
  screenId: String(screenId ?? ""),
  screenName: screenName || "",
  screenDate: screenDate || "",
  screenStartTime: screenStartTime || "",
  mode,
  addedAt: Date.now(),
  lastCheckedAt: null,
  lastRemain: null,
  notifiedAt: null,
  notifiedScreenName: "", // activity 级命中时,记录挑中了哪个场次(展示用)
  notifiedScreenDate: "",
  notifiedScreenStartTime: "",
  queueId: null,
  expired: false,
});

// ---- Queue 数据模型 ----
const makeNewQueue = (contentId = "", id, title = "") => ({
  id,
  contentId,
  title,
  screenId: "",
  screenName: "",
  screenDate: "",
  screenStartTime: "",
  selectedIds: [],
  personalList: [],
  activeStep: 0, // 0=选场次/等 qptime, 1=选用户, 2=提交订单
  qptime: null,
  qptimeLoading: false,
  remark: "",
  maxPersonCount: null,
  maxSessionCount: null,
  confirmVersion: 0,
  submitResult: null,
});

function queueReducer(state, action) {
  switch (action.type) {
    case "CREATE":
      if (state.length >= MAX_QUEUES) return state;
      if (
        action.contentId &&
        state.some((q) => q.contentId === action.contentId)
      ) {
        return state;
      }
      return [
        ...state,
        makeNewQueue(action.contentId, action.id, action.title),
      ];
    case "REMOVE":
      return state.filter((q) => q.id !== action.id);
    case "UPDATE":
      return state.map((q) =>
        q.id === action.id ? { ...q, ...action.patch } : q,
      );
    case "BUMP_VERSION":
      return state.map((q) =>
        q.id === action.id
          ? { ...q, confirmVersion: q.confirmVersion + 1 }
          : q,
      );
    case "RESET":
      return state.map((q) =>
        q.id === action.id
          ? {
              ...makeNewQueue(q.contentId, q.id),
              confirmVersion: q.confirmVersion + 1,
            }
          : q,
      );
    case "REPLACE_ALL":
      // 启动时从磁盘读出来的全量替换,Action 携带的 payload 必须是数组否则忽略
      return Array.isArray(action.payload) ? action.payload : state;
    default:
      return state;
  }
}

const getCurrentVersion = (queuesRef, queueId) => {
  const q = queuesRef.current.find((x) => x.id === queueId);
  return q ? q.confirmVersion : -1;
};

// Header 上的授权信息徽标(付费用户看 VIP + 剩余天数)
const LicenseBadge = ({ license }) => {
  if (!license) return null;
  const expDate = license.expiresAt ? new Date(license.expiresAt) : null;
  const remainingDays =
    expDate && Number.isFinite(expDate.getTime())
      ? Math.ceil((expDate - new Date()) / (24 * 60 * 60 * 1000))
      : null;
  const expiringSoon =
    remainingDays !== null && remainingDays <= 7 && remainingDays >= 0;
  const isPaidTier =
    license.autoSubmit || license.prePickPersons || license.mode === "self";

  const color = expiringSoon ? "orange" : isPaidTier ? "blue" : "default";
  const icon = isPaidTier ? "💎" : "🔑";
  const label = license.label?.slice(0, 8) || "已激活";
  const tip =
    remainingDays !== null && remainingDays >= 0
      ? `${license.label} · 到期 ${license.expiresAt} · 剩 ${remainingDays} 天`
      : `${license.label} · 到期 ${license.expiresAt || "永久"}`;

  return (
    <Tooltip title={tip}>
      <Tag color={color} style={{ margin: 0, fontWeight: 500 }}>
        <span style={{ marginRight: 4 }}>{icon}</span>
        {label}
        {remainingDays !== null && remainingDays >= 0 && (
          <span style={{ marginLeft: 4, opacity: 0.85 }}>
            · {remainingDays}d
          </span>
        )}
      </Tag>
    </Tooltip>
  );
};

// Header 上的账号指示器:已登录时显示用户名 + 手机号,点击弹出 Dropdown(含切换账号)
const AccountIndicator = ({ onRequestSwitch }) => {
  const { hasCookies, userInfo, userInfoLoading } = useCookies();
  if (!hasCookies) return null;
  const username = userInfo?.username || "";
  const mobile = userInfo?.mobile || "";
  const hasUserInfo = !!(username || mobile);
  const menu = {
    items: [
      {
        key: "switch",
        label: "切换账号",
        icon: <SwapOutlined />,
        danger: true,
        onClick: () => onRequestSwitch?.(),
      },
    ],
  };
  return (
    <Dropdown
      menu={menu}
      trigger={["click"]}
      placement="bottomRight"
    >
      <Space
        className="account-indicator-trigger"
        size={6}
        align="center"
        style={{
          height: 24,
          padding: "0 8px",
          cursor: "pointer",
          borderRadius: 4,
          border: "1px solid var(--tech-line)",
          background: "transparent",
        }}
      >
        <UserOutlined
          style={{ fontSize: 13, color: "var(--tech-text)" }}
        />
        {userInfoLoading && !hasUserInfo ? (
          <Spin size="small" />
        ) : hasUserInfo ? (
          <span
            style={{
              display: "inline-flex",
              gap: 6,
              alignItems: "baseline",
            }}
          >
            <span
              style={{
                fontWeight: 600,
                fontSize: 13,
                color: "var(--tech-text)",
                fontFamily: "var(--tech-mono)",
              }}
            >
              {username || "(无名称)"}
            </span>
            <span
              style={{
                color: "var(--tech-text)",
                fontSize: 13,
                fontFamily: "var(--tech-mono)",
              }}
            >
              {mobile || "(无手机号)"}
            </span>
          </span>
        ) : (
          <Tag color="orange" style={{ margin: 0, fontSize: 11 }}>
            未取到用户信息
          </Tag>
        )}
        <DownOutlined
          style={{ fontSize: 10, color: "var(--tech-text-dim)" }}
        />
      </Space>
    </Dropdown>
  );
};

const App = () => {
  // 授权闸门(async:启动时跑 HMAC 校验 + Worker 二次校验手机号绑定)
  const [activeLicense, setActiveLicense] = useState(null);
  const [licenseUnlocked, setLicenseUnlocked] = useState(false);
  const [licenseLoading, setLicenseLoading] = useState(true);
  // 切换授权/手动强制重新登录的信号:置 true 后,LoginRedirect 直接弹 iframe,不依赖 checkLogin
  const [forceReLogin, setForceReLogin] = useState(false);

  // 必须放在 useEffect 之前 —— TDZ 解构早于 useEffect
  const { hasCookies, setCookies, clearCookies, cookies, userInfo } = useCookies();
  // 账号稳定标识:用 userInfo.mobile 做主键,空账号 fallback 到 'default'(单桶共享)
  const accountId = userInfo?.mobile || null;

  // 启动 + cookies 变化时都重新校验:
  //   - 启动:本地 HMAC 验签 + 30 天 TTL 检查
  //   - cookies 变化:不再影响授权(本地校验,不依赖登录态)
  useEffect(() => {
    let cancelled = false;
    setLicenseLoading(true);
    (async () => {
      const lic = await getActiveLicense();
      if (cancelled) return;
      setActiveLicense(lic);
      setLicenseUnlocked(Boolean(lic));
      setLicenseLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 顶部导航
  const [activeTab, setActiveTab] = useState("activities");

  // 点击新增活动通知时:递增这个 tick,ActivityListPage 监听到后强制 handleQuery()
  // 即便当前 tab 不是 activities,先 setActiveTab("activities") 切过去再 +1,
  // ActivityListPage 挂载 + tick 变化一起触发拉取
  const [listRefreshTick, setListRefreshTick] = useState(0);

  // 本月"新增"活动 cid 集合:轮询检测到新 id 时往里塞,手动刷新时清空
  // 传给 ActivityListPage 用于红色边框高亮
  const [highlightIds, setHighlightIds] = useState(new Set());

  // farmPoints / bulkRefund: 授权码里勾了才能看到对应功能
  const canFarmPoints = activeLicense?.farmPoints === true;
  const canBulkRefund = activeLicense?.bulkRefund === true;

  // 管理员模式:输入 ADMIN_LICENSE_CODES 中任一授权码,或登录手机号属于 ADMIN_PHONES,
  // 直接视为管理员,跳过授权判断(isUnlocked = licenseUnlocked || isAdminMode)
  const isAdminByPhone = ADMIN_PHONES.includes(userInfo?.mobile || "");
  const isAdminMode = isAdminLicenseCode(activeLicense?.code) || isAdminByPhone;

  // mode 由授权码决定;管理员强制走 self 模式(自用)
  const mode =
    activeLicense?.mode === "self" || isAdminMode ? "self" : "other";

  // 管理员:自动提交 true,但 prePickPersons 不再强制 —— 管理员也要手动选人
  // (选完场次后弹出选人面板 → 手动勾选 → 倒计时 → 自动提交)
  const prePickPersons = activeLicense?.prePickPersons ?? false;
  const autoSubmit = isAdminMode || (activeLicense?.autoSubmit ?? false);
  // 「我的订单」页签受授权码闸门控制:bulkRefund=true (或管理员授权)才展示
  // 「我的积分」页签**始终展示**,但页签内的「获得更多积分」按钮受 canFarmPoints 控制
  const showMyOrders = canBulkRefund || isAdminMode;

  // 持有 setCookies 最新引用,避免 useEffect 因引用变化反复触发
  const setCookiesRef = useRef(setCookies);
  useEffect(() => {
    setCookiesRef.current = setCookies;
  }, [setCookies]);

  // 多队列 state
  const nextIdRef = useRef(0);
  // Electron 客户端 vs Web 的环境判定 —— 影响队列持久化路径(IPC 写磁盘 vs localStorage)
  const isElectron =
    typeof window !== "undefined" && Boolean(window.electronEnv?.isElectron);
  const [queues, dispatch] = useReducer(queueReducer, [], (initArg) => {
    // Electron: localStorage 是 per-window 的(每个 BrowserWindow 独立 partition,进程退出后清空),
    // 异步通过 IPC 读 userData/queues.json 才能跨窗口 / 关闭重开保留。初始为空,后续 effect 拉取
    if (isElectron) return initArg;
    // Web: 继续从 localStorage 同步加载,行为不变
    try {
      const stored = localStorage.getItem("ticket_queues");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          // 同步 nextIdRef 到当前最大 id，避免新队列 id 冲突
          const maxId = parsed.reduce((max, q) => {
            const n = parseInt(String(q.id).replace(/^q_/, ""), 10);
            return Number.isFinite(n) && n > max ? n : max;
          }, 0);
          if (maxId > nextIdRef.current) {
            nextIdRef.current = maxId;
          }
          return parsed;
        }
      }
    } catch {
      // localStorage 不可用（隐私模式 / quota）或解析失败，静默忽略
    }
    return initArg;
  });
  const queuesRef = useRef(queues);
  useEffect(() => {
    queuesRef.current = queues;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queues]);

  // 候补队列 state(独立于 queues,按账号分桶持久化到同一 queues.json)
  // Electron 走 IPC 异步加载;Web 同步从 localStorage 读,避免首屏渲染等待
  const nextWlIdRef = useRef(0);
  const [waitlists, setWaitlists] = useState(() => {
    if (isElectron) return [];
    try {
      const stored = localStorage.getItem("ticket_waitlists");
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          const maxId = parsed.reduce((max, w) => {
            const n = parseInt(String(w.id || "").replace(/^wl_/, ""), 10);
            return Number.isFinite(n) && n > max ? n : max;
          }, 0);
          if (maxId > nextWlIdRef.current) nextWlIdRef.current = maxId;
          return parsed;
        }
      }
    } catch {
      // 损坏的 localStorage 不影响,返回 []
    }
    return [];
  });
  // 最近一次轮询完成时间,用于在候补页显示"下次检测: X秒后"倒计时
  const [lastPolledAt, setLastPolledAt] = useState(null);
  // 候补轮询间隔(默认 90s,最小 90s,可改 2/3/5 min);Web 走 localStorage,Electron 同上(下次需要持久化再走 IPC)
  const DEFAULT_POLL_MS = 90 * 1000;
  const [waitlistPollIntervalMs, setWaitlistPollIntervalMs] = useState(() => {
    try {
      const stored = localStorage.getItem("waitlist_poll_interval_ms");
      const n = stored ? parseInt(stored, 10) : NaN;
      return Number.isFinite(n) && n >= DEFAULT_POLL_MS ? n : DEFAULT_POLL_MS;
    } catch {
      return DEFAULT_POLL_MS;
    }
  });
  // 通知点击 → 跳到「我的预约」高亮该队列;1.5s 后自动清除
  const [highlightQueueId, setHighlightQueueId] = useState(null);
  // 给候补轮询 effect 拿最新 waitlists 用,避免 interval 重建
  const waitlistsRef = useRef(waitlists);
  useEffect(() => {
    waitlistsRef.current = waitlists;
  }, [waitlists]);

  // 队列变化时持久化（增删改全部持久化，只有手动删除按钮才会真正移除）
  // - Electron: 写到 userData/queues.json(关闭重开仍可读)在下面另一个 effect 处理(带 loadedRef 闸门)
  // - Web: 写到 localStorage(原行为)
  useEffect(() => {
    if (isElectron) return;
    try {
      localStorage.setItem("ticket_queues", JSON.stringify(queues));
      // 候补仅管理员开放:非管理员清空 waitlists 持久化,避免遗留数据
      localStorage.setItem(
        "ticket_waitlists",
        JSON.stringify(isAdminMode ? waitlists : []),
      );
    } catch {
      // quota / 隐私模式等场景下静默忽略，不影响界面交互
    }
  }, [queues, waitlists, isElectron, isAdminMode]);

  // 候补轮询间隔变化时持久化(Web 模式)
  useEffect(() => {
    try {
      localStorage.setItem(
        "waitlist_poll_interval_ms",
        String(waitlistPollIntervalMs),
      );
    } catch {
      // 忽略
    }
  }, [waitlistPollIntervalMs]);

  // Electron 专用:启动时从磁盘加载指定账号的队列
  // 关键点:
  //   1. 必须**先 load 完成**才能开始 write —— 首次渲染的空数组若立刻写盘会把磁盘上的旧队列覆盖掉
  //      → 用 queuesLoadedRef 闸门 save effect
  //   2. 多账号不同窗口 → 用 userInfo.mobile 做 accountId 分桶,各自互不串
  //   3. 切换账号瞬间:先把当前 state 存到"旧账号"桶,再加载"新账号"桶
  //      → 在 load effect 内部显式 save 一次,绕过 save effect(它的 deps 不含 accountId,
  //        不会因为账号切换而误触发到新桶下)
  //   4. lastLoadedAccountIdRef:追踪"当前 state 实际属于哪个账号",
  //      save effect 用它(而非最新的 accountId 闭包)决定写哪个桶,避免过渡态写到错的桶
  const queuesLoadedRef = useRef(!isElectron); // web 走 localStorage 同步加载,直接视为"已加载"
  const lastLoadedAccountIdRef = useRef(null);
  useEffect(() => {
    if (!isElectron) return undefined;
    if (typeof window.electronEnv?.loadQueues !== "function") {
      queuesLoadedRef.current = true;
      return undefined;
    }
    // userInfo 没拿到 mobile(微信登录 / 服务端没返 mobile / 还在异步刷新中) →
    // 不读盘也不写盘,避免污染 default 桶。
    // 之前会把"未识别账号"的数据 fallback 到 default,导致不同账号的数据混到 default,
    // 用户后续登录别的账号(拿到 mobile)load 自己桶时,内存仍保留 default 桶的内容 → 显示错乱。
    // 现在的策略:userInfo 没就绪 → 内存里已有/将有的数据不持久化,登录成功后再读自己的桶。
    if (!accountId) {
      lastLoadedAccountIdRef.current = null;
      // loadRef 不置 true,这样 save effect 不会因为空 key 把内存数据写到 default 桶
      return undefined;
    }
    const newKey = accountId;
    let cancelled = false;
    (async () => {
      try {
        const oldKey = lastLoadedAccountIdRef.current;
        if (oldKey !== null && oldKey !== newKey) {
          // 账号切换:先保存当前 state 到旧账号桶
          const currentQueues = queuesRef.current;
          if (currentQueues.length > 0 || waitlistsRef.current.length > 0) {
            try {
              await window.electronEnv.saveQueues(
                oldKey,
                currentQueues,
                waitlistsRef.current,
              );
            } catch (e) {
              console.warn("[App] saveQueues (account switch) failed:", e?.message);
            }
          }
        }
        const stored = await window.electronEnv.loadQueues(newKey);
        if (cancelled) return;
        // loadQueues 现在返回 { queues, waitlists }(新格式),旧 IPC 也可能直接返回数组
        const storedQueues = Array.isArray(stored)
          ? stored
          : Array.isArray(stored?.queues)
            ? stored.queues
            : [];
        const storedWaitlists = Array.isArray(stored?.waitlists) ? stored.waitlists : [];
        if (storedQueues.length > 0) {
          const current = queuesRef.current;
          if (current.length === 0) {
            // 常规恢复:用户还没动,直接全量替换
            const maxId = storedQueues.reduce((max, q) => {
              const n = parseInt(String(q.id).replace(/^q_/, ""), 10);
              return Number.isFinite(n) && n > max ? n : max;
            }, 0);
            if (maxId > nextIdRef.current) nextIdRef.current = maxId;
            dispatch({ type: "REPLACE_ALL", payload: storedQueues });
          } else {
            // 极端竞态:用户在异步 load 完成前已经手动加了队列
            // → 合并"磁盘上的" + "用户刚加的"(按 id 去重),不能盲目覆盖
            const existingIds = new Set(current.map((q) => q.id));
            const merged = [...current];
            for (const q of storedQueues) {
              if (!existingIds.has(q.id)) merged.push(q);
            }
            dispatch({ type: "REPLACE_ALL", payload: merged });
          }
        } else if (oldKey !== null && oldKey !== newKey) {
          // 切换到了一个**新账号**且新账号无队列 → 清空(避免看到旧账号的残影)
          dispatch({ type: "REPLACE_ALL", payload: [] });
        }
        // 候补队列:直接全量替换(用户刚加的候补和磁盘上的候补不太可能撞,场景太极端)
        const maxWlId = storedWaitlists.reduce((max, w) => {
          const n = parseInt(String(w.id || "").replace(/^wl_/, ""), 10);
          return Number.isFinite(n) && n > max ? n : max;
        }, 0);
        if (maxWlId > nextWlIdRef.current) nextWlIdRef.current = maxWlId;
        if (storedWaitlists.length > 0 || (oldKey !== null && oldKey !== newKey)) {
          // 有数据 OR 切换账号 → 整体替换
          setWaitlists(storedWaitlists);
        }
        lastLoadedAccountIdRef.current = newKey;
        queuesLoadedRef.current = true;
      } catch (err) {
        if (cancelled) return;
        console.warn("[App] loadQueues failed:", err?.message);
        queuesLoadedRef.current = true; // 加载失败也要放行 save,不然用户后续改动不写盘
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isElectron, accountId]);

  // Electron 专用:队列变化时同步到磁盘,但只在初始 load 完成后才写(避免空数组覆盖磁盘)
  // 注意:写盘 key 用 lastLoadedAccountIdRef.current(实际加载到 state 的账号),
  // 而不是 accountId(渲染时的账号)—— 避免账号切换中的过渡态把旧账号的队列写到新桶
  useEffect(() => {
    if (!isElectron) return;
    if (!queuesLoadedRef.current) return;
    if (typeof window.electronEnv?.saveQueues !== "function") return;
    const key = lastLoadedAccountIdRef.current;
    // 还没加载到任何账号 → 跳过写盘(避免覆盖 default 桶)
    if (key === null) return;
    window.electronEnv.saveQueues(key, queues, waitlists).catch((err) => {
      console.warn("[App] saveQueues failed:", err?.message);
    });
  }, [queues, waitlists, isElectron]);

  // 窗口关闭 / 刷新前强制 save 一次(useEffect 可能在 unmount 之前没机会跑完,
  // 比如用户在浏览器关闭按钮按下后到 React unmount 之间没触发依赖变更)。
  // beforeunload + pagehide 双保险:macOS 红黄绿关闭按钮触发 beforeunload,
  // 浏览器进程被 kill 时触发 pagehide,Web 端也走同一 hook
  useEffect(() => {
    if (!isElectron) return undefined;
    if (typeof window.electronEnv?.saveQueues !== "function") return undefined;
    const flush = () => {
      if (!queuesLoadedRef.current) return;
      const key = lastLoadedAccountIdRef.current;
      if (key === null) return;
      // sendSync 不存在 → 用 invoke + 不 await,主进程在关闭前会尽量处理;
      // 主要目的:把"队列刚变化还没跑 useEffect"的尾巴打掉
      try {
        window.electronEnv.saveQueues(key, queues, waitlists);
      } catch (e) {
        console.warn("[App] saveQueues (flush) failed:", e?.message);
      }
    };
    window.addEventListener("beforeunload", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [queues, waitlists, isElectron]);

  // Electron 关闭窗口前:主进程 webContents.send('app-before-close') 通知渲染端,
  // 渲染端 flush 队列到磁盘(saveQueues 是 invoke promise,要 await),再 ackClose
  // 让主进程 destroy 窗口。主进程有 1500ms 超时兜底,不会卡住关窗
  useEffect(() => {
    if (!isElectron) return undefined;
    if (typeof window.electronEnv?.onBeforeClose !== "function") return undefined;
    const off = window.electronEnv.onBeforeClose(() => {
      const doFlush = async () => {
        if (!queuesLoadedRef.current) return;
        const key = lastLoadedAccountIdRef.current;
        if (key === null) return;
        try {
          await window.electronEnv.saveQueues(key, queues, waitlists);
        } catch (e) {
          console.warn("[App] saveQueues (before-close) failed:", e?.message);
        } finally {
          try { window.electronEnv.ackClose?.(); } catch {}
        }
      };
      doFlush();
    });
    return () => { try { off?.(); } catch {} };
  }, [queues, waitlists, isElectron]);

  // 全局 1Hz 时钟,所有 CountdownPanel 共用
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // 当月活动轮询 + 新活动系统通知 (仅 Electron 客户端)
  // 启动立刻拉一次作为 baseline(不弹通知),之后每 5 分钟再拉一次对比 contentId 集合;
  // 同月出现新 id → 弹系统通知 + 抢焦点对应窗口;跨月视为新 baseline(不弹)
  //
  // baselineByMonth 必须挂在 App 顶层 useRef 里 —— 之前写在 useEffect 内部时,
  // 一旦 App 因为 licenseLoading/LicenseGate 切换而 effect 重跑,baselineRef 会被
  // 重新初始化为空对象,导致每次轮询都变 "首次进入该月",只建 baseline 不通知,
  // 现象上就像 "轮询停了"。useRef 跨 effect 重跑保持不变。
  const baselineByMonthRef = useRef({});
  // 手动刷新回调:ActivityListPage 调 onActivityItemsRefreshed 把最新 items 同步到 baseline,
  // 避免用户已经手动看过的内容被下次轮询当作新活动重复通知;
  // 这里**不**清空 highlightIds —— 通知点击跳转也会走 handleQuery,那种情况必须保留
  // 红框让用户看到新增;只有用户主动点"查询"按钮才通过 onClearHighlight 清
  //
  // 关键:key 用 *被查询* 的年月({y, m}),不是 new Date() 当下年月。
  // 多窗口场景下,如果某个窗口翻到非当月(比如 9 月去翻 8 月看历史),
  // 旧实现会把 8 月的活动 id 错写进 baseline["2026-9"],把当月 baseline 污染掉,
  // 下次轮询对比时把当月全部活动都判为新增 → 推送一堆错误的"新活动"
  const handleActivityItemsRefreshed = useCallback(({ y, m, items: newItems }) => {
    const year = Number.isFinite(y) ? y : new Date().getFullYear();
    const month = Number.isFinite(m) ? m : new Date().getMonth() + 1;
    const key = `${year}-${month}`;
    const list = Array.isArray(newItems) ? newItems : [];
    const ids = new Set(
      list
        .map((it) => (it != null ? String(it.contentId ?? "") : ""))
        .filter((s) => s !== ""),
    );
    baselineByMonthRef.current[key] = ids;
    // 同步一份给「活动列表」tab 的 siblingItems —— 切月后 Modal 上下导航拿到的是新月份的活动
    setTabItemsByTab((prev) => {
      if (prev.activities === list) return prev;
      return { ...prev, activities: list };
    });
  }, []);

  // 用户主动点"查询"按钮时调:清空红框高亮集合
  const handleClearHighlight = useCallback(() => {
    setHighlightIds(new Set());
  }, []);
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !window.electronEnv?.isElectron ||
      typeof window.electronEnv.notifyActivityNew !== "function"
    ) {
      return undefined;
    }
    const POLL_MS = 5 * 60 * 1000;
    const MAX_TITLES_IN_BODY = 3;

    const monthKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}`;

    // 把 newIds 一起塞进 payload,主进程转发给 IPC,渲染端收到后用 newIds[0] 自动打开预览
    const notify = (title, body, newIds = []) => {
      try {
        window.electronEnv.notifyActivityNew({ title, body, newIds });
      } catch (e) {
        console.warn("[ActivityPoll] notify failed:", e?.message);
      }
    };

    const poll = async () => {
      const d = new Date();
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      const key = monthKey(d);
      let items = [];
      try {
        const { data } = await getCalendarDay(y, m);
        items = parseCalendarHtml(data) || [];
      } catch (err) {
        console.warn(`[ActivityPoll] ${y}-${m} 拉取失败:`, err?.message);
        return;
      }
      const ids = new Set(
        items
          .map((it) => (it != null ? String(it.contentId ?? "") : ""))
          .filter((s) => s !== ""),
      );
      const meta = {};
      items.forEach((it) => {
        if (!it || !it.contentId) return;
        meta[String(it.contentId)] = {
          title: it.title || `活动 ${it.contentId}`,
        };
      });

      const baseline = baselineByMonthRef.current[key];
      if (!baseline) {
        // 首次进入此月(启动 / 跨月):只记 baseline,不弹通知
        baselineByMonthRef.current[key] = ids;
        console.log(
          `[ActivityPoll] baseline 建立 ${y}-${m},命中 ${ids.size} 个活动`,
        );
        return;
      }

      // baseline 存在但是空的(几乎肯定是首次 poll 撞上空数据 —— cookies 未就绪 /
      // HTML 结构对不上 / 接口短暂异常 → parseCalendarHtml 返回 []),
      // 本次又拿到了真数据:把这次当作"重建 baseline",不要把"突然冒出来的全部活动"
      // 当成新增狂推通知。否则 5 分钟后第二次 poll 会把全部活动判为新增,
      // 单窗口会看到"当月新增 N 个活动"误推,多窗口场景下打开较晚的那个窗口也会复现
      if (baseline.size === 0 && ids.size > 0) {
        baselineByMonthRef.current[key] = ids;
        console.log(
          `[ActivityPoll] ${y}-${m} baseline 重建(上次为空,本次 ${ids.size} 个),跳过通知`,
        );
        return;
      }

      const newIds = [];
      ids.forEach((id) => {
        if (!baseline.has(id)) newIds.push(id);
      });
      // 即便没有新增,也同步最新 ids(避免后端撤掉某个活动后,下次又被误判为新增)
      baselineByMonthRef.current[key] = ids;

      if (newIds.length === 0) {
        console.log(`[ActivityPoll] ${y}-${m} 无新增(共 ${ids.size} 个)`);
        return;
      }

      const sampleTitles = newIds
        .slice(0, MAX_TITLES_IN_BODY)
        .map((id) => meta[id]?.title || `活动 ${id}`);
      const title =
        newIds.length === 1 ? sampleTitles[0] : `当月新增 ${newIds.length} 个活动`;
      const body =
        newIds.length <= MAX_TITLES_IN_BODY
          ? sampleTitles.join("、")
          : `${sampleTitles.join("、")} 等共 ${newIds.length} 个`;
      // 推系统通知(push newIds 进去,主进程 IPC 会带回到渲染端)
      notify(title, body, newIds);
      // 红框高亮:把新 id 累加进 highlightIds,ActivityListPage 渲染时据此加红色边框
      setHighlightIds((prev) => {
        const next = new Set(prev);
        newIds.forEach((id) => next.add(id));
        return next;
      });
      // 即使没有点推送,也要让 ActivityListPage 自动重新拉一次,把新增活动塞进 items,
      // 否则 highlightIds 加了红框但 items 里没这些活动 → 红框看不见(原 bug:9月需要手动刷新)
      setListRefreshTick((t) => t + 1);
      console.log(
        `[ActivityPoll] ${y}-${m} 新增 ${newIds.length}:`,
        newIds.slice(0, 10),
      );
    };

    // 启动立刻跑一次(建立 baseline),之后每 5 分钟
    poll();
    const id = setInterval(poll, POLL_MS);
    return () => clearInterval(id);
  }, []);

  // 监听"新增活动通知被点击"事件:主进程 IPC 通道 activity-jump-to-list,
  // 收到后切到活动列表 tab + 递增 tick 触发 ActivityListPage 拉取最新
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !window.electronEnv?.onActivityJumpToList
    ) {
      return undefined;
    }
    const off = window.electronEnv.onActivityJumpToList((payload) => {
      setActiveTab("activities");
      setListRefreshTick((t) => t + 1);
      // 推送带 newIds 时,把首个 cid 设成 pendingPreviewCid,
      // ActivityListPage 拉完列表后会找到对应项并自动打开预览
      const newIds = Array.isArray(payload?.newIds) ? payload.newIds : [];
      if (newIds.length > 0) {
        const first = newIds[0];
        setPendingPreviewCid(first != null ? String(first) : null);
      }
    });
    return () => {
      try {
        off?.();
      } catch (e) {
        console.warn("[ActivityPoll] onActivityJumpToList unsubscribe failed:", e?.message);
      }
    };
  }, []);

  // 候补队列轮询:90s 遍历 waitlists → 并发 getScreenList 检测余票
  // 兼容 Electron + 浏览器模式:
  //   - getScreenList / setWaitlists / 自动入队两端都行
  //   - 系统通知仅 Electron,没有 IPC 时静默跳过
  // 命中(remain > 0 且未通知过)→ 系统通知(Electron)+ 自动入队 + 标记 notifiedAt
  // 场次不存在(session 级)→ 标 expired;activity 级不存在整活动 → 不标 expired(可能临时不可用)
  // 失败(网络/未登录)→ 静默跳过,下一轮再试
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    // 候补功能仅管理员开放
    if (!isAdminMode) return undefined;
    const POLL_MS = Math.max(DEFAULT_POLL_MS, waitlistPollIntervalMs);

    const poll = async () => {
      const current = waitlistsRef.current;
      // 诊断日志:用户可在 DevTools Console 看到轮询是否真的在触发
      // eslint-disable-next-line no-console
      console.log(
        "[WaitlistPoll] tick · waitlists=%d, notified=%d, expired=%d",
        current.length,
        current.filter((w) => w.notifiedAt).length,
        current.filter((w) => w.expired).length,
      );
      if (!current || current.length === 0) return;
      const pending = current.filter((w) => !w.notifiedAt && !w.expired);
      if (pending.length === 0) return;

      // 按 contentId 分组,每个活动只请求一次
      const byContent = new Map();
      for (const w of pending) {
        if (!byContent.has(w.contentId)) byContent.set(w.contentId, []);
        byContent.get(w.contentId).push(w);
      }
      // eslint-disable-next-line no-console
      console.log(
        "[WaitlistPoll] getScreenList · contentIds=%s",
        [...byContent.keys()].join(","),
      );

      const updates = []; // { id, patch } — lastCheckedAt / expired / notifiedAt / lastRemain / notifiedScreen* / queueId
      const hits = []; // { w, remain, screen? } — 命中后异步触发入队 + 通知

      await Promise.all(
        [...byContent.entries()].map(async ([cid, ws]) => {
          let screens = [];
          try {
            const { data } = await getScreenList(cid);
            if (data?.success) {
              screens = Array.isArray(data.result) ? data.result : [];
            }
          } catch (e) {
            console.warn(
              "[WaitlistPoll] getScreenList failed:",
              cid,
              e?.message,
            );
            return;
          }
          const checkedAt = Date.now();

          for (const w of ws) {
            if (w.kind === "activity") {
              // 活动级:任意场次 votes(剩余) > 0 即视为命中,挑首个
              const available = screens.find((s) => Number(s.votes) > 0);
              if (available) {
                const remain = Number(available.votes);
                updates.push({
                  id: w.id,
                  patch: {
                    lastCheckedAt: checkedAt,
                    lastRemain: remain,
                    notifiedAt: checkedAt,
                    notifiedScreenName: available.name || "",
                    notifiedScreenDate: available.date || "",
                    notifiedScreenStartTime: available.startTime || "",
                  },
                });
                hits.push({ w, remain, screen: available });
              } else {
                updates.push({
                  id: w.id,
                  patch: { lastCheckedAt: checkedAt, lastRemain: 0 },
                });
              }
              continue;
            }
            // session 级:盯具体场次
            const screen = screens.find(
              (s) => String(s.id) === String(w.screenId),
            );
            if (!screen) {
              updates.push({
                id: w.id,
                patch: { expired: true, lastCheckedAt: checkedAt },
              });
              continue;
            }
            const remain = Number(screen.votes);
            if (remain > 0) {
              updates.push({
                id: w.id,
                patch: {
                  lastCheckedAt: checkedAt,
                  lastRemain: remain,
                  notifiedAt: checkedAt,
                },
              });
              hits.push({ w, remain });
            } else {
              updates.push({
                id: w.id,
                patch: { lastCheckedAt: checkedAt, lastRemain: 0 },
              });
            }
          }
        }),
      );

      if (updates.length > 0) {
        setWaitlists((prev) => {
          const next = prev.map((w) => {
            const u = updates.find((x) => x.id === w.id);
            return u ? { ...w, ...u.patch } : w;
          });
          return next;
        });
      }

      // 命中项:自动入队 + 系统通知(异步,不阻塞 poll)
      for (const { w, remain, screen } of hits) {
        try {
          // activity 级命中时挑中的场次
          const isActivity = w.kind === "activity";
          const pickedScreen = isActivity ? screen : null;
          const screenId = pickedScreen ? pickedScreen.id : w.screenId;
          const screenName = pickedScreen ? pickedScreen.name : w.screenName;
          const screenDate = pickedScreen ? pickedScreen.date || "" : w.screenDate;
          const screenStartTime = pickedScreen
            ? pickedScreen.startTime || ""
            : w.screenStartTime;
          const newId = createQueueFromWaitlistRef.current?.({
            contentId: w.contentId,
            title: w.title,
            screenId,
            screenName,
            screenDate,
            screenStartTime,
            activityInfo: null,
          });
          const bodyScreen = isActivity
            ? `已自动挑选场次:${screenName}`
            : `${w.title} · ${w.screenName} · 剩余 ${remain} 张,已加入抢票队列`;
          // 系统通知:仅 Electron 有 IPC,浏览器模式静默跳过
          if (typeof window.electronEnv?.notifyWaitlistAvailable === "function") {
            window.electronEnv.notifyWaitlistAvailable({
              title: isActivity ? "活动可报名了" : "候补命中",
              body: isActivity
                ? `${w.title} · ${bodyScreen}`
                : `${w.title} · ${w.screenName} · 剩余 ${remain} 张,已加入抢票队列`,
              contentId: w.contentId,
              screenId,
              queueId: newId || "",
            });
          }
          if (newId) {
            // 把新队列 id 写回 waitlist(单独 setState,避免和上面 batch 冲突)
            setWaitlists((prev) =>
              prev.map((x) =>
                x.id === w.id
                  ? {
                      ...x,
                      queueId: newId,
                      notifiedScreenName: screenName || x.notifiedScreenName,
                      notifiedScreenDate: screenDate || x.notifiedScreenDate,
                      notifiedScreenStartTime:
                        screenStartTime || x.notifiedScreenStartTime,
                    }
                  : x,
              ),
            );
          }
        } catch (e) {
          console.warn("[WaitlistPoll] hit handler failed:", e?.message);
        }
      }
      // 轮询完成(无论是否有命中),更新倒计时锚点
      setLastPolledAt(Date.now());
    };

    // 诊断日志:确认 interval 已挂上,避免「以为没轮询」但其实根本没启动
    // eslint-disable-next-line no-console
    console.log(
      "[WaitlistPoll] effect mounted, interval=%dms, hasNotifyApi=%s",
      POLL_MS,
      typeof window.electronEnv?.notifyWaitlistAvailable === "function",
    );
    poll();
    const id = setInterval(poll, POLL_MS);
    // 把 poll 暴露给外部,加入/重置候补时立刻触发一次(避免最长 90s 才看到「上次检测」变化)
    triggerPollRef.current = poll;
    return () => {
      clearInterval(id);
      triggerPollRef.current = null;
    };
  }, [waitlistPollIntervalMs, isAdminMode]);

  // 监听"候补命中通知被点击":主进程 IPC waitlist-jump-to-queue,
  // 收到后切到「我的预约」+ 1.5s 蓝色脉冲高亮 queueId 对应队列
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !window.electronEnv?.onWaitlistJumpToQueue
    ) {
      return undefined;
    }
    const off = window.electronEnv.onWaitlistJumpToQueue((payload) => {
      const queueId = String(payload?.queueId || "");
      setActiveTab("myGrab");
      if (queueId) {
        setHighlightQueueId(queueId);
        setTimeout(() => {
          setHighlightQueueId((cur) => (cur === queueId ? null : cur));
        }, 1600);
      }
    });
    return () => {
      try {
        off?.();
      } catch (e) {
        console.warn(
          "[WaitlistPoll] onWaitlistJumpToQueue unsubscribe failed:",
          e?.message,
        );
      }
    };
  }, []);

  // 候补命中的"自动入队"通过 ref 暴露给上面的轮询 effect,避免轮询 effect 因
  // 引用了会变的 handleStep1Confirm / queues.length 而需要重建 interval
  const createQueueFromWaitlistRef = useRef(null);
  // 暴露轮询函数本身:用户加入/重置候补时立刻触发一次,避免最多等 90s 才看到「上次检测」变化
  const triggerPollRef = useRef(null);

  // cookies 弹窗
  const [cookiesDialogOpen, setCookiesDialogOpen] = useState(false);
  const initialDialogOpenedRef = useRef(false);

  // 切换账号确认弹窗(由 AccountIndicator 的下拉菜单触发)
  const [switchConfirmOpen, setSwitchConfirmOpen] = useState(false);

  // 场次选择弹窗：{ contentId, title } | null
  const [sessionDialog, setSessionDialog] = useState(null);

  // 活动介绍预览：当前选中的活动项 + 详情数据（提升到 App 层以便跨 Tab 保留，
  // 预览弹窗:每个 tab 各持一份独立 state({ item, data, loading, error }),
// 切换 tab 时互不干扰 —— 活动列表 / 热门活动 各显示自己的 preview
// 同 tab 的 siblingListItems(用于上一个/下一个活动导航)也独立保存,
// 活动列表切月时 siblingListItems 跟着更新;热门活动的 siblingListItems = 当前页 items
const [previews, setPreviews] = useState({});
const [tabItemsByTab, setTabItemsByTab] = useState({});
const currentPreview = previews[activeTab];
const previewItem = currentPreview?.item || null;
const previewData = currentPreview?.data || null;
const previewLoading = !!currentPreview?.loading;
const previewError = currentPreview?.error || "";
const previewOpen = !!previewItem;
const siblingItems = tabItemsByTab[activeTab] || [];

  // 推送点击带来的待预览 cid:App 收到 activity-jump-to-list IPC 并解析 newIds[0] 后置入,
  // ActivityListPage 监听到匹配项后自动打开预览;消费完置 null(避免重复触发)
  const [pendingPreviewCid, setPendingPreviewCid] = useState(null);
  // 包装 setPreviewItem:写入当前 tab 的 preview bundle,
  // 任何 tab 调它都只影响自己 tab 的数据。
  // 同时把对应 cid 从 highlightIds 里剔除(看过即消红框)。
  const wrappedSetPreviewItem = useCallback((item) => {
    // 兼容小写 contentid:统一转 contentId(热门活动 records 用的是 contentid)
    let normalized = item;
    if (item) {
      const rawCid = item.contentId ?? item.contentid;
      if (item.contentId == null && rawCid != null) {
        normalized = { ...item, contentId: String(rawCid) };
      } else if (item.contentId != null) {
        normalized = { ...item, contentId: String(item.contentId) };
      }
    }
    setPreviews((prev) => {
      const tab = activeTab;
      if (!normalized) {
        if (!prev[tab]) return prev;
        const next = { ...prev };
        delete next[tab];
        return next;
      }
      return {
        ...prev,
        [tab]: {
          item: normalized,
          data: null,
          loading: true,
          error: "",
        },
      };
    });
    if (normalized && normalized.contentId != null) {
      const cid = String(normalized.contentId);
      setHighlightIds((prev) => {
        if (!prev.has(cid)) return prev;
        const next = new Set(prev);
        next.delete(cid);
        return next;
      });
    }
  }, [activeTab]);

  // 打开预览时拉详情；按当前 tab 的 preview item.contentId 触发,
  // 切 tab 后 deps 变化会重新触发新的 cid 拉取
  useEffect(() => {
    if (!previewItem) {
      return;
    }
    const cid = String(previewItem.contentId ?? "");
    if (!cid) return;
    let cancelled = false;
    setPreviews((prev) => {
      const cur = prev[activeTab];
      if (!cur || cur.item !== previewItem) return prev;
      return { ...prev, [activeTab]: { ...cur, loading: true, error: "", data: null } };
    });
    getActivityInfo(cid)
      .then((res) => {
        if (cancelled) return;
        const body = res?.data || {};
        setPreviews((prev) => {
          const cur = prev[activeTab];
          if (!cur || cur.item !== previewItem) return prev;
          if (body.success === false) {
            return {
              ...prev,
              [activeTab]: { ...cur, error: body.message || "接口返回失败", loading: false },
            };
          }
          return {
            ...prev,
            [activeTab]: { ...cur, data: body.result || body || {}, loading: false },
          };
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setPreviews((prev) => {
          const cur = prev[activeTab];
          if (!cur || cur.item !== previewItem) return prev;
          return {
            ...prev,
            [activeTab]: { ...cur, error: err?.message || "获取详情失败", loading: false },
          };
        });
      });
    return () => {
      cancelled = true;
    };
  }, [previewItem, activeTab]);

  // 抢票 Tab 手动输入的活动 ID
  const [manualCid, setManualCid] = useState("");

  // 切换授权时重置自动弹窗标记
  useEffect(() => {
    initialDialogOpenedRef.current = false;
  }, [activeLicense?.code]);

  // 自用模式且无 cookies 时,静默写入默认值
  useEffect(() => {
    if (mode === "self" && !hasCookies) {
      setCookiesRef.current(DEFAULT_COOKIES);
    }
  }, [mode, hasCookies]);

  // 他用模式:无 cookies 时强制弹出录入框(仅一次)
  useEffect(() => {
    if (mode !== "other") return;
    if (initialDialogOpenedRef.current) return;
    if (!hasCookies) {
      setCookiesDialogOpen(true);
      initialDialogOpenedRef.current = true;
    }
  }, [mode, hasCookies]);

  // 授权降级/切换时:若当前 activeTab 是新授权看不到的页签(我的订单 / 授权工坊),
  // 自动跳回"活动列表",避免菜单里点不到这个 tab 却还在显示
  // (我的积分页签始终展示,不受授权影响 —— 只有页签内的 VIP 按钮受 canFarmPoints 控制)
  useEffect(() => {
    if (licenseLoading) return;
    if (activeTab === "myOrders" && !showMyOrders) {
      setActiveTab("activities");
    } else if (
      (activeTab === "studio" ||
        activeTab === "hotActivities" ||
        activeTab === "waitlist") &&
      !isAdminMode
    ) {
      setActiveTab("activities");
    }
  }, [licenseLoading, activeTab, showMyOrders, isAdminMode]);

  const removeQueue = (id) => {
    dispatch({ type: "REMOVE", id });
  };

  const handleSeckillSuccess = (queueId) => {
    dispatch({ type: "REMOVE", id: queueId });
    // 没有「我的订单」页签授权 → 不强制跳转(避免切到一个菜单里点不到的 tab)
    if (canBulkRefund) {
      setActiveTab("myOrders");
    } else {
      message.info("订单已提交,当前授权未开通「我的订单」页签,可在弹窗中查看结果");
    }
  };

  // 切换账号:由 AccountIndicator 下拉菜单触发 → 弹确认 Modal
  const requestSwitchAccount = () => setSwitchConfirmOpen(true);
  const confirmSwitchAccount = () => {
    clearCookies();
    clearActiveLicense();
    setActiveLicense(null);
    setLicenseUnlocked(false);
    setForceReLogin(true);
    setSwitchConfirmOpen(false);
  };

  // 打开场次选择弹窗(从活动列表"选择场次"或抢票页签手动输入触发)
  const openSessionDialog = ({ contentId, title }) => {
    if (queues.length >= MAX_QUEUES) {
      message.warning(
        `已达上限 ${MAX_QUEUES} 个队列,请先删除一个再添加`,
      );
      return;
    }
    const safeId = String(contentId ?? "").trim();
    if (!safeId) {
      message.warning("活动 ID 无效");
      return;
    }
    setSessionDialog({ contentId: safeId, title: title || "" });
  };

  // 抢票 Tab 手动输入 → 打开场次选择弹窗
  const handleManualGrab = () => {
    openSessionDialog({ contentId: manualCid, title: "" });
  };

  // 推进到下一步:所有人都要手动选人,没有人按报名顺序自动选;
  // 如果已经从 SessionSelectDialog 预选了(selectedIds 非空),跳过 Step2 直接进 Step3
  const proceedToNextStep = useCallback((queueId) => {
    const q = queuesRef.current.find((x) => x.id === queueId);
    if (!q) return;
    const nextStep =
      q.selectedIds && q.selectedIds.length > 0 ? 2 : 1;
    dispatch({
      type: "UPDATE",
      id: queueId,
      patch: { activeStep: nextStep },
    });
  }, []);

  // Step2 → Step3
  const handleStep2Confirm = useCallback((queueId, ids, fullList) => {
    dispatch({
      type: "UPDATE",
      id: queueId,
      patch: {
        selectedIds: ids,
        personalList: Array.isArray(fullList) ? fullList : [],
        activeStep: 2,
      },
    });
  }, []);

  // Step1 确认 → 进入 qptime 等待 / 自动推进
  const handleStep1Confirm = useCallback(
    (queueId) =>
      async ({
        contentId,
        screenId,
        screenName,
        screenDate,
        screenStartTime,
        activityInfo: cached,
      }) => {
        const cur = queuesRef.current.find((q) => q.id === queueId);
        if (!cur) return;
        const myVersion = cur.confirmVersion + 1;
        const msgKey = `step1-confirm-${queueId}`;
        console.log(
          "[App] Step1 confirm:",
          contentId,
          screenId,
          screenName,
          "queueId=",
          queueId,
          "version=",
          myVersion,
        );

        // 抢占版本号,丢掉所有 in-flight 旧回调
        dispatch({ type: "BUMP_VERSION", id: queueId });
        dispatch({
          type: "UPDATE",
          id: queueId,
          patch: {
            screenId,
            screenName,
            screenDate: screenDate ?? cur.screenDate ?? "",
            screenStartTime: screenStartTime ?? cur.screenStartTime ?? "",
            // 如果 cur 里已有 selectedIds/personalList(来自弹窗预选),
            // 保留;否则按原逻辑重置为空(场景:Step1ScreenList 里换场次)
            selectedIds:
              cur.selectedIds && cur.selectedIds.length > 0
                ? cur.selectedIds
                : [],
            personalList:
              cur.personalList && cur.personalList.length > 0
                ? cur.personalList
                : [],
            qptime: null,
            remark: "",
            maxPersonCount: null,
            maxSessionCount: null,
          },
        });

        // 复用 Step1ScreenList 已经拉到的 activityInfo;无则 fallback
        let data = cached;
        if (!data) {
          dispatch({
            type: "UPDATE",
            id: queueId,
            patch: { qptimeLoading: true },
          });
          try {
            const resp = await getActivityInfo(contentId);
            if (getCurrentVersion(queuesRef, queueId) !== myVersion) return;
            data = resp.data;
          } catch (err) {
            if (getCurrentVersion(queuesRef, queueId) !== myVersion) return;
            console.error("[App] activityInfo error:", err);
            message.destroy(msgKey);
            message.error(
              "获取活动信息失败:" + (err?.message || "未知错误"),
            );
            proceedToNextStep(queueId);
            dispatch({
              type: "UPDATE",
              id: queueId,
              patch: { qptimeLoading: false },
            });
            return;
          }
        }

        message.destroy(msgKey);

        const result = data?.result ?? {};
        const remarkText =
          result.remark ??
          result.remarks ??
          result.rule ??
          result.rules ??
          result.note ??
          result.notes ??
          result.description ??
          result.desc ??
          result.tips ??
          result.tip ??
          "";
        const parsed = parseRemark(remarkText);

        // 解析活动名称,用于队列 title 显示(同步路径下 cached 也能拿到)
        const titleText =
          result.title ??
          result.activityTitle ??
          result.actTitle ??
          result.name ??
          result.activityName ??
          "";

        const raw =
          result.qptime ??
          result.qpTime ??
          result.qp_time ??
          result.qpStartTime ??
          result.startTime ??
          result.start_time ??
          result.starttime ??
          result.kssj ??
          result.kptime;

        if (raw === undefined || raw === null || raw === "") {
          message.warning("未取到 qptime 字段,按就绪处理(请看 console 日志)");
          dispatch({
            type: "UPDATE",
            id: queueId,
            patch: { title: titleText || cur.title, remark: remarkText, ...parsed },
          });
          proceedToNextStep(queueId);
          dispatch({
            type: "UPDATE",
            id: queueId,
            patch: { qptimeLoading: false },
          });
          return;
        }

        let num = Number(raw);
        let ts;
        if (Number.isFinite(num) && num > 0) {
          ts = num > 1e12 ? num : num * 1000;
        } else {
          const parsedDate = Date.parse(String(raw).replace(/-/g, "/"));
          if (Number.isFinite(parsedDate)) {
            ts = parsedDate;
            num = ts;
          }
        }
        if (!Number.isFinite(ts)) {
          message.warning("qptime 值无法识别:" + raw + ",按就绪处理");
          dispatch({
            type: "UPDATE",
            id: queueId,
            patch: { remark: remarkText, ...parsed },
          });
          proceedToNextStep(queueId);
          dispatch({
            type: "UPDATE",
            id: queueId,
            patch: { qptimeLoading: false },
          });
          return;
        }

        console.log(
          "[App] qptime parsed:",
          raw,
          "->",
          ts,
          "now=",
          Date.now(),
          "diff=",
          ts - Date.now(),
        );

        dispatch({
          type: "UPDATE",
          id: queueId,
          patch: {
            title: titleText || cur.title,
            remark: remarkText,
            maxPersonCount: parsed.maxPersonCount,
            maxSessionCount: parsed.maxSessionCount,
            qptime: ts,
            qptimeLoading: false,
          },
        });

        // 抢票前 1min 抢回窗口焦点 + 系统通知(主进程统一按"最早 qptime"调度):
        // 用户在 macOS 多桌面 / 最小化状态下也能提前看到即将开始的抢票,
        // 避免开抢瞬间才匆忙切窗口错过窗口期
        if (
          ts > Date.now() &&
          typeof window !== "undefined" &&
          window.electronEnv?.schedulePrefocus
        ) {
          window.electronEnv.schedulePrefocus({
            qptime: ts,
            title: titleText || cur.title || "",
            screenName: screenName || "",
          });
        }

        if (ts <= Date.now()) {
          proceedToNextStep(queueId);
        } else {
          message.info(
            `抢票时间 ${formatQptime(ts)},进入倒计时`,
          );
        }
      },
    [proceedToNextStep],
  );

  // 抢票前 1min 推送:监听 queues 变化,把"最早 qptime"重新同步给主进程调度。
  // 单 Step1 设置路径(line 1422)只在新建/重选时触发一次,队列从磁盘恢复 / App 重启
  // 不会重新跑 Step1 → 漏调度。这里兜底:任何 qptime 变化都按"最早"原则重发一次,
  // 主进程 setPrefocus 内部已有"更早替换、更晚忽略"的去重逻辑,不会重复弹
  const earliestQptimeKey = useMemo(() => {
    let ts = null;
    let title = "";
    let screenName = "";
    const cutoff = Date.now() + 60 * 1000;
    for (const q of queues) {
      if (!Number.isFinite(q.qptime) || q.qptime <= cutoff) continue;
      if (ts === null || q.qptime < ts) {
        ts = q.qptime;
        title = q.title || "";
        screenName = q.screenName || "";
      }
    }
    return ts === null ? null : `${ts}|${title}|${screenName}`;
  }, [queues]);
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !window.electronEnv?.schedulePrefocus
    ) {
      return;
    }
    if (!earliestQptimeKey) return;
    const [tsStr, title, screenName] = earliestQptimeKey.split("|");
    const ts = Number(tsStr);
    if (!Number.isFinite(ts)) return;
    window.electronEnv.schedulePrefocus({
      qptime: ts,
      title: title || "",
      screenName: screenName || "",
    });
  }, [earliestQptimeKey]);

  // 热门活动 → 活动详情预览弹窗中的「选择场次」按钮 → 走标准场次选择弹窗
  const handleActivityPick = ({ contentId, title }) => {
    openSessionDialog({ contentId, title });
  };

  // 场次选择确认 → 新建队列 + 跳转到「我的预约」
  const handleSessionConfirm = useCallback(
    ({
      contentId,
      screenId,
      screenName,
      screenDate,
      screenStartTime,
      title,
      activityInfo,
      selectedIds,
      personalList,
    }) => {
      if (queues.length >= MAX_QUEUES) {
        message.warning(
          `已达上限 ${MAX_QUEUES} 个队列,请先删除一个再添加`,
        );
        setSessionDialog(null);
        return;
      }
      if (contentId && queues.some((q) => q.contentId === contentId)) {
        message.warning(`活动 ${contentId} 已在队列中,请勿重复添加`);
        setSessionDialog(null);
        return;
      }
      const id = `q_${++nextIdRef.current}`;
      const seedTitle = title || "";
      const seedSelectedIds = Array.isArray(selectedIds) ? selectedIds : [];
      const seedPersonalList = Array.isArray(personalList) ? personalList : [];
      // 创建队列(先 dispatch + 手动同步 ref,让后续 handleStep1Confirm 能找到新队列)
      dispatch({ type: "CREATE", id, contentId, title: seedTitle });
      queuesRef.current = [
        ...queuesRef.current,
        {
          ...makeNewQueue(contentId, id, seedTitle),
          screenId,
          screenName,
          screenDate: screenDate || "",
          screenStartTime: screenStartTime || "",
          selectedIds: seedSelectedIds,
          personalList: seedPersonalList,
        },
      ];
      // 关闭弹窗 + 跳转
      setSessionDialog(null);
      setActiveTab("myGrab");
      message.loading({
        content: `已新建队列 · 场次「${screenName}」`,
        key: `queue-create-${id}`,
        duration: 0,
      });
      // 复用 handleStep1Confirm 解析 qptime / remark / 推进 activeStep
      handleStep1Confirm(id)({
        contentId,
        screenId,
        screenName,
        screenDate,
        screenStartTime,
        activityInfo,
      });
      setTimeout(() => message.destroy(`queue-create-${id}`), 800);
    },
    [handleStep1Confirm, queues.length],
  );

  // 候补命中的"自动入队":与 handleSessionConfirm 行为一致,但不关弹窗、不切 tab、不弹 message
  // 通过 ref 暴露给候补轮询 effect 调用(那里 useEffect deps=[] 固定 interval,不能直接闭包会变的 callback)
  // 返回新队列 id;已达 MAX_QUEUES / 重复 contentId 时返回 null
  const createQueueFromWaitlist = useCallback(
    ({
      contentId,
      title,
      screenId,
      screenName,
      screenDate,
      screenStartTime,
      activityInfo,
    }) => {
      const current = queuesRef.current;
      if (current.length >= MAX_QUEUES) return null;
      if (contentId && current.some((q) => q.contentId === contentId)) {
        return null;
      }
      const id = `q_${++nextIdRef.current}`;
      const seedTitle = title || "";
      dispatch({ type: "CREATE", id, contentId, title: seedTitle });
      queuesRef.current = [
        ...current,
        {
          ...makeNewQueue(contentId, id, seedTitle),
          screenId,
          screenName,
          screenDate: screenDate || "",
          screenStartTime: screenStartTime || "",
          selectedIds: [],
          personalList: [],
        },
      ];
      handleStep1Confirm(id)({
        contentId,
        screenId,
        screenName,
        screenDate,
        screenStartTime,
        activityInfo,
      });
      return id;
    },
    [handleStep1Confirm],
  );
  // 同步 ref
  useEffect(() => {
    createQueueFromWaitlistRef.current = createQueueFromWaitlist;
  }, [createQueueFromWaitlist]);

  // SessionSelectDialog 用:已满场次旁点「加入候补」 → 新建候补项
  const handleAddWaitlist = useCallback(
    ({ contentId, title, screenId, screenName, screenDate, screenStartTime }) => {
      // 候补功能仅管理员开放
      if (!isAdminMode) {
        message.warning("候补功能仅管理员授权可用");
        return false;
      }
      if (waitlists.length >= MAX_WAITLISTS) {
        message.warning(`已达上限 ${MAX_WAITLISTS} 个候补,请先删除几个`);
        return false;
      }
      // dedupe:同 (contentId, screenId) 不重复加入
      const dup = waitlists.some(
        (w) =>
          String(w.contentId) === String(contentId) &&
          String(w.screenId) === String(screenId),
      );
      if (dup) {
        message.info(`「${screenName}」已在候补中`);
        return false;
      }
      const id = `wl_${++nextWlIdRef.current}`;
      setWaitlists((prev) => [
        ...prev,
        makeWaitlist({
          contentId,
          title,
          screenId,
          screenName,
          screenDate,
          screenStartTime,
          mode,
          kind: "session",
          id,
        }),
      ]);
      // 立即触发一次轮询,用户加入后秒级看到「上次检测」更新
      triggerPollRef.current?.();
      message.success(`已加入候补 · ${screenName}`);
      // 关闭场次选择弹窗(用户已在 SessionSelectDialog 内)+ 跳转到候补管理
      setSessionDialog(null);
      setActiveTab("waitlist");
      return true;
    },
    [waitlists, mode, isAdminMode],
  );

  // SessionSelectDialog / ActivityListPage 用:活动级 buttonStatus=full 时添加
  // 「全活动级」候补 —— 任意场次 remain > 0 即视为命中
  const handleAddActivityWaitlist = useCallback(
    ({ contentId, title }) => {
      // 候补功能仅管理员开放
      if (!isAdminMode) {
        message.warning("候补功能仅管理员授权可用");
        return false;
      }
      if (waitlists.length >= MAX_WAITLISTS) {
        message.warning(`已达上限 ${MAX_WAITLISTS} 个候补,请先删除几个`);
        return false;
      }
      // dedupe:同 contentId 且 kind=activity 不重复
      const dup = waitlists.some(
        (w) =>
          String(w.contentId) === String(contentId) && w.kind === "activity",
      );
      if (dup) {
        message.info(`活动 ${title || contentId} 已在活动级候补中`);
        return false;
      }
      const id = `wl_${++nextWlIdRef.current}`;
      setWaitlists((prev) => [
        ...prev,
        makeWaitlist({
          contentId,
          title,
          mode,
          kind: "activity",
          id,
        }),
      ]);
      triggerPollRef.current?.();
      message.success(`已加入活动级候补 · ${title || contentId}`);
      // 关闭场次选择弹窗 + 跳转到候补管理,让用户立即看到刚加入的项
      setSessionDialog(null);
      setActiveTab("waitlist");
      return true;
    },
    [waitlists, mode, isAdminMode],
  );

  // 候补页用:取消候补
  const handleRemoveWaitlist = useCallback((id) => {
    setWaitlists((prev) => prev.filter((w) => w.id !== id));
  }, []);

  // 候补页用:把已通知项重置回等待中(用户想重新监听)
  const handleResetWaitlist = useCallback((id) => {
    setWaitlists((prev) =>
      prev.map((w) =>
        w.id === id
          ? {
              ...w,
              notifiedAt: null,
              lastCheckedAt: Date.now(),
              expired: false,
            }
          : w,
      ),
    );
    // 重置后立即检测一次
    triggerPollRef.current?.();
  }, []);

  // 候补页用:立即手动触发一次检测(复用轮询逻辑,但只对单条)
  const handleManualCheckWaitlist = useCallback(async (id) => {
    const w = waitlistsRef.current.find((x) => x.id === id);
    if (!w) return;
    if (w.notifiedAt) return;
    let screens = [];
    try {
      const { data } = await getScreenList(w.contentId);
      if (data?.success) screens = Array.isArray(data.result) ? data.result : [];
    } catch (e) {
      message.error("检测失败:" + (e?.message || "未知错误"));
      return;
    }
    const checkedAt = Date.now();
    // activity 级:任意场次 votes(剩余) > 0
    if (w.kind === "activity") {
      const available = screens.find((s) => Number(s.votes) > 0);
      if (available) {
        const remain = Number(available.votes);
        setWaitlists((prev) =>
          prev.map((x) =>
            x.id === id
              ? {
                  ...x,
                  lastCheckedAt: checkedAt,
                  lastRemain: remain,
                  notifiedScreenName: available.name || "",
                  notifiedScreenDate: available.date || "",
                  notifiedScreenStartTime: available.startTime || "",
                }
              : x,
          ),
        );
        message.success(
          `剩余 ${remain} 张(场次:${available.name}),可在「活动列表」点击该活动手动抢票`,
        );
      } else {
        setWaitlists((prev) =>
          prev.map((x) =>
            x.id === id ? { ...x, lastCheckedAt: checkedAt, lastRemain: 0 } : x,
          ),
        );
        message.info("暂无可用余票,继续候补中");
      }
      return;
    }
    // session 级
    const screen = screens.find(
      (s) => String(s.id) === String(w.screenId),
    );
    if (!screen) {
      setWaitlists((prev) =>
        prev.map((x) =>
          x.id === id
            ? { ...x, expired: true, lastCheckedAt: checkedAt }
            : x,
        ),
      );
      message.warning("场次已下线");
      return;
    }
    const remain = Number(screen.votes);
    if (remain > 0) {
      setWaitlists((prev) =>
        prev.map((x) =>
          x.id === id
            ? { ...x, lastCheckedAt: checkedAt, lastRemain: remain }
            : x,
        ),
      );
      message.success(`剩余 ${remain} 张,可在「活动列表」点击该活动手动抢票`);
    } else {
      setWaitlists((prev) =>
        prev.map((x) =>
          x.id === id ? { ...x, lastCheckedAt: checkedAt, lastRemain: 0 } : x,
        ),
      );
      message.info("暂无可用余票,继续候补中");
    }
  }, []);

  // ===== 抢票 Tab 内容(手动输入活动 ID 入口,不含队列) =====
  const grabContent = (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card
        title={
          <Space>
            <ThunderboltOutlined style={{ color: "var(--tech-blue)" }} />
            <span>手动输入活动 ID</span>
          </Space>
        }
        extra={
          <Text type="secondary" style={{ fontSize: 12 }}>
            选择场次后会跳转到「我的预约」
          </Text>
        }
      >
        <Space.Compact style={{ width: "100%" }}>
          <Input
            size="large"
            addonBefore="活动 ID"
            placeholder="例如 136437"
            value={manualCid}
            onChange={(e) => setManualCid(e.target.value)}
            onPressEnter={handleManualGrab}
            allowClear
            disabled={queues.length >= MAX_QUEUES}
          />
          <Button
            type="primary"
            size="large"
            icon={<EnterOutlined />}
            onClick={handleManualGrab}
            disabled={queues.length >= MAX_QUEUES}
          >
            查询场次
          </Button>
        </Space.Compact>
      </Card>
    </Space>
  );

  // ===== 我的预约 Tab 内容(仅展示队列,不支持新增) =====
  const myGrabContent = (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card>
        <Space
          style={{
            justifyContent: "space-between",
            width: "100%",
            alignItems: "center",
          }}
        >
          <Text type="secondary" style={{ fontSize: 12 }}>
            队列来源:「活动列表」跳转 或
            「抢票」页签手动输入活动 ID
          </Text>
          <Tag style={{ margin: 0 }}>
            当前 {queues.length} / {MAX_QUEUES}
          </Tag>
        </Space>
      </Card>

      {queues.length === 0 ? (
        <Card>
          <Space
            direction="vertical"
            size={8}
            align="center"
            style={{ width: "100%" }}
          >
            <Text type="secondary">暂无抢票队列</Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              在「活动列表」点选活动 · 或在「抢票」页签输入活动 ID
            </Text>
          </Space>
        </Card>
      ) : (
        <div className="tech-queue-grid">
          {queues.map((q) => (
            <QueueCard
              key={q.id}
              queue={q}
              mode={mode}
              hasCookies={hasCookies}
              prePickPersons={prePickPersons}
              autoSubmit={autoSubmit}
              now={now}
              onStep1Confirm={handleStep1Confirm}
              onStep2Confirm={handleStep2Confirm}
              onProceed={proceedToNextStep}
              onRemove={removeQueue}
              onSeckillSuccess={handleSeckillSuccess}
              highlight={highlightQueueId === q.id}
            />
          ))}
        </div>
      )}
    </Space>
  );

  // ===== 帮助 Tab 内容 =====
  const HelpPage = () => <InstructionsPanel />;

  // 授权闸门:未解锁且非管理员模式时才渲染 LicenseGate
  if (licenseLoading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--tech-bg)",
        }}
      >
        <Spin tip="校验授权中…" />
      </div>
    );
  }

  // 「我的订单」页签受授权码闸门控制(showMyOrders);
// 「我的积分」页签始终展示,不受授权影响 —— 只有页签内的 VIP 按钮受 canFarmPoints 控制
// (isAdminMode / showMyOrders 已提前到 useEffect 之前声明,
//  避免 TDZ:useEffect 依赖数组在 render 时就求值,见上面)
  const tabItems = [
    { key: "activities", label: "活动列表" },
  ];
  if (isAdminMode) tabItems.push({ key: "hotActivities", label: "热门活动" });
  tabItems.push(
    { key: "grab", label: "手动查询" },
    { key: "myGrab", label: "我的预约" },
  );
  if (isAdminMode) tabItems.push({ key: "waitlist", label: "我的候补" });
  if (showMyOrders) tabItems.push({ key: "myOrders", label: "我的订单" });
  tabItems.push({ key: "myIntegral", label: "我的积分" });
  tabItems.push({ key: "help", label: "使用说明" });
  if (isAdminMode) {
    tabItems.push({ key: "studio", label: "授权工坊" });
  }

  // 登录完成后再做授权判断:已登录 + 已授权 → 渲染主界面;已登录 + 未授权 → 弹 LicenseGate
  // (登录流程本身不需要授权码,授权码只是抢票功能的开关)
  const isUnlocked = licenseUnlocked || isAdminMode;

  return (
    <LoginRedirect forceReLogin={forceReLogin} onReLoginComplete={() => { setCookiesDialogOpen(false); setForceReLogin(false); setActiveTab("activities"); }}>
      {isUnlocked ? (
        <Layout style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
          <Header className="tech-header" style={{ paddingInline: 24, flexShrink: 0 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
          }}
        >
          <Space direction="vertical" size={2}>
            <h1
              style={{
                fontSize: 20,
                lineHeight: 1.2,
                margin: 0,
                fontWeight: 600,
                color: "#111827",
              }}
            >
              北漂的票
            </h1>
          </Space>

          <Space size={8} align="center">
            <LicenseBadge license={activeLicense} />
            <AccountIndicator onRequestSwitch={requestSwitchAccount} />
          </Space>
        </div>
      </Header>

      <div className="tech-nav" style={{ flexShrink: 0 }}>
        <Menu
          mode="horizontal"
          selectedKeys={[activeTab]}
          onClick={({ key }) => setActiveTab(key)}
          items={tabItems}
        />
      </div>

      <Content
        style={{
          // 热门活动 tab 去掉底部 padding —— 底部工具条用 sticky bottom:0 钉住,
          // 不留 padding-bottom 空隙。其他 tab 保持 24px 全围 padding。
          padding:
            activeTab === "help"
              ? 0
              : activeTab === "hotActivities"
              ? "24px 24px 0"
              : 24,
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
        }}
      >
        <div style={{ width: "100%" }}>
          {activeTab === "activities" && (
            <ActivityListPage
              onPick={handleActivityPick}
              previewItem={previewItem}
              setPreviewItem={wrappedSetPreviewItem}
              onItemsRefreshed={handleActivityItemsRefreshed}
              onClearHighlight={handleClearHighlight}
              listRefreshTick={listRefreshTick}
              highlightIds={highlightIds}
              pendingPreviewCid={pendingPreviewCid}
              onPendingPreviewConsumed={() => setPendingPreviewCid(null)}
            />
          )}
          {activeTab === "grab" && grabContent}
          {activeTab === "myGrab" && myGrabContent}
          {activeTab === "hotActivities" && isAdminMode && (
            <HotActivitiesPage
              setPreviewItem={wrappedSetPreviewItem}
              onItemsChanged={(list) =>
                setTabItemsByTab((prev) =>
                  prev.hotActivities === list
                    ? prev
                    : { ...prev, hotActivities: list },
                )
              }
            />
          )}
          {activeTab === "waitlist" && isAdminMode && (
            <WaitlistPage
              waitlists={waitlists}
              onRemove={handleRemoveWaitlist}
              onReset={handleResetWaitlist}
              onManualCheck={handleManualCheckWaitlist}
              now={now}
              lastPolledAt={lastPolledAt}
              pollIntervalMs={waitlistPollIntervalMs}
              onChangePollInterval={setWaitlistPollIntervalMs}
            />
          )}
          {activeTab === "myOrders" && <MyOrdersPage />}
          {/* 我的积分:保持挂载,切走 tab 时仅 display:none 隐藏 —— 进度条和刷积分循环不被打断 */}
          <div style={{ display: activeTab === "myIntegral" ? "block" : "none" }}>
            <MyIntegralPage canFarmPoints={canFarmPoints} />
          </div>
          {activeTab === "help" && <HelpPage />}
          {activeTab === "studio" && <LicenseStudio />}
        </div>
      </Content>

      <CookiesDialog
        open={cookiesDialogOpen}
        mode={mode}
        onClose={() => setCookiesDialogOpen(false)}
      />

      <SessionSelectDialog
        open={!!sessionDialog}
        contentId={sessionDialog?.contentId}
        mode={mode}
        prePickPersons={prePickPersons}
        initialTitle={sessionDialog?.title || ""}
        onClose={() => setSessionDialog(null)}
        onConfirm={handleSessionConfirm}
        waitlists={isAdminMode ? waitlists : []}
        onAddWaitlist={isAdminMode ? handleAddWaitlist : undefined}
        onAddActivityWaitlist={isAdminMode ? handleAddActivityWaitlist : undefined}
        onRemoveWaitlist={isAdminMode ? handleRemoveWaitlist : undefined}
        onJumpToWaitlistTab={() => setActiveTab("waitlist")}
      />

      {/* 活动详情预览 Modal —— 挂在 App 顶层。
          每个 tab 独立持一份 preview bundle(活动列表 / 热门活动互不干扰):
          - previewItem/previewData/... 取的是当前 activeTab 那一份
          - open 条件:当前 tab 有 preview item
          - 关 / 选场次 走 wrappedSetPreviewItem(null),只清当前 tab 那份 */}
      <ActivityPreviewModal
        previewItem={previewItem}
        previewData={previewData}
        previewLoading={previewLoading}
        previewError={previewError}
        open={previewOpen}
        onClose={() => wrappedSetPreviewItem(null)}
        onPick={handleActivityPick}
        onNavigate={wrappedSetPreviewItem}
        siblingItems={siblingItems}
      />

      <Modal
        title="切换账号?"
        open={switchConfirmOpen}
        onOk={confirmSwitchAccount}
        onCancel={() => setSwitchConfirmOpen(false)}
        okText="确认切换"
        cancelText="取消"
        okButtonProps={{ danger: true }}
      >
        将清空当前 cookies 和激活的授权码,需要重新登录或激活。
      </Modal>
        </Layout>
      ) : (
        // 已登录但未授权:渲染 LicenseGate 让用户激活授权码
        // 这里不再 clearCookies —— 用户已经完成登录,激活授权不需要重登
        <LicenseGate
          license={activeLicense}
          onActivated={(lic) => {
            setActiveLicense(lic);
            setLicenseUnlocked(Boolean(lic));
            setActiveTab("activities");
          }}
        />
      )}
    </LoginRedirect>
  );
};

export default App;