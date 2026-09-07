import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Empty,
  Modal,
  Popconfirm,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import {
  CalendarOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  EnvironmentOutlined,
  LockOutlined,
  LockFilled,
  RedoOutlined,
  RollbackOutlined,
  UnlockOutlined,
} from "@ant-design/icons";
import { getMyOrders, postRefund } from "../api/ticket";
import { parseOrdersHtml } from "../utils/orderParser";

const { Text, Title } = Typography;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const REFUND_INTERVAL_MS = 2000; // 每张票之间间隔 2s
const LOCKED_STORAGE_KEY = "my_orders_locked_screenings";

const MyOrdersPage = () => {
  const [loading, setLoading] = useState(false);
  const [orders, setOrders] = useState([]);
  const [error, setError] = useState("");
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  // 二次确认弹窗内的"待退票列表"——独立于 selectedKeys,允许用户在弹窗里临时删行
  const [confirmTickets, setConfirmTickets] = useState([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [refunding, setRefunding] = useState(false);
  // 是否只看包含未验票的订单
  const [unusedOnly, setUnusedOnly] = useState(false);
  // 是否只看已锁定的场次
  const [lockedOnly, setLockedOnly] = useState(false);
  // 锁定的场次 ID 集合(screeningsid):
  //   防止误退重要的场次订单;锁定的订单在"选择可退场次"时自动排除,checkbox 禁用
  //   持久化到 localStorage,关闭重开 / 刷新仍生效(以 screeningsid 为 key,跨订单列表稳定)
  const [lockedScreenings, setLockedScreenings] = useState(() => {
    try {
      const raw = localStorage.getItem(LOCKED_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((x) => typeof x === "string" && x !== "")
        : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(
        LOCKED_STORAGE_KEY,
        JSON.stringify(lockedScreenings),
      );
    } catch {
      // quota / 隐私模式等场景下静默忽略
    }
  }, [lockedScreenings]);
  const lockedSet = useMemo(
    () => new Set(lockedScreenings),
    [lockedScreenings],
  );

  // 把每个 order 的 tickets 拍平,带 key 便于勾选
  // screeningsid 来自订单级（一个订单 = 一个场次）
  const ticketsByOrder = useMemo(() => {
    return orders.map((o, oi) => ({
      orderIndex: oi,
      screeningsid: o.screeningsid,
      tickets: o.tickets.map((t, ti) => ({
        key: `${oi}-${ti}`,
        orderIndex: oi,
        ticketIndex: ti,
        str: t.str,
        code: t.code,
        user: t.user,
        status: t.status,
        isUsed: t.isUsed,
      })),
    }));
  }, [orders]);

  const allRefundable = useMemo(
    () =>
      ticketsByOrder
        // 锁定场次的票不参与"可退"统计 / 顶部全选 / 退票按钮计数
        .filter((o) => !lockedSet.has(o.screeningsid))
        .flatMap((o) => o.tickets.filter((t) => !t.isUsed)),
    [ticketsByOrder, lockedSet],
  );

  // 切换某个场次的锁定状态。锁定时同步清掉已选中的票 —— 避免
  // 已勾选的票被突然排除出 allRefundable 但 selectedKeys 还在,造成
  // "已选 N 张" 看着像可以退,实际锁了退不掉 的困惑
  const toggleLock = useCallback(
    (screeningsid) => {
      if (!screeningsid) return;
      const isLocking = !lockedSet.has(screeningsid);
      setLockedScreenings((prev) =>
        isLocking
          ? [...prev, screeningsid]
          : prev.filter((x) => x !== screeningsid),
      );
      if (isLocking) {
        const orderIdx = orders.findIndex(
          (o) => o.screeningsid === screeningsid,
        );
        const group =
          orderIdx >= 0 ? ticketsByOrder[orderIdx] : null;
        if (group) {
          setSelectedKeys((prev) => {
            let changed = false;
            const next = new Set(prev);
            for (const t of group.tickets) {
              if (next.delete(t.key)) changed = true;
            }
            return changed ? next : prev;
          });
        }
      }
    },
    [lockedSet, orders, ticketsByOrder],
  );

  const selectedTickets = useMemo(
    () => allRefundable.filter((t) => selectedKeys.has(t.key)),
    [allRefundable, selectedKeys],
  );

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await getMyOrders();
      if (typeof data !== "string") {
        throw new Error("返回格式异常(非 HTML)");
      }
      console.log(
        "[MyOrders] raw html length:",
        data.length,
        "preview:",
        data.slice(0, 300),
      );
      const list = parseOrdersHtml(data);
      setOrders(list);
      setSelectedKeys(new Set());
    } catch (err) {
      const msg = err?.message || "请求失败";
      setError(msg);
      message.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const toggleTicket = useCallback((key, checked) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  // 单个订单内:全部可退票项是否已全选
  const isOrderAllSelected = (order) => {
    const refundable = order.tickets.filter((t) => !t.isUsed);
    if (refundable.length === 0) return false;
    return refundable.every((t) => selectedKeys.has(t.key));
  };

  const isOrderPartialSelected = (order) => {
    const refundable = order.tickets.filter((t) => !t.isUsed);
    const selected = refundable.filter((t) => selectedKeys.has(t.key));
    return selected.length > 0 && selected.length < refundable.length;
  };

  const toggleOrderAll = (order) => {
    const refundable = order.tickets.filter((t) => !t.isUsed);
    if (refundable.length === 0) return;
    const allOn = isOrderAllSelected(order);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      refundable.forEach((t) => {
        if (allOn) next.delete(t.key);
        else next.add(t.key);
      });
      return next;
    });
  };

  // 顶部全选:所有可退票项
  const allSelected =
    allRefundable.length > 0 &&
    selectedTickets.length === allRefundable.length;

  const toggleSelectAll = useCallback(() => {
    setSelectedKeys((prev) => {
      if (allSelected) return new Set();
      const next = new Set(prev);
      allRefundable.forEach((t) => next.add(t.key));
      return next;
    });
  }, [allSelected, allRefundable]);

  const openRefundConfirm = () => {
    if (selectedTickets.length === 0) {
      message.warning("请先勾选要退订的验票码");
      return;
    }
    // 拷贝一份 selectedTickets 进弹窗,用户可在弹窗内临时删行
    setConfirmTickets([...selectedTickets]);
    setConfirmOpen(true);
  };

  const removeFromConfirm = (key) => {
    setConfirmTickets((prev) => prev.filter((t) => t.key !== key));
  };

  const closeConfirm = () => {
    if (refunding) return;
    setConfirmOpen(false);
    setConfirmTickets([]); // 关闭时清空,避免下次打开残留
  };

  // 退票接口不支持批量：逐张 POST，每张间隔 2s
  // 每张提交的参数结构完全一致：{ str: ticket.str, screeningsid: order.screeningsid }
  // 数据源使用 confirmTickets（弹窗内临时列表，可能已被用户删行）
  const handleConfirmRefund = useCallback(async () => {
    if (confirmTickets.length === 0) return;
    setRefunding(true);
    try {
      const results = [];
      for (let i = 0; i < confirmTickets.length; i++) {
        const t = confirmTickets[i];
        const order = ticketsByOrder[t.orderIndex];
        const sid = order?.screeningsid || "";
        try {
          await postRefund({ str: `${t.str},`, screeningsid: sid });
          results.push({
            key: t.key,
            ok: true,
            code: t.code,
            user: t.user,
          });
        } catch (err) {
          results.push({
            key: t.key,
            ok: false,
            code: t.code,
            user: t.user,
            error: err?.message || "请求失败",
          });
        }
        // 不是最后一张就等 2s，避免风控
        if (i < confirmTickets.length - 1) {
          await sleep(REFUND_INTERVAL_MS);
        }
      }
      const okCount = results.filter((r) => r.ok).length;
      const failCount = results.length - okCount;
      if (failCount === 0) {
        message.success(`已退订 ${okCount} 张票`);
      } else if (okCount === 0) {
        message.error(`全部 ${failCount} 张退订失败`);
      } else {
        message.warning(
          `完成 ${okCount}/${results.length} 张,失败 ${failCount} 张`,
        );
      }
      console.log("[MyOrders] refund results:", results);
      setConfirmOpen(false);
      setConfirmTickets([]);
      await fetchOrders();
    } finally {
      setRefunding(false);
    }
  }, [confirmTickets, ticketsByOrder, fetchOrders]);

  const totalTickets = orders.reduce(
    (sum, o) => sum + o.tickets.length,
    0,
  );

  // 过滤:仅查看可退场次 + 仅查看锁定场次(可与"可退"叠加) + 锁定场次排后
  // 可退定义 = 有未验票 AND 未锁定;锁定定义 = screeningsid 在 lockedSet
  const visibleOrders = useMemo(() => {
    const all = orders.map((o, oi) => ({ o, oi }));
    const isRefundable = (o) =>
      o.tickets.some((t) => !t.isUsed) &&
      !lockedSet.has(o.screeningsid);
    const isLockedOrder = (o) => lockedSet.has(o.screeningsid);
    let filtered = all;
    if (unusedOnly) {
      filtered = filtered.filter(({ o }) => isRefundable(o));
    }
    if (lockedOnly) {
      filtered = filtered.filter(({ o }) => isLockedOrder(o));
    }
    // 稳定排序:锁定场次排前,其余按原顺序(可退/已用不再参与排序)
    return [...filtered].sort((a, b) => {
      const aLocked = isLockedOrder(a.o);
      const bLocked = isLockedOrder(b.o);
      if (aLocked === bLocked) return 0;
      return aLocked ? -1 : 1;
    });
  }, [orders, unusedOnly, lockedOnly, lockedSet]);

  const visibleTotalTickets = visibleOrders.reduce(
    (sum, { o }) => sum + o.tickets.length,
    0,
  );

  // 切换过滤时清掉已选,避免引用已隐藏的票
  const toggleUnusedOnly = (checked) => {
    setUnusedOnly(checked);
    if (checked) setSelectedKeys(new Set());
  };

  const toggleLockedOnly = (checked) => {
    setLockedOnly(checked);
    if (checked) setSelectedKeys(new Set());
  };

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      {/* 顶部:操作栏 */}
      <Card
        title={
          <Space>
            <RollbackOutlined style={{ color: "var(--tech-blue)" }} />
            <span>我的订单</span>
          </Space>
        }
        extra={
          <Space size={8}>
            <Button
              size="small"
              icon={<RedoOutlined />}
              onClick={fetchOrders}
              loading={loading}
            >
              刷新
            </Button>
            <Button
              size="small"
              type="primary"
              danger
              icon={<RollbackOutlined />}
              disabled={selectedTickets.length === 0}
              onClick={openRefundConfirm}
            >
              退票
              {selectedTickets.length > 0
                ? ` (${selectedTickets.length})`
                : ""}
            </Button>
          </Space>
        }
      >
        <Spin spinning={loading}>
          {error && (
            <Alert
              type="error"
              showIcon
              message="加载失败"
              description={error}
              style={{ marginBottom: 12 }}
            />
          )}

          {!error && !loading && visibleOrders.length === 0 && (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <Space direction="vertical" size={6} align="center">
                  <Text>
                    {lockedOnly && orders.length > 0
                      ? "当前没有锁定的场次"
                      : unusedOnly && orders.length > 0
                        ? "当前过滤下没有可退场次"
                        : "暂无订单"}
                  </Text>
                  {(unusedOnly || lockedOnly) && orders.length > 0 && (
                    <Space size={4}>
                      {unusedOnly && (
                        <Button
                          size="small"
                          type="link"
                          onClick={() => toggleUnusedOnly(false)}
                        >
                          关闭「仅查看可退场次」
                        </Button>
                      )}
                      {lockedOnly && (
                        <Button
                          size="small"
                          type="link"
                          onClick={() => toggleLockedOnly(false)}
                        >
                          关闭「仅查看锁定场次」
                        </Button>
                      )}
                    </Space>
                  )}
                  {!unusedOnly && !lockedOnly && orders.length === 0 && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      完成抢票后会在这里显示
                    </Text>
                  )}
                </Space>
              }
              style={{ padding: "32px 0" }}
            />
          )}

          {/* 统计行 + 筛选开关:即使过滤后没有订单,"仅查看可退场次"勾选框也要常驻,方便用户取消 */}
          {!error && !loading && orders.length > 0 && (
            <Space size={12} wrap align="baseline">
              {visibleOrders.length > 0 && (
                <Text type="secondary" style={{ fontSize: 13 }}>
                  共{" "}
                  <Text
                    strong
                    className="tech-num"
                    style={{
                      fontSize: 13,
                      color: "var(--tech-blue)",
                    }}
                  >
                    {visibleOrders.length}
                    {unusedOnly &&
                      visibleOrders.length !== orders.length && (
                        <span
                          style={{
                            color: "var(--tech-text-faint)",
                            fontWeight: 400,
                          }}
                        >
                          {" "}/ {orders.length}
                        </span>
                      )}
                  </Text>{" "}
                  个订单 ·{" "}
                  <Text
                    strong
                    className="tech-num"
                    style={{
                      fontSize: 13,
                      color: "var(--tech-blue)",
                    }}
                  >
                    {visibleTotalTickets}
                    {unusedOnly &&
                      visibleTotalTickets !== totalTickets && (
                        <span
                          style={{
                            color: "var(--tech-text-faint)",
                            fontWeight: 400,
                          }}
                        >
                          {" "}/ {totalTickets}
                        </span>
                      )}
                  </Text>{" "}
                  张票
                  {allRefundable.length < totalTickets && (
                    <Text
                      type="secondary"
                      style={{ fontSize: 12, marginLeft: 4 }}
                    >
                      （可退 {allRefundable.length}
                      {lockedScreenings.length > 0 && (
                        <span
                          style={{
                            color: "var(--tech-blue)",
                            marginLeft: 4,
                          }}
                        >
                          · 已锁 {lockedScreenings.length} 场
                        </span>
                      )}
                      ）
                    </Text>
                  )}
                </Text>
              )}
              <Checkbox
                checked={unusedOnly}
                onChange={(e) => toggleUnusedOnly(e.target.checked)}
              >
                仅查看可退场次
              </Checkbox>
              <Checkbox
                checked={lockedOnly}
                onChange={(e) => toggleLockedOnly(e.target.checked)}
              >
                仅查看锁定场次
                {lockedScreenings.length > 0 && (
                  <Tag
                    color="blue"
                    style={{
                      marginLeft: 4,
                      fontSize: 11,
                      lineHeight: "16px",
                      padding: "0 6px",
                      borderRadius: 2,
                    }}
                  >
                    {lockedScreenings.length}
                  </Tag>
                )}
              </Checkbox>
              {visibleOrders.length > 0 && allRefundable.length > 0 && (
                <Checkbox
                  checked={allSelected}
                  indeterminate={
                    !allSelected && selectedTickets.length > 0
                  }
                  onChange={toggleSelectAll}
                >
                  全选可退票
                </Checkbox>
              )}
              {selectedTickets.length > 0 && (
                <Tag color="orange" style={{ margin: 0 }}>
                  已选 {selectedTickets.length} 张
                </Tag>
              )}
            </Space>
          )}
        </Spin>
      </Card>

      {/* 每个订单一张卡片:一行 2 个 */}
      {!loading && !error && visibleOrders.length > 0 && (
        <div
          className="tech-order-grid"
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 16,
            width: "100%",
          }}
        >
          {visibleOrders.map(({ o: order, oi }) => {
            const ticketGroup = ticketsByOrder[oi];
            const refundableCount = ticketGroup.tickets.filter(
              (t) => !t.isUsed,
            ).length;
            // 锁定的场次不参与"可退"统计,但票数正常显示(用户仍能看到全貌)
            const isLocked = lockedSet.has(order.screeningsid);
            const effectiveRefundableCount = isLocked
              ? 0
              : refundableCount;
            const hasRefundable = effectiveRefundableCount > 0;
            const iconColor = hasRefundable
              ? "var(--tech-blue)"
              : "var(--tech-text-faint)";
            return (
              <Card
                key={oi}
                size="small"
                className={
                  isLocked
                    ? "my-order-card-locked"
                    : hasRefundable
                      ? undefined
                      : "my-order-card-used"
                }
                style={{
                  borderLeft: isLocked
                    ? "3px solid var(--tech-blue)"
                    : "3px solid var(--tech-blue)",
                  borderTop: "1px solid var(--tech-line)",
                  borderRight: "1px solid var(--tech-line)",
                  borderBottom: "1px solid var(--tech-line)",
                  boxShadow:
                    "0 2px 8px rgba(9, 88, 217, 0.06), 0 1px 2px rgba(0,0,0,0.04)",
                }}
                title={
                  <Space size={8} wrap align="center">
                    {order.activity.image ? (
                      <img
                        src={order.activity.image}
                        alt=""
                        className="my-order-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    ) : (
                      <div className="my-order-cover my-order-cover-empty">
                        封面
                      </div>
                    )}
                    <Space
                      direction="vertical"
                      size={4}
                      style={{ minWidth: 0 }}
                    >
                      <Title
                        level={5}
                        style={{
                          margin: 0,
                          fontSize: 16,
                          fontWeight: 700,
                          color: "var(--tech-text)",
                          lineHeight: 1.3,
                        }}
                        ellipsis={{ tooltip: order.activity.title }}
                      >
                        {order.activity.title || "(未取到活动标题)"}
                      </Title>
                      <Space size={4} wrap>
                        {isLocked && (
                          <Tag
                            color="blue"
                            icon={<LockFilled />}
                            style={{
                              margin: 0,
                              alignSelf: "flex-start",
                              fontSize: 11,
                              padding: "0 6px",
                              lineHeight: "16px",
                              borderRadius: 2,
                            }}
                          >
                            已锁定 · 不参与退票
                          </Tag>
                        )}
                        {!isLocked && hasRefundable && (
                          <Tag
                            color="green"
                            style={{
                              margin: 0,
                              alignSelf: "flex-start",
                              fontSize: 11,
                              padding: "0 6px",
                              lineHeight: "16px",
                              borderRadius: 2,
                            }}
                          >
                            未使用
                          </Tag>
                        )}
                      </Space>
                    </Space>
                  </Space>
                }
                extra={
                  <Space size={6} align="center">
                    {refundableCount > 0 &&
                      refundableCount <
                        ticketGroup.tickets.length && (
                        <Tag
                          style={{
                            margin: 0,
                            background: "rgba(9, 88, 217, 0.08)",
                            borderColor: "rgba(9, 88, 217, 0.25)",
                            color: "var(--tech-blue)",
                          }}
                        >
                          可退 {refundableCount} 张
                        </Tag>
                      )}
                    <Tag style={{ margin: 0 }}>
                      {ticketGroup.tickets.length} 张票
                    </Tag>
                    {/* 锁定 / 解锁按钮:
                        - 已锁定的场次:始终显示解锁按钮(避免票用完后没入口解锁)
                        - 未锁定的场次:只在有未使用票时显示锁按钮(已用完的票本来就不能退) */}
                    {isLocked ? (
                      <Popconfirm
                        title="确定取消锁定?"
                        description="取消后该场次的票可重新勾选退订"
                        okText="取消锁定"
                        cancelText="再想想"
                        placement="bottomRight"
                        onConfirm={() => toggleLock(order.screeningsid)}
                      >
                        <Tooltip title="取消锁定(已锁定的场次不参与退票)">
                          <Button
                            size="small"
                            type="primary"
                            danger
                            icon={<UnlockOutlined />}
                          />
                        </Tooltip>
                      </Popconfirm>
                    ) : refundableCount > 0 ? (
                      <Tooltip title="锁定该场次(防止误退)">
                        <Button
                          size="small"
                          type="text"
                          icon={<LockOutlined />}
                          style={{ color: "var(--tech-text-dim)" }}
                          onClick={() => toggleLock(order.screeningsid)}
                        />
                      </Tooltip>
                    ) : null}
                  </Space>
                }
              >
                <div style={{ position: "relative" }}>
                  {/* 订单时间 / 地址 / 场次时间:单行三列均分,文字过长自动换行 */}
                  <div className="my-order-info-bar">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 12,
                      width: "100%",
                    }}
                  >
                    {/* 第 1 列:订单时间 */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 6,
                        flex: 1,
                        minWidth: 0,
                      }}
                    >
                      <CalendarOutlined
                        style={{
                          color: iconColor,
                          fontSize: 13,
                          flexShrink: 0,
                          marginTop: 2,
                        }}
                      />
                      <Text
                        className="tech-mono"
                        style={{
                          fontSize: 13,
                          lineHeight: 1.5,
                          wordBreak: "break-all",
                          whiteSpace: "normal",
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        <Text
                          type="secondary"
                          style={{ fontSize: 12, marginRight: 4 }}
                        >
                          订单时间
                        </Text>
                        {order.orderTime || "(未知)"}
                      </Text>
                    </div>

                    <span className="my-order-info-divider" />

                    {/* 第 2 列:地址 */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 6,
                        flex: 1,
                        minWidth: 0,
                      }}
                    >
                      <EnvironmentOutlined
                        style={{
                          color: iconColor,
                          fontSize: 13,
                          flexShrink: 0,
                          marginTop: 2,
                        }}
                      />
                      <Text
                        style={{
                          fontSize: 13,
                          lineHeight: 1.5,
                          wordBreak: "break-all",
                          whiteSpace: "normal",
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        {order.screening.address || (
                          <Text type="secondary">未取到地址</Text>
                        )}
                      </Text>
                    </div>

                    <span className="my-order-info-divider" />

                    {/* 第 3 列:场次时间 */}
                    <div
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 6,
                        flex: 1,
                        minWidth: 0,
                      }}
                    >
                      <ClockCircleOutlined
                        style={{
                          color: iconColor,
                          fontSize: 13,
                          flexShrink: 0,
                          marginTop: 2,
                        }}
                      />
                      <Text
                        className="tech-mono"
                        style={{
                          fontSize: 13,
                          lineHeight: 1.5,
                          wordBreak: "break-all",
                          whiteSpace: "normal",
                          minWidth: 0,
                          flex: 1,
                        }}
                      >
                        {order.screening.datetime || (
                          <Text type="secondary">未取到时间</Text>
                        )}
                      </Text>
                    </div>
                  </div>
                </div>

                {/* 验票码:4 列表格 */}
                <table className="my-order-table">
                  <thead>
                    <tr>
                      <th style={{ width: 56 }}>
                        {!isLocked && effectiveRefundableCount > 0 ? (
                          <Checkbox
                            checked={isOrderAllSelected(ticketGroup)}
                            indeterminate={isOrderPartialSelected(
                              ticketGroup,
                            )}
                            onChange={() => toggleOrderAll(ticketGroup)}
                          />
                        ) : null}
                      </th>
                      <th>验票码</th>
                      <th>用户</th>
                      <th style={{ width: 100 }}>使用状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ticketGroup.tickets.length === 0 && (
                      <tr>
                        <td colSpan={4}>
                          <Text
                            type="secondary"
                            style={{ fontSize: 12 }}
                          >
                            该订单未取到验票码
                          </Text>
                        </td>
                      </tr>
                    )}
                    {ticketGroup.tickets.map((t, idx) => {
                      const checked = selectedKeys.has(t.key);
                      const refundable = !t.isUsed && !isLocked;
                      return (
                        <tr
                          key={t.key}
                          className={checked ? "is-selected" : ""}
                        >
                          <td>
                            {refundable ? (
                              <Checkbox
                                checked={checked}
                                onChange={(e) =>
                                  toggleTicket(
                                    t.key,
                                    e.target.checked,
                                  )
                                }
                              />
                            ) : (
                              <span
                                style={{
                                  display: "inline-block",
                                  width: 16,
                                }}
                              />
                            )}
                            <Text
                              type="secondary"
                              style={{
                                fontSize: 11,
                                marginLeft: 4,
                              }}
                            >
                              {idx + 1}
                            </Text>
                          </td>
                          <td>
                            <Text
                              className="tech-mono"
                              strong
                              style={{
                                fontSize: 14,
                                color: t.isUsed
                                  ? "var(--tech-text-faint)"
                                  : "var(--tech-blue)",
                              }}
                            >
                              {t.code || "(空)"}
                            </Text>
                          </td>
                          <td>
                            <Text style={{ fontSize: 13 }}>
                              {t.user || (
                                <Text type="secondary">未取到</Text>
                              )}
                            </Text>
                          </td>
                          <td>
                            {t.isUsed ? (
                              <Tag
                                color="default"
                                style={{ margin: 0 }}
                              >
                                {t.status || "已使用"}
                              </Tag>
                            ) : (
                              <Tag
                                color="green"
                                style={{ margin: 0 }}
                              >
                                {t.status || "未使用"}
                              </Tag>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* 退票二次确认 Modal */}
      <Modal
        title={
          <Space>
            <RollbackOutlined style={{ color: "#f59e0b" }} />
            <span>确认退票</span>
          </Space>
        }
        open={confirmOpen}
        onCancel={closeConfirm}
        onOk={handleConfirmRefund}
        okText={refunding ? "退订中…" : "确认退订"}
        cancelText="取消"
        okButtonProps={{
          danger: true,
          loading: refunding,
          disabled: refunding || confirmTickets.length === 0,
        }}
        width="90%"
        style={{ top: 20 }}
        destroyOnClose
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Alert
            type="warning"
            showIcon
            message={
              <Space size={6} wrap>
                <span>
                  即将逐张退订{" "}
                  <Text
                    strong
                    className="tech-num"
                    style={{ color: "#f59e0b" }}
                  >
                    {confirmTickets.length}
                  </Text>{" "}
                  张票
                </span>
                {confirmTickets.length < selectedTickets.length && (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    （已临时移除 {selectedTickets.length - confirmTickets.length} 张）
                  </Text>
                )}
              </Space>
            }
            description={
              refunding
                ? `正在退订中,请勿关闭页面…（每张间隔 2 秒）`
                : "退订操作不可撤销。接口不支持批量,确认后将逐张调用接口（每张间隔 2 秒）。如需调整,可点行末「移除」临时删除。"
            }
          />
          <table className="my-order-table my-order-confirm-table">
            <thead>
              <tr>
                <th style={{ width: 50 }}>序号</th>
                <th>活动</th>
                <th>验票码</th>
                <th>用户</th>
                <th style={{ width: 90 }}>场次 ID</th>
                <th style={{ width: 70 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {confirmTickets.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      已全部移除,无可退订票
                    </Text>
                  </td>
                </tr>
              )}
              {confirmTickets.map((t, idx) => {
                const order = ticketsByOrder[t.orderIndex];
                const sid = order?.screeningsid || "";
                const activityTitle =
                  orders[t.orderIndex]?.activity?.title || "(未知活动)";
                return (
                  <tr key={t.key}>
                    <td>
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        {idx + 1}
                      </Text>
                    </td>
                    <td>
                      <Tooltip title={activityTitle}>
                        <Text
                          style={{ fontSize: 12 }}
                          ellipsis
                        >
                          {activityTitle}
                        </Text>
                      </Tooltip>
                    </td>
                    <td>
                      <Text
                        className="tech-mono"
                        strong
                        style={{ fontSize: 13 }}
                      >
                        {t.code || "(空)"}
                      </Text>
                    </td>
                    <td>
                      <Text style={{ fontSize: 12 }}>
                        {t.user || "—"}
                      </Text>
                    </td>
                    <td>
                      <Text
                        className="tech-mono"
                        style={{ fontSize: 12 }}
                      >
                        {sid || "—"}
                      </Text>
                    </td>
                    <td>
                      <Button
                        size="small"
                        type="text"
                        danger
                        className="my-order-remove-btn"
                        icon={<DeleteOutlined />}
                        disabled={refunding}
                        onClick={() => removeFromConfirm(t.key)}
                      >
                        移除
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Space>
      </Modal>
    </Space>
  );
};

export default MyOrdersPage;