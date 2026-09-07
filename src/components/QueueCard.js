import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Modal,
  Popconfirm,
  Space,
  Tag,
  Typography,
} from "antd";
import { DeleteOutlined } from "@ant-design/icons";
import CountdownPanel, { formatQptime } from "./CountdownPanel";
import Step2PersonalList from "./Step2PersonalList";
import Step3SubmitOrder from "./Step3SubmitOrder";

const { Text } = Typography;

const STEP_LABELS = ["选择场次", "人员选择", "提交订单"];

const computeQueueStatus = (q, now) => {
  if (q.qptimeLoading) return { kind: "loading", label: "获取中" };
  if (!q.screenId) return { kind: "idle", label: "待选场次" };
  if (q.selectedIds.length === 0) return { kind: "selecting", label: "选用户" };
  if (q.qptime && q.qptime > now) return { kind: "countdown", label: "倒计时中" };
  if (q.qptime && q.qptime <= now) return { kind: "ready", label: "可抢" };
  return { kind: "ready", label: "就绪" };
};

const STATUS_COLOR = {
  idle: "default",
  loading: "blue",
  countdown: "orange",
  ready: "cyan",
  selecting: "blue",
  submitting: "blue",
};

const SectionDivider = ({ label, badge }) => (
  <Space
    size={6}
    wrap
    style={{
      borderTop: "1px dashed var(--tech-line)",
      paddingTop: 10,
      width: "100%",
    }}
  >
    <Text type="secondary" style={{ fontSize: 12 }}>
      {label}
    </Text>
    {badge}
  </Space>
);

