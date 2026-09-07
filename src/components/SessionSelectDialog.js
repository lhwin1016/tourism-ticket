import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Empty,
  List,
  Modal,
  Popconfirm,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from "antd";
import { BellOutlined, CheckOutlined, ThunderboltOutlined } from "@ant-design/icons";
import { getActivityInfo, getScreenList } from "../api/ticket";
import { matchCount } from "../utils/remarkParser";
import CountdownPanel from "./CountdownPanel";
import Step2PersonalList from "./Step2PersonalList";

const { Text } = Typography;

const parseQptimeTs = (raw) => {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  if (Number.isFinite(num) && num > 0) {
    return num > 1e12 ? num : num * 1000;
  }
  const parsed = Date.parse(String(raw).replace(/-/g, "/"));
  return Number.isFinite(parsed) ? parsed : null;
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

const SessionSelectDialog = ({
  open,
  contentId,
  mode = "self",
  prePickPersons = false,
  initialTitle = "",
  waitlists = [],
  onAddWaitlist,
  onAddActivityWaitlist,
  onRemoveWaitlist,
  onJumpToWaitlistTab,
  onClose,
  onConfirm,
}) => {
  const [activityData, setActivityData] = useState(null);
  const [screens, setScreens] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(null);

  const [qptime, setQptime] = useState(null);
  const [qptimeLoading, setQptimeLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // 向导步骤：'session' 选场次 / 'users' 选人员（仅他用模式）
  const [step, setStep] = useState("session");

  const isMountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const currentCidRef = useRef(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // 倒计时每秒刷新
  useEffect(() => {
    if (!qptime || qptime <= Date.now()) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [qptime]);

  // 打开/关闭 + contentId 变化时重置并加载
  useEffect(() => {
    if (!open) {
      setActivityData(null);
      setScreens([]);
      setError("");
      setSelectedId(null);
      setQptime(null);
      setQptimeLoading(false);
      setStep("session");
      currentCidRef.current = null;
      return;
    }
    if (!contentId) return;
    handleFetch(contentId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, contentId]);

  const handleFetch = async (cid) => {
    if (!cid) return;
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    currentCidRef.current = cid;
    setLoading(true);
    setQptimeLoading(true);
    setError("");
    setScreens([]);
    setSelectedId(null);
    setActivityData(null);
    try {
      const { data: screenData } = await getScreenList(cid);
      if (!isMountedRef.current || currentCidRef.current !== cid) return;
      if (!screenData?.success) {
        throw new Error(screenData?.message || "接口返回失败");
      }
      const rows = Array.isArray(screenData.result) ? screenData.result : [];
      setScreens(rows);
      if (!rows.length) {
        message.info("未查询到场次数据");
      }
    } catch (err) {
      if (!isMountedRef.current || currentCidRef.current !== cid) return;
      setError(err.message || "请求失败");
      message.error(err.message || "请求失败");
    } finally {
      if (isMountedRef.current && currentCidRef.current === cid) {
        setLoading(false);
      }
    }

    try {
      const { data: infoData } = await getActivityInfo(cid);
      if (!isMountedRef.current || currentCidRef.current !== cid) return;
      setActivityData(infoData);
      const result = infoData?.result ?? {};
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
      if (!isMountedRef.current || currentCidRef.current !== cid) return;
      console.warn("[SessionDialog] activityInfo fetch failed:", err?.message);
      setQptime(null);
    } finally {
      if (isMountedRef.current && currentCidRef.current === cid) {
        setQptimeLoading(false);
      }
      inFlightRef.current = false;
    }
  };

  const result = activityData?.result ?? {};
  const titleVal =
    initialTitle ||
    result.title ||
    result.activityTitle ||
    result.actTitle ||
    result.name ||
    result.activityName ||
    "";
  const buttonStatus = String(
    result.buttonStatus ??
      result.button_status ??
      result.buttonstatus ??
      "",
  ).toLowerCase();
  // buttonStatus=full 视为活动级"报名已满",不允许抢票,只能加入候补
  const activityFull = buttonStatus === "full";
  // 当前活动是否已在 activity 级候补里
  const activityInWaitlist = activityFull
    ? (waitlists || []).some(
        (w) => String(w.contentId) === String(contentId) && w.kind === "activity",
      )
    : false;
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
  const personCount = remarkText
    ? matchCount(remarkText, ["票", "个人", "人"])
    : null;
  const readyToGrab = qptime !== null && qptime <= Date.now();
  const waitingForQptime = qptime !== null && qptime > Date.now();

  const handlePick = (item) => {
    setSelectedId(item.id);
  };

  const handleSessionConfirm = () => {
    if (!selectedId) {
      message.warning("请先选择场次");
      return;
    }
    const screen = screens.find((s) => s.id === selectedId);
    if (!screen) return;
    // 自用模式:直接加入队列,人员在 QueueCard 的 Step2 内联手动选
    if (mode === "self") {
      onConfirm?.({
        contentId,
        screenId: screen.id,
        screenName: screen.name,
        screenDate: screen.date || "",
        screenStartTime: screen.startTime || "",
        title: titleVal,
        activityInfo: activityData,
        selectedIds: [],
        personalList: [],
      });
      return;
    }
    // 他用 + prePickPersons=true:进入"选择人员"步骤,让用户当场选
    // 他用 + prePickPersons=false:跳过选人步骤,后续在 QueueCard 的 Modal 里选
    if (prePickPersons) {
      setStep("users");
    } else {
      onConfirm?.({
        contentId,
        screenId: screen.id,
        screenName: screen.name,
        screenDate: screen.date || "",
        screenStartTime: screen.startTime || "",
        title: titleVal,
        activityInfo: activityData,
        selectedIds: [],
        personalList: [],
      });
    }
  };

  const handleUsersConfirm = (ids, list) => {
    if (!selectedId) return;
    const screen = screens.find((s) => s.id === selectedId);
    if (!screen) return;
    onConfirm?.({
      contentId,
      screenId: screen.id,
      screenName: screen.name,
      screenDate: screen.date || "",
      screenStartTime: screen.startTime || "",
      title: titleVal,
      activityInfo: activityData,
      selectedIds: ids,
      personalList: list,
    });
  };

  const selectedScreen =
    step === "users" ? screens.find((s) => s.id === selectedId) : null;

  const dialogTitle = (
    <Space size={8}>
      <ThunderboltOutlined
        style={{ color: "var(--tech-blue)", fontSize: 20 }}
      />
      <span style={{ fontSize: 20, fontWeight: 600 }}>
        {titleVal || (step === "users" ? "选择人员" : "选择场次")}
      </span>
      {contentId && (
        <Text
          type="secondary"
          className="tech-mono tech-id-copyable"
          style={{ fontSize: 13, cursor: "pointer" }}
          onClick={() => {
            const text = String(contentId);
            const done = () => message.success(`已复制 ID:${text}`);
            if (
              typeof navigator !== "undefined" &&
              navigator.clipboard?.writeText
            ) {
              navigator.clipboard.writeText(text).then(done).catch(() => {
                // 兜底:execCommand 兼容老浏览器 / 非安全上下文
                const ta = document.createElement("textarea");
                ta.value = text;
                ta.style.position = "fixed";
                ta.style.opacity = "0";
                document.body.appendChild(ta);
                ta.select();
                try {
                  document.execCommand("copy");
                  done();
                } catch {
                  message.error("复制失败,请手动选中");
                } finally {
                  document.body.removeChild(ta);
                }
              });
            }
          }}
          title="点击复制 ID"
        >
          ID {contentId}
        </Text>
      )}
      {step === "users" && selectedScreen && (
        <Text type="secondary" style={{ fontSize: 13 }}>
          · {selectedScreen.name}
        </Text>
      )}
    </Space>
  );

  const sessionFooter = [
    <Button key="cancel" onClick={onClose}>
      取消
    </Button>,
    <Button
      key="next"
      type="primary"
      icon={<ThunderboltOutlined />}
      disabled={!selectedId || activityFull}
      onClick={handleSessionConfirm}
    >
      {activityFull
        ? "活动已满,无法抢票"
        : mode === "other" && prePickPersons
          ? "下一步：选择人员"
          : "加入抢票队列"}
    </Button>,
  ];

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={dialogTitle}
      width={760}
      style={{ top: 24 }}
      footer={step === "users" ? null : sessionFooter}
      destroyOnClose
      styles={{
        content: {
          // 弹窗固定高度 ≈ 窗口高度(上下各留 24px 边距),
          // 配合 display:flex 让 body 自动填充剩余空间并按需滚动
          height: "calc(100vh - 48px)",
          display: "flex",
          flexDirection: "column",
        },
        body: {
          flex: 1,
          minHeight: 0,
          padding: 0,
          display: "flex",
          flexDirection: "column",
        },
      }}
    >
      {step === "users" && selectedScreen ? (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflow: "auto",
          }}
        >
          <Step2PersonalList
            contentId={contentId}
            screenId={selectedScreen.id}
            autoSelectAll={false}
            autoProceed={false}
            maxPersonCount={Number.isFinite(personCount) ? personCount : null}
            onConfirm={handleUsersConfirm}
          />
        </div>
      ) : (
        <>
          {error && (
            <div style={{ flexShrink: 0 }}>
              <Alert
                type="error"
                showIcon
                message="加载失败"
                description={error}
              />
            </div>
          )}

          {/* buttonStatus=full:活动级已满,不允许抢票;提示并提供 activity 级候补入口(仅管理员) */}
          {activityFull && (onAddActivityWaitlist || onRemoveWaitlist) && (
            <div style={{ flexShrink: 0 }}>
              <Alert
                type="warning"
                showIcon
                message="活动报名已满,无法直接抢票"
                description={
                  <Space
                    direction="vertical"
                    size={6}
                    style={{ width: "100%" }}
                  >
                    <Text style={{ fontSize: 12 }}>
                      可加入候补中,任意场次有余票时会自动入队并通知
                    </Text>
                    <Space wrap>
                      {activityInWaitlist ? (
                        <>
                          <Tag
                            color="cyan"
                            icon={<BellOutlined />}
                            style={{
                              margin: 0,
                              cursor: onJumpToWaitlistTab ? "pointer" : "default",
                            }}
                            onClick={() => {
                              if (onJumpToWaitlistTab) {
                                onJumpToWaitlistTab();
                                onClose?.();
                              }
                            }}
                          >
                            已加入候补中
                          </Tag>
                          <Popconfirm
                            title="确定取消该候补?"
                            okText="取消候补"
                            cancelText="再想想"
                            okButtonProps={{ danger: true }}
                            placement="bottomRight"
                            onConfirm={() => {
                              const wl = (waitlists || []).find(
                                (w) =>
                                  String(w.contentId) === String(contentId) &&
                                  w.kind === "activity",
                              );
                              if (wl && onRemoveWaitlist) {
                                onRemoveWaitlist(wl.id);
                                message.success("已取消候补");
                              }
                            }}
                          >
                            <Button size="small" type="link" danger>
                              取消
                            </Button>
                          </Popconfirm>
                        </>
                      ) : (
                        <Button
                          size="small"
                          icon={<BellOutlined />}
                          onClick={() => {
                            if (onAddActivityWaitlist) {
                              onAddActivityWaitlist({
                                contentId,
                                title: titleVal,
                              });
                            }
                          }}
                        >
                          加入候补
                        </Button>
                      )}
                    </Space>
                  </Space>
                }
              />
            </div>
          )}

      {/* 倒计时(顶部固定,不随场次滚动) */}
      <div style={{ flexShrink: 0 }}>
        {!loading && qptime && !qptimeLoading && (
          <CountdownPanel
            qptime={qptime}
            now={now}
            remark={remarkText}
            compact
          />
        )}
        {qptimeLoading && !qptime && (
          <Text
            type="secondary"
            style={{ display: "block", fontSize: 12 }}
          >
            正在获取抢票时间…
          </Text>
        )}
        {!loading && !qptimeLoading && !qptime && screens.length > 0 && (
          <Text
            type="secondary"
            style={{ display: "block", fontSize: 12 }}
          >
            该活动未配置抢票时间，选择场次后即可加入抢票队列
          </Text>
        )}
      </div>

      {/* 场次列表(超出在内部滚动) */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflow: "auto",
        }}
      >
        <Spin spinning={loading}>
          {!loading && screens.length === 0 && !error && (
            <Empty description="暂无可用场次" />
          )}
          {!loading && screens.length > 0 && (
            <List
              className="tech-screen-list"
              dataSource={screens}
              renderItem={(item) => {
              const selected = item.id === selectedId;
              const remain = item.votes;
              const full = remain <= 0;
              const roomVal = item.roomname || result.roomname || result.roomName || result.room || result.hall || result.venue || "";
              const cardClass = `tech-clickable${selected ? " tech-selected" : ""}${waitingForQptime && !readyToGrab ? " tech-waiting" : ""}`;
              // 当前场次是否已在候补
              const inWaitlist = (waitlists || []).some(
                (w) =>
                  String(w.contentId) === String(contentId) &&
                  String(w.screenId) === String(item.id),
              );
              return (
                <List.Item>
                  <div
                    onClick={() => handlePick(item)}
                    className={cardClass}
                    style={{
                      position: "relative",
                      padding: "14px 18px",
                      border: selected
                        ? "2px solid var(--tech-blue)"
                        : "1px solid var(--tech-line)",
                      borderRadius: 6,
                      background: selected
                        ? "rgba(22, 119, 255, 0.6)"
                        : "var(--tech-bg-1)",
                      boxShadow: selected
                        ? "0 4px 14px rgba(22, 119, 255, 0.22)"
                        : "none",
                      transition:
                        "border 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease",
                    }}
                  >
                    {selected && (
                      <div
                        style={{
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: 30,
                          height: 30,
                          background: "var(--tech-blue)",
                          clipPath: "polygon(0 0, 100% 0, 0 100%)",
                          display: "flex",
                          alignItems: "flex-start",
                          justifyContent: "flex-start",
                          padding: "3px 0 0 4px",
                          color: "#ffffff",
                          fontSize: 11,
                        }}
                      >
                        <CheckOutlined />
                      </div>
                    )}
                    <Space
                      direction="vertical"
                      size={10}
                      style={{ width: "100%" }}
                    >
                      {/* 第一行：场次名 + 时间 ........ 可抢状态 */}
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 12,
                          width: "100%",
                        }}
                      >
                        <Space
                          size={12}
                          wrap
                          style={{ flex: 1, minWidth: 0 }}
                        >
                          <Text
                            strong
                            style={{
                              fontSize: 14,
                              color: "var(--tech-text)",
                              wordBreak: "break-all",
                            }}
                          >
                            {item.name}
                          </Text>
                          <Field label="日期：">{item.date || "-"}</Field>
                          <Field label="开始：">
                            {item.startTime || "-"}
                          </Field>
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
                          <Tag
                            color="red"
                            style={{ margin: 0, flexShrink: 0 }}
                          >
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
                      </div>

                      {/* 第二行：场地 ........ 票数信息 */}
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 12,
                          width: "100%",
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          {roomVal && (
                            <Text
                              type="secondary"
                              style={{
                                fontSize: 12,
                                wordBreak: "break-all",
                              }}
                            >
                              场地：{roomVal}
                            </Text>
                          )}
                        </div>
                        <Space
                          size={12}
                          wrap
                          style={{ flexShrink: 0 }}
                        >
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
                        </Space>
                      </div>

                      {/* 第三行:已满场次的候补入口(阻止冒泡,不影响选场次) */}
                      {full && (onAddWaitlist || onRemoveWaitlist) && (
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "flex-end",
                            alignItems: "center",
                            gap: 8,
                            width: "100%",
                          }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {inWaitlist ? (
                            <Space size={6}>
                              <Tag
                                color="cyan"
                                icon={<BellOutlined />}
                                style={{
                                  margin: 0,
                                  cursor: onJumpToWaitlistTab ? "pointer" : "default",
                                }}
                                onClick={() => {
                                  if (onJumpToWaitlistTab) {
                                    onJumpToWaitlistTab();
                                    onClose?.();
                                  }
                                }}
                              >
                                已加入候补中
                              </Tag>
                              <Popconfirm
                                title="确定取消该候补?"
                                okText="取消候补"
                                cancelText="再想想"
                                okButtonProps={{ danger: true }}
                                placement="bottomRight"
                                onConfirm={() => {
                                  const wl = (waitlists || []).find(
                                    (w) =>
                                      String(w.contentId) === String(contentId) &&
                                      String(w.screenId) === String(item.id),
                                  );
                                  if (wl && onRemoveWaitlist) {
                                    onRemoveWaitlist(wl.id);
                                    message.success(
                                      `已取消候补 · ${item.name}`,
                                    );
                                  }
                                }}
                              >
                                <Button size="small" type="link" danger>
                                  取消
                                </Button>
                              </Popconfirm>
                            </Space>
                          ) : (
                            <Button
                              size="small"
                              type="default"
                              icon={<BellOutlined />}
                              onClick={() => {
                                if (onAddWaitlist) {
                                  onAddWaitlist({
                                    contentId,
                                    title: titleVal,
                                    screenId: item.id,
                                    screenName: item.name,
                                    screenDate: item.date || "",
                                    screenStartTime: item.startTime || "",
                                  });
                                }
                              }}
                            >
                              加入候补
                            </Button>
                          )}
                        </div>
                      )}
                    </Space>
                  </div>
                </List.Item>
              );
            }}
          />
        )}
        </Spin>
      </div>
        </>
      )}
    </Modal>
  );
};

export default SessionSelectDialog;