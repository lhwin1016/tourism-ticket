import React from "react";
import { Space, Typography } from "antd";
import { InfoCircleOutlined } from "@ant-design/icons";

const { Text } = Typography;

const pad2 = (n) => String(n).padStart(2, "0");

export const formatQptime = (ms) => {
  if (!ms || !Number.isFinite(ms)) return "-";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
};

export const formatCountdown = (ms) => {
  if (ms <= 0) return "00:00:00";
  const days = Math.floor(ms / 86400000);
  const hours = Math.floor((ms % 86400000) / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const tail = `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  return days > 0 ? `${days}天 ${tail}` : tail;
};

const CountdownPanel = ({ qptime, now, compact = false, flatBottom = false, remark = "" }) => {
  if (!qptime || !Number.isFinite(qptime)) return null;
  const remain = Math.max(0, qptime - now);
  const remarkParts = remark ? String(remark).split(/(\d+)/g) : [];
  return (
    <div
      className="tech-countdown"
      style={{
        ...(compact ? { padding: "10px 14px" } : null),
        ...(flatBottom
          ? {
              borderBottomLeftRadius: 0,
              borderBottomRightRadius: 0,
              borderBottom: "none",
            }
          : null),
        background: "transparent",
        border: "none",
      }}
    >
      <Space
        direction="vertical"
        size={compact ? 6 : 12}
        style={{ width: "100%" }}
      >
        {remark && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              color: "var(--tech-text)",
              fontSize: compact ? 12 : 13,
              fontFamily: "var(--tech-mono)",
            }}
          >
            <InfoCircleOutlined
              style={{
                color: "var(--tech-cyan)",
                fontSize: compact ? 13 : 14,
              }}
            />
            <span>
              {remarkParts.map((part, i) =>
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
          </div>
        )}
        <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
          <Text type="secondary" className="tech-mono" style={{ fontSize: compact ? 12 : 13 }}>
            抢票倒计时
          </Text>
          <div
            className="tech-countdown-timer"
            style={{
              fontSize: compact ? 28 : 44,
              fontWeight: 700,
              color: "var(--tech-blue)",
              fontFamily: "var(--tech-mono)",
              padding: 0,
              lineHeight: 1.1,
            }}
          >
            {formatCountdown(remain)}
          </div>
        </div>
      </Space>
    </div>
  );
};

export default CountdownPanel;