const QueueCard = ({
  queue,
  mode,
  hasCookies,
  prePickPersons,
  autoSubmit,
  now,
  onStep1Confirm,
  onStep2Confirm,
  onProceed,
  onRemove,
  onSeckillSuccess,
  highlight = false,
}) => {
  const status = computeQueueStatus(queue, now);
  const hasSelection = !!queue.contentId && !!queue.screenId;
  const hasPersons = hasSelection && queue.selectedIds.length > 0;
  const qptimePassed =
    queue.qptime !== null &&
    queue.qptime !== undefined &&
    queue.qptime <= now;
  // 自用 + 他用:选人都需要手动勾选(管理员不希望按报名顺序自动选)
  // prePickPersons 决定他用模式的选人时机:
  //   true  = 选场次后立即选(Step2 内联)
  //   false = 选场次后直接进"我的预约列表",倒计时结束后弹窗选人
  // 自用模式始终走内联(管理员一定先选完人再走后续)
  // autoSelectAll / autoProceed 一律关闭:所有模式都让用户手动确认
  const isSelf = mode === "self";
  const pickInline = isSelf || prePickPersons;
  const autoSelectAll = false;
  const autoProceed = false;

  // 他用 + !prePickPersons:倒计时结束后弹 Modal 让人选人
  const [personPickModalOpen, setPersonPickModalOpen] = useState(false);
  // 倒计时一过自动弹一次(避免被关闭后 1Hz 持续抖动重弹)
  const modalAutoOpenedRef = useRef(false);
  // 人员从有回到无(用户重置了队列),重置自动弹标记以便下次再自动弹一次
  const prevPersonsRef = useRef(hasPersons);
  useEffect(() => {
    if (prevPersonsRef.current && !hasPersons) {
      modalAutoOpenedRef.current = false;
    }
    prevPersonsRef.current = hasPersons;
  }, [hasPersons]);

  useEffect(() => {
    if (modalAutoOpenedRef.current) return;
    if (!hasSelection) return;
    if (hasPersons) return;
    if (pickInline) return;
    if (!qptimePassed) return;
    modalAutoOpenedRef.current = true;
    setPersonPickModalOpen(true);
  }, [hasSelection, hasPersons, pickInline, qptimePassed]);

  const handleStep1 = useCallback(
    (payload) => onStep1Confirm(queue.id)(payload),
    [queue.id, onStep1Confirm],
  );
  const handleStep2 = useCallback(
    (ids, list) => onStep2Confirm(queue.id, ids, list),
    [queue.id, onStep2Confirm],
  );
  const handleStep2FromModal = useCallback(
    (ids, list) => {
      onStep2Confirm(queue.id, ids, list);
      setPersonPickModalOpen(false);
    },
    [queue.id, onStep2Confirm],
  );

  const titleContent = queue.contentId ? (
    <a
      href={`https://hdwlszpt.bjhddsj.cn/new-zkdn-vue/PcDetails.html?id=${queue.contentId}`}
      target="_blank"
      rel="noopener noreferrer"
      style={{
        fontWeight: 600,
        fontSize: 14,
        color: "var(--tech-blue)",
        textDecoration: "none",
      }}
      className="tech-title-link"
    >
      {queue.title || "新队列(未选活动)"}
    </a>
  ) : (
    <Text strong style={{ fontSize: 14 }}>
      {queue.title || "新队列(未选活动)"}
    </Text>
  );

  const extraContent = (
    <Space size={6}>
      <Tag color={STATUS_COLOR[status.kind]} style={{ margin: 0 }}>
        {status.label}
      </Tag>
      <Popconfirm
        title="确定取消该活动?"
        okText="取消活动"
        cancelText="再想想"
        okButtonProps={{ danger: true }}
        onConfirm={() => onRemove(queue.id)}
      >
        <Button
          size="small"
          type="text"
          icon={<DeleteOutlined />}
          style={{ color: "var(--tech-text-dim)" }}
        />
      </Popconfirm>
    </Space>
  );

  // 顶部信息:场次时间
  const renderSessionTime = () => {
    if (!queue.screenDate && !queue.screenStartTime) return null;
    const combined = [queue.screenDate, queue.screenStartTime]
      .filter(Boolean)
      .join("  ");
    return (
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <Text type="secondary" style={{ fontSize: 12 }}>
          已选场次：
        </Text>
        <span
          className="tech-mono"
          style={{
            fontSize: 16,
            fontWeight: 600,
            color: "var(--tech-blue)",
          }}
        >
          {combined}
        </span>
      </div>
    );
  };

  // 抢票时间(qptime):倒计时归零的实际时刻,跟场次时间是两个不同的时间概念
  const renderQptime = () => {
    if (!queue.qptime || !Number.isFinite(queue.qptime)) return null;
    return (
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <Text type="secondary" style={{ fontSize: 12 }}>
          抢票时间：
        </Text>
        <span
          className="tech-mono"
          style={{
            fontSize: 14,
            fontWeight: 600,
            color: "var(--tech-orange, #fa8c16)",
          }}
        >
          {formatQptime(queue.qptime)}
        </span>
      </div>
    );
  };

  // 已选人员 tags
  const renderSelectedPersons = () => {
    if (queue.selectedIds.length === 0) return null;
    return (
      <Space direction="vertical" size={4} style={{ width: "100%" }}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          已选人员：{queue.selectedIds.length} 人
        </Text>
        {queue.personalList
          .filter((u) => queue.selectedIds.includes(u.id))
          .map((u) => {
            const phone = u.tel ?? u.mobile ?? u.phone ?? "";
            return (
              <Tag
                key={u.id}
                color="blue"
                style={{
                  margin: 0,
                  fontFamily: "var(--tech-mono)",
                  width: "fit-content",
                  maxWidth: "100%",
                }}
              >
                {u.username || u.id}
                {phone && (
                  <Text
                    type="secondary"
                    style={{ fontSize: 11, marginLeft: 4, opacity: 0.7 }}
                  >
                    {phone}
                  </Text>
                )}
              </Tag>
            );
          })}
      </Space>
    );
  };

  // 倒计时:只要 qptime 已设就一直显示,到点后保留 00:00:00 不消失
  const renderCountdown = () => {
    if (queue.qptime === null || queue.qptime === undefined) return null;
    return (
      <CountdownPanel
        qptime={queue.qptime}
        now={now}
        compact
      />
    );
  };

  return (
    <Card
      title={titleContent}
      extra={extraContent}
      size="small"
      className={highlight ? "tech-queue-highlight" : undefined}
      headStyle={{ paddingTop: 14 }}
      bodyStyle={{
        display: "flex",
        flexDirection: "column",
        position: "relative",
      }}
    >
      <Space
        direction="vertical"
        size={10}
        style={{ width: "100%", flex: 1 }}
      >
        {renderSessionTime()}

        {!queue.contentId && (
          <Alert
            type="warning"
            showIcon
            message="该队列已重置,请删除后重新添加活动"
          />
        )}

        {hasSelection && !hasPersons && !queue.qptimeLoading && pickInline && (
          <Step2PersonalList
            contentId={queue.contentId}
            screenId={queue.screenId}
            disabled={!hasCookies}
            autoSelectAll={autoSelectAll}
            autoProceed={autoProceed}
            maxPersonCount={queue.maxPersonCount}
            onConfirm={handleStep2}
          />
        )}

        {/* 他用 + 不提前选人: 倒计时未结束显示提示;倒计时结束显示按钮(可重开 Modal) */}
        {hasSelection &&
          !hasPersons &&
          !queue.qptimeLoading &&
          !pickInline &&
          !qptimePassed && (
            <Alert
              type="info"
              showIcon
              message="倒计时结束后将弹出选择人员窗口"
              description="您当前授权未开启「提前选择场次用户」,可在倒计时结束后再选人"
              style={{ marginBottom: 0 }}
            />
          )}

        {hasSelection &&
          !hasPersons &&
          !queue.qptimeLoading &&
          !pickInline &&
          qptimePassed && (
            <Space direction="vertical" size={8} style={{ width: "100%" }}>
              <Alert
                type="warning"
                showIcon
                message="倒计时已结束,请选择报名人员"
              />
              <div>
                <Button
                  type="primary"
                  onClick={() => setPersonPickModalOpen(true)}
                >
                  选择人员
                </Button>
              </div>
            </Space>
          )}

        {hasSelection && hasPersons && renderSelectedPersons()}

        {renderQptime()}
        {renderCountdown()}

        {hasSelection && hasPersons && qptimePassed && (
          <div style={{ marginTop: "auto" }}>
            <SectionDivider label={STEP_LABELS[2]} />
            <Step3SubmitOrder
              contentId={queue.contentId}
              screenId={queue.screenId}
              screenName={queue.screenName}
              selectedIds={queue.selectedIds}
              personalList={queue.personalList}
              disabled={!hasCookies}
              autoSubmit={autoSubmit}
              floatingSubmitButton
              onSeckillSuccess={
                onSeckillSuccess
                  ? () => onSeckillSuccess(queue.id)
                  : onRemove
                    ? () => onRemove(queue.id)
                    : undefined
              }
            />
          </div>
        )}
      </Space>

      <Modal
        title="选择报名人员"
        open={personPickModalOpen}
        onCancel={() => setPersonPickModalOpen(false)}
        footer={null}
        width={760}
        destroyOnClose
      >
        {hasSelection && (
          <Step2PersonalList
            contentId={queue.contentId}
            screenId={queue.screenId}
            disabled={!hasCookies}
            autoSelectAll={false}
            autoProceed={false}
            maxPersonCount={queue.maxPersonCount}
            onConfirm={handleStep2FromModal}
          />
        )}
      </Modal>
    </Card>
  );
};

export default QueueCard;