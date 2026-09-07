import React, { useMemo } from "react";
import {
  Button,
  Card,
  Empty,
  Popconfirm,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import {
  BellOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  ReloadOutlined,
  SearchOutlined,
  SyncOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";

const { Text } = Typography;

const MIN_POLL_MS = 90 * 1000;
// 候补轮询间隔可选档位(秒);floor 由父组件 setWaitlistPollIntervalMs 保证
const POLL_OPTIONS = [
  { value: 90, label: "1.5 分钟" },
  { value: 120, label: "2 分钟" },
  { value: 180, label: "3 分钟" },
  { value: 300, label: "5 分钟" },
];
const formatSec = (sec) => {
  if (sec >= 60) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return s === 0 ? `${m} 分` : `${m} 分 ${s} 秒`;
  }
  return `${sec} 秒`;
};

const formatTs = (ts) => {
  if (!ts) return "-";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "-";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

const StatusTag = ({ w }) => {
  if (w.expired) {
    return (
      <Tag color="default" icon={<CloseCircleOutlined />} style={{ margin: 0 }}>
        场次已下线
      </Tag>
    );
  }
  if (w.notifiedAt) {
    return (
      <Tag color="green" icon={<CheckCircleOutlined />} style={{ margin: 0 }}>
        已通知 · 余 {w.lastRemain ?? 0}
      </Tag>
    );
  }
  return (
    <Tag color="cyan" icon={<ClockCircleOutlined />} style={{ margin: 0 }}>
      等待中
    </Tag>
  );
};

const WaitlistCard = ({ w, onRemove, onReset, onManualCheck }) => {
  const canCheck = !w.notifiedAt && !w.expired;
  const canReset = !!w.notifiedAt || w.expired;
  const isActivity = w.kind === "activity";
  // session 级显示原场次;activity 级显示「全活动级」+ (命中后)实际挑中的场次
  const displayScreen = isActivity
    ? w.notifiedScreenName || "(全活动级,任意场次有余票即触发)"
    : w.screenName;
  const displayDate = isActivity
    ? [w.notifiedScreenDate, w.notifiedScreenStartTime].filter(Boolean).join(" ")
    : [w.screenDate, w.screenStartTime].filter(Boolean).join(" ");
  return (
    <Card
      size="small"
      style={{
        borderColor: w.notifiedAt
          ? "#52c41a"
          : w.expired
            ? "#d9d9d9"
            : "var(--tech-line)",
        borderWidth: 1,
        boxShadow: w.notifiedAt
          ? "0 0 0 1px rgba(82, 196, 26, 0.35)"
          : "0 1px 4px rgba(0, 0, 0, 0.06)",
        opacity: w.expired ? 0.85 : 1,
      }}
    >
      <Space direction="vertical" size={10} style={{ width: "100%" }}>
        {/* 标题 + 分类 / 状态 tag 同一行;title 用 flex:1 把 tag 推到最右 */}
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            flexWrap: "wrap",
            width: "100%",
            columnGap: 8,
            rowGap: 6,
          }}
        >
          <ThunderboltOutlined
            style={{
              color: "var(--tech-blue)",
              fontSize: 16,
              flexShrink: 0,
              marginTop: 2,
            }}
          />
          <Text
            strong
            style={{
              fontSize: 14,
              flex: 1,
              minWidth: 0,
              wordBreak: "break-word",
            }}
          >
            {w.title || `活动 ${w.contentId}`}
          </Text>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              flexShrink: 0,
              flexWrap: "wrap",
              marginLeft: "auto",
            }}
          >
            {isActivity && <Tag style={{ margin: 0 }}>全活动级</Tag>}
            <StatusTag w={w} />
          </div>
        </div>

        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
            padding: "6px 10px",
            border: "1px solid var(--tech-line)",
            borderRadius: 4,
            background: "var(--tech-bg-soft)",
            alignSelf: "flex-start",
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: 500 }}>{displayScreen}</Text>
          {displayDate && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              <CalendarOutlined /> {displayDate}
            </Text>
          )}
          {w.queueId && (
            <Tooltip title="候补命中后自动创建的抢票队列">
              <Tag color="cyan" style={{ margin: 0 }}>
                队列 {w.queueId}
              </Tag>
            </Tooltip>
          )}
        </div>

        <Space size={14} wrap style={{ fontSize: 12 }}>
          <Text type="secondary">
            <ClockCircleOutlined /> 加入: {formatTs(w.addedAt)}
          </Text>
          <Text type="secondary">
            上次检测: {w.lastCheckedAt ? formatTs(w.lastCheckedAt) : "尚未检测"}
          </Text>
          {w.notifiedAt && (
            <Text type="secondary">
              <BellOutlined /> 命中: {formatTs(w.notifiedAt)}
            </Text>
          )}
        </Space>

        <Space wrap>
          <Tooltip title="立刻检测查看是否余票">
            <Button
              size="small"
              type="text"
              icon={<SearchOutlined />}
              onClick={() => onManualCheck(w.id)}
              disabled={!canCheck}
            >
              立刻检测
            </Button>
          </Tooltip>
          {canReset && (
            <Tooltip title="重新进入候补,系统会再次轮询">
              <Button
                size="small"
                type="text"
                icon={<ReloadOutlined />}
                onClick={() => onReset(w.id)}
              >
                重新候补
              </Button>
            </Tooltip>
          )}
          <Popconfirm
            title="确定取消该候补?"
            okText="取消候补"
            cancelText="再想想"
            okButtonProps={{ danger: true }}
            placement="bottomRight"
            onConfirm={() => {
              onRemove(w.id);
              message.success("已取消候补");
            }}
          >
            <Button size="small" type="text">
              取消候补
            </Button>
          </Popconfirm>
        </Space>
      </Space>
    </Card>
  );
};

