import React, { useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  Empty,
  Input,
  List,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from "antd";
import { getActivityInfo, getScreenList } from "../api/ticket";
import { useCookies } from "../context/CookieContext";
import { matchCount } from "../utils/remarkParser";
import CountdownPanel from "./CountdownPanel";

const { Text } = Typography;

// module-level 守门: 同一 cid 全局只允许一条 in-flight 请求,
// 防止 StrictMode 双 mount 下两条同 cid 请求同时在飞。
// 注意:这个 Set 会跨组件实例持久,组件卸载时不能简单清掉(会丢失 in-flight 锁),
// 实际使用 finally 块清理。
const inflightCids = new Set();

const sexMap = { 0: "不限", 1: "男", 2: "女" };

const formatDate = (timestamp) => {
  if (!timestamp) return "-";
  const d = new Date(timestamp * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const Field = ({ label, children, accent }) => (
  <span
    style={{
      whiteSpace: "nowrap",
      display: "inline-flex",
      alignItems: "baseline",
      gap: 4,
    }}
  >
    <Text type="secondary" style={{ fontSize: 12 }}>
      {label}
    </Text>
    {accent ? (
      <Text className="tech-num" style={{ fontSize: 14 }}>
        {children}
      </Text>
    ) : (
      <Text className="tech-mono" style={{ fontSize: 13 }}>
        {children}
      </Text>
    )}
  </span>
);

const parseQptimeTs = (raw) => {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  if (Number.isFinite(num) && num > 0) {
    return num > 1e12 ? num : num * 1000;
  }
  const parsed = Date.parse(String(raw).replace(/-/g, "/"));
  return Number.isFinite(parsed) ? parsed : null;
};

// 把文本中的数字加粗 + 高亮（蓝色），其余部分保持原样
const RemarkWithHighlight = ({ text }) => {
  if (!text) return null;
  const parts = text.split(/(\d+)/g);
  return (
    <span>
      {parts.map((part, i) =>
        /^\d+$/.test(part) ? (
          <b
            key={i}
            style={{
              color: "var(--tech-blue)",
              fontFamily: "var(--tech-mono)",
              fontWeight: 600,
            }}
          >
            {part}
          </b>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </span>
  );
};

const Step1ScreenList = ({
  onConfirm,
  disabled,
  initialContentId = "",
  messageKey = "step1-confirm",
  compact = false,
}) => {
  const { cookies, hasCookies } = useCookies();
  const [contentId, setContentId] = useState(() => String(initialContentId ?? "").trim());
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [error, setError] = useState("");

  // 活动级元信息（来自 activityInfo 接口）
  const [activityTitle, setActivityTitle] = useState("");
  const [activityRoomname, setActivityRoomname] = useState("");
  const [activityRemark, setActivityRemark] = useState("");
  const [maxPersonCount, setMaxPersonCount] = useState(null);
  const [maxSessionCount, setMaxSessionCount] = useState(null);

  // 倒计时
  const [qptime, setQptime] = useState(null);
  const [qptimeLoading, setQptimeLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // 缓存最近一次 activityInfo 的原始响应（点击卡片时透传给 App，避免重复请求）
  const activityInfoRef = useRef(null);

  const disabledAll = disabled || !hasCookies;
  const waitingForQptime = qptime !== null && qptime > Date.now();

  // 倒计时每秒刷新
  useEffect(() => {
    if (!qptime || qptime <= Date.now()) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [qptime]);

  // 组件挂载状态 + handleFetch in-flight 守门
  const isMountedRef = useRef(true);
  const inFlightRef = useRef(false);
  // 用 instanceId 区分每次挂载周期的 in-flight 锁,避免第一次 mount cleanup 删错
  // 第二次 mount 加进去的 cid。
  const instanceIdRef = useRef(0);
  const inflightTokenRef = useRef(null);
  useEffect(() => {
    isMountedRef.current = true;
    instanceIdRef.current += 1;
    const myInstance = instanceIdRef.current;
    return () => {
      isMountedRef.current = false;
      // 只清理属于本次 instance 的 in-flight 锁,避免误删其他实例的。
      if (inflightTokenRef.current && inflightTokenRef.current.instance === myInstance) {
        inflightCids.delete(inflightTokenRef.current.cid);
      }
    };
  }, []);

  // 来自活动列表的预填 ID：自动同步输入框 + 拉取场次
  // 用 per-instance ref 做守门:同一次挂载周期内只自动拉一次,
  // 但 StrictMode 双 mount 会得到全新 ref,允许第二次 mount 重发 fetch,
  // 这样第二次 mount 的 fetch 才会把状态写到自己身上(第一次 mount 的 state
  // 在 cleanup 时已经被丢弃)。
  // 同时 deps 收紧到 [initialContentId, disabledAll](都是 primitive),
  // 1Hz now tick 重渲染不会触发本 effect,避免 1Hz 循环。
  // 用户主动点"获取场次"按钮走 handleFetch,与 autoFetch 互不影响。
  const autoFetchedRef = useRef(false);
  useEffect(() => {
    if (!initialContentId) return;
    if (autoFetchedRef.current) return;
    const initialStr = String(initialContentId ?? "").trim();
    // cookies 没就绪就跳过,但**不标记** autoFetched,
    // 等 cookies 到位后 disabledAll 翻转会再次触发本 effect,届时才标记
    if (disabledAll) {
      console.log("[Step1] autoFetch skipped (no cookies yet)", { initialContentId });
      return;
    }
    autoFetchedRef.current = true;
    console.log("[Step1] autoFetch trigger", { initialContentId });
    setContentId(initialStr);
    handleFetch(initialStr);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialContentId, disabledAll]);

  const handleFetch = async (overrideCid) => {
    // initialContentId 来自后端可能是 number(134922),必须先 stringify 再 trim
    const cid = String(overrideCid ?? contentId ?? "").trim();
    if (!cid) {
      message.warning("请先填写活动编号");
      return;
    }
    if (cid === "[object Object]") {
      message.error(
        `DEBUG: contentId=${JSON.stringify(contentId)}, type=${typeof contentId}, ctor=${contentId?.constructor?.name}, initialContentId prop=${JSON.stringify(initialContentId)}`,
        8,
      );
    }
    if (inFlightRef.current) {
      console.warn(
        "[Step1] handleFetch dropped (in-flight, per-instance)",
        { cid },
      );
      return;
    }
    if (inflightCids.has(cid)) {
      console.warn(
        "[Step1] handleFetch dropped (global in-flight)",
        { cid },
      );
      return;
    }
    inflightCids.add(cid);
    inFlightRef.current = true;
    inflightTokenRef.current = { cid, instance: instanceIdRef.current };
    console.log("[Step1] handleFetch start", cid);
    setLoading(true);
    setQptimeLoading(true);
    setError("");
    setList([]);
    setSelectedId(null);
    setActivityTitle("");
    setActivityRoomname("");
    setActivityRemark("");
    setMaxPersonCount(null);
    setMaxSessionCount(null);
    try {
      const { data } = await getScreenList(cid);
      if (!isMountedRef.current) return;
      if (!data?.success) {
        throw new Error(data?.message || "接口返回失败");
      }
      const rows = Array.isArray(data.result) ? data.result : [];
      setList(rows);
      if (!rows.length) {
        message.info("未查询到场次数据");
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(err.message || "请求失败");
      message.error(err.message || "请求失败");
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
    // 不阻塞场次列表显示，并行拉取活动元信息（title / roomname / remark / qptime）
    try {
      const { data } = await getActivityInfo(cid);
      if (!isMountedRef.current) return;
      // 缓存原始响应，点击卡片时直接透传给 App.js，避免重复请求
      activityInfoRef.current = data;
      const result = data?.result ?? {};
      // title 多路径探测
      const titleVal =
        result.title ??
        result.activityTitle ??
        result.actTitle ??
        result.name ??
        result.activityName ??
        "";
      // roomname 多路径探测
      const roomVal =
        result.roomname ??
        result.roomName ??
        result.room ??
        result.hall ??
        result.venue ??
        result.address ??
        "";
      // remark 多路径探测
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
      setActivityTitle(titleVal);
      setActivityRoomname(roomVal);
      setActivityRemark(remarkText);
      // 解析"最多几个人" / "最多几个场次"
      const personCount = remarkText
        ? matchCount(remarkText, ["票", "个人", "人"])
        : null;
      const sessionCount = remarkText
        ? matchCount(remarkText, ["场次", "场"])
        : null;
      setMaxPersonCount(personCount);
      setMaxSessionCount(sessionCount);
      // qptime 多路径探测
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
      const ts = parseQptimeTs(raw);
      setQptime(ts);
    } catch (err) {
      console.warn("[Step1] activityInfo fetch failed:", err?.message);
      setQptime(null);
    } finally {
      if (isMountedRef.current) setQptimeLoading(false);
      inFlightRef.current = false;
      // 只清理属于本次 instance 的 in-flight 锁(避免 cleanup 已经清理过的情况下重复清理其他实例的)
      if (inflightTokenRef.current && inflightTokenRef.current.instance === instanceIdRef.current) {
        inflightCids.delete(inflightTokenRef.current.cid);
      }
    }
  };

  const handleCardClick = (item) => {
    if (disabledAll) {
      message.warning("请先配置 cookies");
      return;
    }
    console.log("[Step1] card clicked", item.id, item.name);
    setSelectedId(item.id);
    message.loading({
      content: `已选择「${item.name}」,正在准备…`,
      key: messageKey,
      duration: 0,
    });
    try {
      onConfirm?.({
        contentId: String(contentId ?? "").trim(),
        screenId: item.id,
        screenName: item.name,
        // 把 Step1 已经拉到的 activityInfo 透传给 App.js，避免重复请求
        activityInfo: activityInfoRef.current,
      });
    } catch (err) {
      console.error("[Step1] onConfirm threw", err);
      message.destroy("step1-confirm");
      message.error("触发下一步失败：" + (err?.message || "未知错误"));
    }
  };

  return (
    <Card>
      <Space.Compact style={{ width: "100%", marginBottom: 16 }}>
        <Input
          addonBefore="活动编号"
          placeholder="请输入活动 ID，例如 136437"
          value={contentId}
          onChange={(e) => setContentId(e.target.value)}
          onPressEnter={handleFetch}
          allowClear
        />
        <Button
          type="primary"
          onClick={handleFetch}
          loading={loading}
          disabled={disabledAll}
        >
          获取场次
        </Button>
      </Space.Compact>

      {error && (
        <div style={{ marginBottom: 16 }}>
          <Text type="danger" className="tech-mono tech-error-text">
            ERR · {error}
          </Text>
        </div>
      )}

      {/* 倒计时面板：拉到 qptime 就显示，用户据此判断是否抢票 */}
      {!loading && qptime && !qptimeLoading && (
        <div style={{ marginBottom: 0 }}>
          <CountdownPanel
            qptime={qptime}
            now={now}
            compact
            flatBottom={
              !!activityRemark ||
              Number.isFinite(maxPersonCount) ||
              Number.isFinite(maxSessionCount)
            }
          />
        </div>
      )}
      {qptimeLoading && !qptime && (
        <Text
          type="secondary"
          style={{ display: "block", marginBottom: 16, fontSize: 12 }}
        >
          正在获取抢票时间…
        </Text>
      )}
      {!loading && !qptimeLoading && !qptime && list.length > 0 && (
        <Text
          type="secondary"
          style={{ display: "block", marginBottom: 16, fontSize: 12 }}
        >
          该活动未配置抢票时间，点击下方卡片立即抢票
        </Text>
      )}

      {/* 限报规则：紧贴倒计时下方，复用同背景色，顶部无圆角 + 无边框 */}
      {(activityRemark ||
        Number.isFinite(maxPersonCount) ||
        Number.isFinite(maxSessionCount)) && (
        <div
          className="tech-countdown"
          style={{
            marginBottom: 16,
            padding: "10px 16px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
            fontSize: 13,
            color: "var(--tech-text)",
            borderTop: "none",
            borderTopLeftRadius: 0,
            borderTopRightRadius: 0,
          }}
        >
          {activityRemark && (
            <RemarkWithHighlight text={activityRemark} />
          )}
          {Number.isFinite(maxPersonCount) && maxPersonCount > 0 && (
            <Tag color="orange" style={{ margin: 0 }}>
              每人最多 {maxPersonCount}{" "}
              {(activityRemark || "").includes("票") ? "票" : "人"}
            </Tag>
          )}
          {Number.isFinite(maxSessionCount) && maxSessionCount > 0 && (
            <Tag color="default" style={{ margin: 0 }}>
              每用户最多 {maxSessionCount} 个场次
            </Tag>
          )}
        </div>
      )}

      <Spin spinning={loading}>
        {!loading && list.length === 0 ? (
          <Empty
            description={
              hasCookies ? "尚未拉取或暂无数据" : "请先填写并保存 cookies"
            }
          />
        ) : (
          <List
            className="tech-screen-list"
            dataSource={list}
            renderItem={(item) => {
              const selected = item.id === selectedId;
              const remain = item.votes;
              const full = remain <= 0;
              const readyToGrab = qptime !== null && qptime <= Date.now();
              // 优先用 item 自带的 title/roomname，否则用 activity 级（来自 activityInfo 接口）
              const titleVal = item.title ?? activityTitle;
              const roomVal = item.roomname ?? activityRoomname;
              const cardClass = `tech-clickable${selected ? " tech-selected" : ""}${waitingForQptime && !readyToGrab ? " tech-waiting" : ""}`;
              return (
                <List.Item>
                  <Card
                    hoverable
                    onClick={() => handleCardClick(item)}
                    className={cardClass}
                    bodyStyle={{ padding: "14px 18px" }}
                  >
                    <Space
                      direction="vertical"
                      size={10}
                      style={{ width: "100%" }}
                    >
                      {/* 标题区：title 大字 + name 副标题 + 状态 Tag */}
                      <Space
                        style={{
                          width: "100%",
                          justifyContent: "space-between",
                        }}
                        align="start"
                      >
                        <Space
                          direction="vertical"
                          size={2}
                          style={{ flex: 1, minWidth: 0 }}
                        >
                          {titleVal && (
                            <Text
                              strong
                              style={{
                                fontSize: 15,
                                lineHeight: 1.3,
                                wordBreak: "break-all",
                              }}
                            >
                              {titleVal}
                            </Text>
                          )}
                          <Text
                            style={{
                              fontSize: titleVal ? 13 : 14,
                              color: titleVal
                                ? "var(--tech-text-dim)"
                                : "var(--tech-text)",
                              fontWeight: titleVal ? 400 : 500,
                              lineHeight: 1.3,
                              wordBreak: "break-all",
                            }}
                          >
                            {item.name}
                          </Text>
                        </Space>
                        {readyToGrab ? (
                          <Tag
                            color="cyan"
                            style={{ margin: 0, flexShrink: 0 }}
                          >
                            可抢
                          </Tag>
                        ) : waitingForQptime ? (
                          <Tag
                            color="orange"
                            style={{ margin: 0, flexShrink: 0 }}
                          >
                            倒计时中
                          </Tag>
                        ) : full ? (
                          <Tag color="red" style={{ margin: 0, flexShrink: 0 }}>
                            已满
                          </Tag>
                        ) : (
                          <Tag
                            color="green"
                            style={{ margin: 0, flexShrink: 0 }}
                          >
                            可报名
                          </Tag>
                        )}
                      </Space>

                      {/* roomname：单独一行简洁显示 */}
                      {roomVal && (
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          场地：{roomVal}
                        </Text>
                      )}

                      <Space wrap size={18}>
                        <Field label="日期：">{item.date || "-"}</Field>
                        <Field label="开始：">{item.startTime || "-"}</Field>
                        <Field label="已报/总数：" accent>
                          {item.totalvotes - item.votes} / {item.totalvotes}
                        </Field>
                        <Field label="剩余：">
                          <Tag
                            color={remain > 0 ? "green" : "red"}
                            style={{ margin: 0 }}
                          >
                            {remain}
                          </Tag>
                        </Field>
                        {!compact && (
                          <>
                            <Field label="单次最多：">{item.maxnum ?? "-"}</Field>
                            <Field label="性别：">
                              {sexMap[item.sex] ?? item.sex ?? "-"}
                            </Field>
                          </>
                        )}
                      </Space>
                      {!compact && (
                        <Space
                          wrap
                          size={18}
                          style={{
                            paddingTop: 4,
                            borderTop: "1px dashed var(--tech-line)",
                          }}
                        >
                          <Field label="ADD：">{formatDate(item.addtime)}</Field>
                          <Field label="ID：">{item.id}</Field>
                        </Space>
                      )}
                    </Space>
                  </Card>
                </List.Item>
              );
            }}
          />
        )}
      </Spin>
    </Card>
  );
};

export default Step1ScreenList;
