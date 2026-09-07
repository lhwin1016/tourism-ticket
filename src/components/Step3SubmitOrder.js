import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Descriptions,
  Modal,
  Progress,
  Space,
  Typography,
  message,
} from "antd";
import {
  CheckCircleFilled,
  CloseCircleFilled,
  TrophyOutlined,
} from "@ant-design/icons";
import { submitSeckill } from "../api/ticket";
import Confetti from "./Confetti";

const { Text, Title } = Typography;

const formatTimestamp = (ts) => {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const MAX_RETRY_ATTEMPTS = 5;

const SuccessModal = ({ result, payload, selectedUsers, onClose }) => {
  return (
    <Space
      direction="vertical"
      size={16}
      style={{ width: "100%", position: "relative" }}
    >
      <Confetti />
      <div style={{ textAlign: "center", padding: "8px 0 0" }}>
        <div
          style={{
            display: "inline-block",
            padding: 14,
            borderRadius: "50%",
            background: "rgba(82, 196, 26, 0.08)",
            border: "1px solid rgba(82, 196, 26, 0.25)",
          }}
        >
          <CheckCircleFilled style={{ fontSize: 56, color: "#52c41a" }} />
        </div>
        <Title
          level={3}
          style={{
            marginTop: 14,
            marginBottom: 4,
            fontSize: 24,
            fontWeight: 700,
            color: "#52c41a",
            letterSpacing: 1,
          }}
        >
          恭喜你，抢票成功！
        </Title>
        <Text
          strong
          style={{
            fontSize: 14,
            color: "var(--tech-green)",
            display: "inline-block",
            marginTop: 6,
          }}
        >
          {result?.message || "订单已提交，请尽快完成支付。"}
        </Text>
      </div>

      <Descriptions
        bordered
        size="small"
        column={1}
        title={
          <Space size={6} align="center">
            <TrophyOutlined
              style={{ color: "#ffaa00", fontSize: 16 }}
            />
            <span
              style={{
                fontWeight: 700,
                fontSize: 15,
                color: "var(--tech-text)",
              }}
            >
              购买信息
            </span>
          </Space>
        }
      >
        <Descriptions.Item label="出票">
          <Text strong style={{ color: "var(--tech-cyan)" }}>
            {payload.ticketNum} 张
          </Text>
        </Descriptions.Item>
        <Descriptions.Item label="人员">
          {selectedUsers.length > 0 ? (
            <Space direction="vertical" size={2} style={{ width: "100%" }}>
              {selectedUsers.map((u) => (
                <Space key={u.id} size={6} wrap className="tech-mono">
                  <Text strong style={{ color: "var(--tech-cyan)" }}>
                    {u.username || `用户${u.id}`}
                  </Text>
                </Space>
              ))}
            </Space>
          ) : (
            <Text code>{payload.perid}</Text>
          )}
        </Descriptions.Item>
      </Descriptions>
    </Space>
  );
};

const ErrorModal = ({ result, onClose }) => (
  <Space direction="vertical" size={16} style={{ width: "100%" }}>
    <div style={{ textAlign: "center", padding: "8px 0 0" }}>
      <div
        style={{
          display: "inline-block",
          padding: 14,
          borderRadius: "50%",
          background: "rgba(255, 77, 79, 0.08)",
          border: "1px solid rgba(255, 77, 79, 0.25)",
        }}
      >
        <CloseCircleFilled style={{ fontSize: 56, color: "#ff4d4f" }} />
      </div>
      <Title
        level={3}
        style={{
          marginTop: 14,
          marginBottom: 4,
          fontSize: 24,
          fontWeight: 700,
          color: "#ff4d4f",
          letterSpacing: 1,
        }}
      >
        提交失败
      </Title>
    </div>

    <Alert
      type="error"
      showIcon
      message="错误信息"
      description={
        <Space direction="vertical" size={6} style={{ width: "100%" }}>
          <Text className="tech-mono" style={{ fontSize: 13 }}>
            {result?.message || "未知错误，请稍后重试"}
          </Text>
          {result?.startedAt && (
            <Text
              type="secondary"
              className="tech-mono"
              style={{ fontSize: 12 }}
            >
              开始提交时间: {formatTimestamp(result.startedAt)}
            </Text>
          )}
          {result?.failedAt && (
            <Text
              type="secondary"
              className="tech-mono"
              style={{ fontSize: 12 }}
            >
              失败时间: {formatTimestamp(result.failedAt)}
            </Text>
          )}
        </Space>
      }
    />
  </Space>
);

const Step3SubmitOrder = ({
  contentId,
  screenId,
  screenName,
  selectedIds,
  personalList = [],
  onBack,
  disabled,
  autoSubmit = false,
  floatingSubmitButton = false,
  onSeckillSuccess,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [resultModalOpen, setResultModalOpen] = useState(false);
  const [result, setResult] = useState(null);
  const submittedRef = useRef(false);
  const stopRef = useRef(false);
  const succeededRef = useRef(false);

  const payload = {
    activityId: contentId,
    venueId: screenId,
    ticketNum: selectedIds.length,
    perid: selectedIds.join(","),
  };

  const selectedUsers = useMemo(() => {
    if (!Array.isArray(personalList) || personalList.length === 0) return [];
    const idSet = new Set(selectedIds);
    return personalList.filter((u) => idSet.has(u.id));
  }, [personalList, selectedIds]);

  const handleSubmit = async () => {
    if (!contentId || !screenId || selectedIds.length === 0) {
      message.warning("缺少必要参数");
      return;
    }
    setSubmitting(true);
    setResult(null);
    setRetryCount(0);
    stopRef.current = false;

    const startedAt = Date.now();
    let lastResult = null;
    let success = false;
    let stopped = false;

    try {
      for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
        if (stopRef.current) {
          stopped = true;
          break;
        }
        setRetryCount(attempt);
        const isLast = attempt === MAX_RETRY_ATTEMPTS;
        try {
          const { data } = await submitSeckill(payload);
          lastResult = data;
          if (data?.success) {
            success = true;
            succeededRef.current = true;
            message.success(`抢票成功（第 ${attempt} 次尝试）`);
            // 仅 Electron 客户端:通知主进程弹系统通知 + 抢焦点对应窗口
            // 浏览器环境下 window.electronEnv 不存在,跳过即可
            if (
              typeof window !== "undefined" &&
              window.electronEnv?.notifySeckillSuccess
            ) {
              try {
                window.electronEnv.notifySeckillSuccess({
                  title: "抢票成功",
                  body: `${screenName || "活动"} · ${payload.ticketNum} 张票已提交,请尽快完成支付`,
                });
              } catch (notifyErr) {
                // 通知失败不能影响抢票流程
                console.warn(
                  "[Step3SubmitOrder] notifySeckillSuccess 失败:",
                  notifyErr?.message,
                );
              }
            }
            break;
          }
          if (isLast) {
            message.error(
              `已重试 ${MAX_RETRY_ATTEMPTS} 次均失败：${data?.message || "未知错误"}`,
            );
          }
        } catch (err) {
          lastResult = { success: false, message: err.message };
          if (isLast) {
            message.error(`已重试 ${MAX_RETRY_ATTEMPTS} 次请求异常：${err.message}`);
          }
        }
      }

      if (stopped) {
        message.info("已终止重试");
        lastResult = lastResult || {
          success: false,
          message: "用户已停止重试",
        };
      }

      setResult({
        ...(lastResult || { success: false, message: "未知错误" }),
        // 开始时间:进 handleSubmit 那一刻打点,后续每次重试共用同一个 startedAt
        startedAt,
        // 失败时间:最终落盘 result 的时刻(最后一次尝试结束 / 用户停止重试)
        failedAt: Date.now(),
      });
      setResultModalOpen(true);
    } finally {
      setSubmitting(false);
      setRetryCount(0);
      stopRef.current = false;
    }
  };

  const handleStopRetry = () => {
    stopRef.current = true;
  };

  useEffect(() => {
    if (!autoSubmit) return;
    if (submittedRef.current) return;
    if (!contentId || !screenId || selectedIds.length === 0) return;
    submittedRef.current = true;
    handleSubmit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSubmit, contentId, screenId, selectedIds.length]);

  const isSuccess = result?.success === true;

  const handleResultModalClose = () => {
    const wasSuccess = succeededRef.current;
    setResultModalOpen(false);
    succeededRef.current = false;
    if (wasSuccess && onSeckillSuccess) {
      onSeckillSuccess();
    }
  };

  return (
    <>
      {result && (
        <Alert
          type={result.success ? "success" : "error"}
          showIcon
          style={{ marginBottom: 16 }}
          message={
            <Space direction="vertical" size={2} style={{ width: "100%" }}>
              <Space wrap>
                <Text strong className="tech-mono">
                  {result.success ? "✓ 最近一次提交成功" : "✗ 最近一次提交失败"}
                </Text>
                {result.message && (
                  <Text className="tech-mono" style={{ fontSize: 13 }}>
                    {result.message}
                  </Text>
                )}
              </Space>
              {!result.success && result.startedAt && (
                <Text
                  type="secondary"
                  className="tech-mono"
                  style={{ fontSize: 12 }}
                >
                  开始提交时间: {formatTimestamp(result.startedAt)}
                </Text>
              )}
              {!result.success && result.failedAt && (
                <Text
                  type="secondary"
                  className="tech-mono"
                  style={{ fontSize: 12 }}
                >
                  失败时间: {formatTimestamp(result.failedAt)}
                </Text>
              )}
            </Space>
          }
        />
      )}

      <Space style={{ width: "100%" }} direction="vertical" size={8}>
        {submitting && (
          <Progress
            percent={Math.round((retryCount / MAX_RETRY_ATTEMPTS) * 100)}
            status="active"
            strokeColor={{ "0%": "#00f0ff", "100%": "#a855f7" }}
            format={() => `第 ${retryCount} / ${MAX_RETRY_ATTEMPTS} 次尝试中…`}
          />
        )}
        <div style={{ textAlign: "right" }}>
          <Space>
            {submitting && <Button onClick={handleStopRetry}>停止重试</Button>}
            {!floatingSubmitButton && (
              <Button
                type="primary"
                danger
                size="middle"
                loading={submitting}
                onClick={handleSubmit}
                disabled={disabled || submitting || selectedIds.length === 0}
              >
                {autoSubmit
                  ? submitting
                    ? "自动提交中…"
                    : "手动重试"
                  : "提交"}
              </Button>
            )}
          </Space>
        </div>
      </Space>

      {floatingSubmitButton && (
        <Button
          type="primary"
          danger
          size="middle"
          loading={submitting}
          onClick={handleSubmit}
          disabled={disabled || submitting || selectedIds.length === 0}
          style={{
            position: "absolute",
            right: 16,
            bottom: 16,
            zIndex: 5,
            boxShadow: "0 4px 12px rgba(0,0,0,0.18)",
          }}
        >
          {autoSubmit
            ? submitting
              ? "自动提交中…"
              : "手动重试"
            : "提交"}
        </Button>
      )}

      <Modal
        title={
          <Space>
            <span style={{ fontSize: 18 }}>{isSuccess ? "🎉" : "⚠"}</span>
            <span>{isSuccess ? "抢票成功" : "提交失败"}</span>
          </Space>
        }
        open={resultModalOpen}
        onCancel={handleResultModalClose}
        footer={[
          <Button
            key="ok"
            type="primary"
            onClick={handleResultModalClose}
          >
            关闭
          </Button>,
        ]}
        width={640}
        destroyOnClose
      >
        {result &&
          (isSuccess ? (
            <SuccessModal
              result={result}
              payload={payload}
              selectedUsers={selectedUsers}
              onClose={handleResultModalClose}
            />
          ) : (
            <ErrorModal
              result={result}
              onClose={() => setResultModalOpen(false)}
            />
          ))}
      </Modal>
    </>
  );
};

export default Step3SubmitOrder;