const WaitlistPage = ({
  waitlists = [],
  onRemove,
  onReset,
  onManualCheck,
  now = Date.now(),
  lastPolledAt = null,
  pollIntervalMs = MIN_POLL_MS,
  onChangePollInterval,
}) => {
  const waiting = waitlists.filter((w) => !w.notifiedAt && !w.expired);
  const notified = waitlists.filter((w) => w.notifiedAt && !w.expired);
  const expired = waitlists.filter((w) => w.expired);
  const pollSec = Math.round(pollIntervalMs / 1000);
  // 下次检测倒计时(秒):基于 lastPolledAt + pollIntervalMs 减去 now
  const nextIn = useMemo(() => {
    if (!lastPolledAt) return null;
    const diff = Math.max(
      0,
      Math.ceil((pollIntervalMs - (now - lastPolledAt)) / 1000),
    );
    return diff;
  }, [now, lastPolledAt, pollIntervalMs]);
  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card>
        <Space
          style={{
            justifyContent: "space-between",
            width: "100%",
            alignItems: "center",
          }}
          wrap
        >
          <Space direction="vertical" size={4}>
            <Space size={10} wrap align="center">
              <Text strong style={{ fontSize: 14 }}>
                <BellOutlined
                  style={{ color: "var(--tech-blue)", marginRight: 6 }}
                />
                候补管理
              </Text>
              <Space size={6} align="center">
                <Text type="secondary" style={{ fontSize: 12 }}>
                  检测频率
                </Text>
                <Select
                  size="small"
                  value={pollSec}
                  style={{ minWidth: 110 }}
                  options={POLL_OPTIONS}
                  onChange={(v) =>
                    onChangePollInterval?.(Math.max(MIN_POLL_MS, Number(v) * 1000))
                  }
                />
              </Space>
            </Space>
            <Text type="secondary" style={{ fontSize: 12 }}>
              当某场次已满时,可加入候补;系统每 {formatSec(pollSec)} 检测一次,有余票自动入抢票队列并通知
            </Text>
            {waitlists.length > 0 && nextIn !== null && (
              <Text type="secondary" style={{ fontSize: 12 }}>
                <SyncOutlined spin style={{ marginRight: 4 }} />
                下次检测: {formatSec(nextIn)}后
                {lastPolledAt && (
                  <Text
                    type="secondary"
                    style={{ fontSize: 12, marginLeft: 8 }}
                  >
                    (上次:{formatTs(lastPolledAt)})
                  </Text>
                )}
              </Text>
            )}
          </Space>
          <Space size={6}>
            <Tag color="cyan" style={{ margin: 0 }}>
              等待中 {waiting.length}
            </Tag>
            <Tag color="green" style={{ margin: 0 }}>
              已通知 {notified.length}
            </Tag>
            <Tag style={{ margin: 0 }}>已下线 {expired.length}</Tag>
          </Space>
        </Space>
      </Card>

      {waitlists.length === 0 ? (
        <Card>
          <Empty
            description={
              <Space direction="vertical" size={6} align="center">
                <Text type="secondary">暂无候补项</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  在「活动列表」→ 选活动 → 场次选择弹窗里点「加入候补」
                </Text>
              </Space>
            }
          />
        </Card>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: 12,
          }}
        >
          {waitlists.map((w) => (
            <WaitlistCard
              key={w.id}
              w={w}
              onRemove={onRemove}
              onReset={onReset}
              onManualCheck={onManualCheck}
            />
          ))}
        </div>
      )}
    </Space>
  );
};

export default WaitlistPage;
