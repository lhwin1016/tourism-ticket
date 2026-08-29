import React, { useCallback, useEffect, useReducer, useRef, useState } from "react";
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
import { useCookies } from "./context/CookieContext";
import { getActivityInfo, getCalendarDay } from "./api/ticket";
import { DEFAULT_COOKIES } from "./config/defaults";
import { parseRemark } from "./utils/remarkParser";
import { parseCalendarHtml } from "./utils/calendarParser";
import { getActiveLicense, clearActiveLicense } from "./utils/licenseValidator";

const { Header, Content, Footer } = Layout;
const { Text } = Typography;

const MAX_QUEUES = 6;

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
  const { hasCookies, setCookies, clearCookies, cookies } = useCookies();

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

  // prePickPersons / autoSubmit 由授权码决定
// prePickPersons: 他用模式下,开启=选完场次立即选人;关闭=倒计时结束后弹窗选人
// autoSubmit: 自用模式默认 true;他用模式由授权码决定
  const prePickPersons = activeLicense?.prePickPersons ?? false;
  const autoSubmit = activeLicense?.autoSubmit ?? false;
  // farmPoints / bulkRefund: 授权码里勾了才能看到对应功能
  const canFarmPoints = activeLicense?.farmPoints === true;
  const canBulkRefund = activeLicense?.bulkRefund === true;

  // mode 由授权码决定
  const mode = activeLicense?.mode === "self" ? "self" : "other";

  // 管理员模式:输入 ADMIN_LICENSE_CODES 中任一授权码即获得 Studio tab + 自用模式
  const isAdminMode = isAdminLicenseCode(activeLicense?.code);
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
  const [queues, dispatch] = useReducer(queueReducer, [], (initArg) => {
    // 启动时从 localStorage 还原持久化的队列，让用户关浏览器 / 切换授权后
    // 仍然能看到之前创建的抢票队列（只有手动删除按钮才会真正移除）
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

  // 队列变化时同步写回 localStorage（增删改全部持久化）
  useEffect(() => {
    try {
      localStorage.setItem("ticket_queues", JSON.stringify(queues));
    } catch {
      // quota / 隐私模式等场景下静默忽略，不影响界面交互
    }
  }, [queues]);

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
  const handleActivityItemsRefreshed = useCallback((newItems) => {
    const d = new Date();
    const key = `${d.getFullYear()}-${d.getMonth() + 1}`;
    const ids = new Set(
      (newItems || [])
        .map((it) => (it != null ? String(it.contentId ?? "") : ""))
        .filter((s) => s !== ""),
    );
    baselineByMonthRef.current[key] = ids;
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

    const notify = (title, body) => {
      try {
        window.electronEnv.notifyActivityNew({ title, body });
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
      // 推系统通知
      notify(title, body);
      // 红框高亮:把新 id 累加进 highlightIds,ActivityListPage 渲染时据此加红色边框
      setHighlightIds((prev) => {
        const next = new Set(prev);
        newIds.forEach((id) => next.add(id));
        return next;
      });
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
    const off = window.electronEnv.onActivityJumpToList(() => {
      setActiveTab("activities");
      setListRefreshTick((t) => t + 1);
    });
    return () => {
      try {
        off?.();
      } catch (e) {
        console.warn("[ActivityPoll] onActivityJumpToList unsubscribe failed:", e?.message);
      }
    };
  }, []);

  // cookies 弹窗
  const [cookiesDialogOpen, setCookiesDialogOpen] = useState(false);
  const initialDialogOpenedRef = useRef(false);

  // 切换账号确认弹窗(由 AccountIndicator 的下拉菜单触发)
  const [switchConfirmOpen, setSwitchConfirmOpen] = useState(false);

  // 场次选择弹窗：{ contentId, title } | null
  const [sessionDialog, setSessionDialog] = useState(null);

  // 活动介绍预览：当前选中的活动项 + 详情数据（提升到 App 层以便跨 Tab 保留，
  // 让用户「选择场次」跳转到我的预约后切回活动列表还能继续查看介绍）
  const [previewItem, setPreviewItem] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState("");

  // 打开预览时拉详情；放在 App 层是为了 ActivityListPage 卸载-重挂后能复用数据，
  // 避免回到活动列表时再闪一次 loading。
  useEffect(() => {
    if (!previewItem) {
      setPreviewData(null);
      setPreviewError("");
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError("");
    setPreviewData(null);
    getActivityInfo(previewItem.contentId)
      .then((res) => {
        if (cancelled) return;
        const body = res?.data || {};
        if (body.success === false) {
          setPreviewError(body.message || "接口返回失败");
          return;
        }
        setPreviewData(body.result || body || {});
      })
      .catch((err) => {
        if (cancelled) return;
        setPreviewError(err?.message || "获取详情失败");
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [previewItem?.contentId]);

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
    } else if (activeTab === "studio" && !isAdminMode) {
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

  // 活动列表 → 打开场次选择弹窗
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
    { key: "grab", label: "手动查询" },
    { key: "myGrab", label: "我的预约" },
  ];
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
        <Layout style={{ minHeight: "100vh" }}>
          <Header className="tech-header" style={{ paddingInline: 24 }}>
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
              文旅票务 · 抢票终端
            </h1>
          </Space>

          <Space size={8} align="center">
            <LicenseBadge license={activeLicense} />
            <AccountIndicator onRequestSwitch={requestSwitchAccount} />
          </Space>
        </div>
      </Header>

      <div className="tech-nav">
        <Menu
          mode="horizontal"
          selectedKeys={[activeTab]}
          onClick={({ key }) => setActiveTab(key)}
          items={tabItems}
        />
      </div>

      <Content style={{ padding: activeTab === "help" ? 0 : 24 }}>
        <div style={{ width: "100%" }}>
          {activeTab === "activities" && (
            <ActivityListPage
              onPick={handleActivityPick}
              previewItem={previewItem}
              setPreviewItem={setPreviewItem}
              previewData={previewData}
              previewLoading={previewLoading}
              previewError={previewError}
              onItemsRefreshed={handleActivityItemsRefreshed}
              onClearHighlight={handleClearHighlight}
              listRefreshTick={listRefreshTick}
              highlightIds={highlightIds}
            />
          )}
          {activeTab === "grab" && grabContent}
          {activeTab === "myGrab" && myGrabContent}
          {activeTab === "myOrders" && <MyOrdersPage />}
          {/* 我的积分:保持挂载,切走 tab 时仅 display:none 隐藏 —— 进度条和刷积分循环不被打断 */}
          <div style={{ display: activeTab === "myIntegral" ? "block" : "none" }}>
            <MyIntegralPage canFarmPoints={canFarmPoints} />
          </div>
          {activeTab === "help" && <HelpPage />}
          {activeTab === "studio" && <LicenseStudio />}
        </div>
      </Content>

      <Footer style={{ textAlign: "center" }}>
        <Text type="secondary">
          本工具仅供个人使用 · 请求经由本地 dev proxy 转发到{" "}
          <Text code>https://hdwlszpt.bjhddsj.cn</Text>
        </Text>
      </Footer>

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