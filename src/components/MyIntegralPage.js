import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Modal,
  Progress,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from "antd";
import {
  InfoCircleOutlined,
  RedoOutlined,
  StopOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import {
  getCalendarDay,
  getMyIntegral,
  postComment,
} from "../api/ticket";
import { parseCalendarHtml } from "../utils/calendarParser";
import {
  extractPointsNumber,
  parseIntegralHtml,
  sanitizeIntegralHtml,
} from "../utils/integralParser";

const { Text, Title } = Typography;

// 远端样式表:积分规则 Modal 里的 .jfalert 内容需要它来还原后端样式
const REMOTE_CSS_URL =
  "https://hdwlszpt.bjhddsj.cn/Public/home/css/updata.css";

const FARM_MAX = 200; // 最多刷 200 条评论
const FARM_INTERVAL_MS = 2000; // 每条间隔 2 秒

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MyIntegralPage = ({ canFarmPoints = false }) => {
  const [pointsText, setPointsText] = useState("");
  const [pointsNum, setPointsNum] = useState(null);
  const [rulesHtml, setRulesHtml] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [rulesOpen, setRulesOpen] = useState(false);

  // 刷积分进度
  const [farming, setFarming] = useState(false);
  const [farmProgress, setFarmProgress] = useState({ current: 0, total: 0 });
  const [farmError, setFarmError] = useState("");
  const farmCancelRef = useRef(false);

  // 挂载时把后端页面的样式注入 <head>,卸载时移除 —— 离开页签后不留垃圾
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.type = "text/css";
    link.href = REMOTE_CSS_URL;
    link.dataset.updataCss = "my-integral";
    document.head.appendChild(link);
    return () => {
      if (link.parentNode) link.parentNode.removeChild(link);
    };
  }, []);

  const fetchIntegral = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await getMyIntegral();
      if (typeof data !== "string") {
        throw new Error("返回格式异常(非 HTML)");
      }
      console.log("[MyIntegral] raw html length:", data.length, "preview:", data.slice(0, 300));
      const { pointsText: pt, rulesHtml: rh } = parseIntegralHtml(data);
      if (!pt && !rh) {
        throw new Error("未找到积分节点(.jftit / .jfalert)");
      }
      setPointsText(pt);
      setPointsNum(extractPointsNumber(pt));
      setRulesHtml(rh);
      if (!pt) message.warning("已加载,但未解析到积分数字");
    } catch (err) {
      const msg = err?.message || "请求失败";
      setError(msg);
      message.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchIntegral();
  }, [fetchIntegral]);

  // 刷积分:取活动列表(不够 200 条就往回找月份)→ 逐条 roomid 评论 → 完成后刷新当前积分
  const handleFarmPoints = useCallback(async () => {
    if (farming) return;

    const MAX_MONTHS_BACK = 24; // 上限:最多回溯 24 个月(两年),防止无数据时空转
    // 从当前月的上一个月份开始扫描(本月活动通常在用户抢票中,跳过避免和抢票流程打架)
    let cur = dayjs().subtract(1, "month");
    const seen = new Set();
    const collected = [];
    const monthsScanned = [];

    for (let i = 0; i < MAX_MONTHS_BACK && collected.length < FARM_MAX; i++) {
      const y = cur.year();
      const m = cur.month() + 1;
      let monthIds = [];
      try {
        const { data } = await getCalendarDay(y, m);
        const list = parseCalendarHtml(data);
        monthIds = Array.from(
          new Set(
            list
              .map((it) => it.contentId)
              .filter((v) => v !== undefined && v !== null && v !== "")
          )
        );
      } catch (err) {
        console.warn(`[MyIntegral] ${y}-${m} 月列表获取失败:`, err?.message);
      }
      monthsScanned.push(`${y}-${m}(${monthIds.length})`);
      for (const id of monthIds) {
        if (!seen.has(id)) {
          seen.add(id);
          collected.push(id);
        }
        if (collected.length >= FARM_MAX) break;
      }
      cur = cur.subtract(1, "month");
    }

    const limited = collected.slice(0, FARM_MAX);
    console.log(
      `[MyIntegral] 跨月收集扫描: ${monthsScanned.join(", ")};合计 ${limited.length} 条`
    );
    if (limited.length === 0) {
      message.warning("近 25 个月暂无活动");
      return;
    }

    farmCancelRef.current = false;
    setFarming(true);
    setFarmError("");
    setFarmProgress({ current: 0, total: limited.length });
    let ok = 0;
    let fail = 0;
    for (let i = 0; i < limited.length; i++) {
      if (farmCancelRef.current) break;
      const roomid = limited[i];
      try {
        await postComment(roomid);
        ok++;
      } catch (err) {
        fail++;
        console.warn(`[MyIntegral] comment fail roomid=${roomid}`, err?.message);
      }
      setFarmProgress({ current: i + 1, total: limited.length });
      if (farmCancelRef.current) break;
      if (i < limited.length - 1) {
        await sleep(FARM_INTERVAL_MS);
      }
    }
    setFarming(false);
    const canceled = farmCancelRef.current;
    farmCancelRef.current = false;
    if (canceled) {
      message.warning(`已停止,完成 ${ok} 条,失败 ${fail} 条`);
    } else {
      message.success(`完成 ${ok} 条评论,失败 ${fail} 条`);
    }
    fetchIntegral();
  }, [farming, fetchIntegral]);

  const handleStopFarm = useCallback(() => {
    farmCancelRef.current = true;
  }, []);

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card
        title={
          <Space>
            <ThunderboltOutlined style={{ color: "var(--tech-blue)" }} />
            <span>我的积分</span>
          </Space>
        }
        extra={
          <Button
            size="small"
            icon={<RedoOutlined />}
            onClick={fetchIntegral}
            loading={loading}
          >
            刷新
          </Button>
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

          {!error && !loading && (
            <Space size={24} align="baseline" wrap>
              <Space size={6} align="baseline">
                <Text type="secondary" style={{ fontSize: 13 }}>
                  当前积分
                </Text>
                <span
                  className="tech-num"
                  style={{
                    fontSize: 40,
                    fontWeight: 700,
                    color: "var(--tech-blue)",
                    lineHeight: 1,
                  }}
                >
                  {pointsNum !== null ? pointsNum : "-"}
                </span>
                {pointsNum !== null && (
                  <Tag color="cyan" style={{ marginLeft: 4 }}>
                    分
                  </Tag>
                )}
              </Space>

              {pointsText && pointsNum === null && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  原始: {pointsText}
                </Text>
              )}

              <Button
                icon={<InfoCircleOutlined />}
                onClick={() => setRulesOpen(true)}
              >
                积分规则
              </Button>

              {canFarmPoints && (
                <Button
                  onClick={handleFarmPoints}
                  disabled={farming}
                  className="tech-vip-btn"
                  style={{
                    background:
                      "linear-gradient(135deg, #fbbf24 0%, #f59e0b 50%, #b45309 100%)",
                    // 边框 / 双层光晕 / 脉动 / hover 全在 .tech-vip-btn CSS 里控制
                    // 文字色由 .tech-vip-btn CSS 规则统一控制(#0958d9)
                    fontWeight: 700,
                    textShadow: "0 1px 2px rgba(0, 0, 0, 0.35)",
                  }}
                >
                  <Tag
                    className="tech-vip-badge"
                    style={{
                      marginLeft: -4,
                      marginRight: 6,
                      fontSize: 10,
                      lineHeight: "14px",
                      padding: "0 6px",
                      borderRadius: 2,
                      fontWeight: 700,
                      // 深底黄字 + 金边 —— 在金色按钮上高对比 VIP 徽章
                      background: "rgba(15, 23, 42, 0.85)",
                      color: "#facc15",
                      border: "1px solid #facc15",
                    }}
                  >
                    VIP
                  </Tag>
                  获得更多积分
                </Button>
              )}
            </Space>
          )}

          {farming && (
            <div
              style={{
                marginTop: 20,
                paddingTop: 16,
                borderTop: "1px dashed var(--tech-line)",
              }}
            >
              <Space
                direction="vertical"
                size={8}
                style={{ width: "100%" }}
              >
                <Space
                  size={12}
                  align="center"
                  wrap
                  style={{ width: "100%", justifyContent: "space-between" }}
                >
                  <Text type="secondary" style={{ fontSize: 13 }}>
                    刷积分进度 ·
                    <Text
                      className="tech-mono"
                      strong
                      style={{ fontSize: 13, color: "var(--tech-blue)" }}
                    >
                      {farmProgress.current}
                    </Text>
                    <Text type="secondary"> / </Text>
                    <Text className="tech-mono" style={{ fontSize: 13 }}>
                      {farmProgress.total}
                    </Text>
                    <Text type="secondary"> (单条 2s 间隔)</Text>
                  </Text>
                  <Button
                    size="small"
                    danger
                    icon={<StopOutlined />}
                    onClick={handleStopFarm}
                  >
                    停止
                  </Button>
                </Space>
                <Progress
                  percent={
                    farmProgress.total > 0
                      ? Math.round(
                          (farmProgress.current / farmProgress.total) * 100
                        )
                      : 0
                  }
                  status="active"
                  showInfo={false}
                />
              </Space>
            </div>
          )}

          {farmError && !farming && (
            <Alert
              type="warning"
              showIcon
              message="刷积分已结束"
              description={farmError}
              style={{ marginTop: 12 }}
            />
          )}
        </Spin>
      </Card>

      <Modal
        title="积分规则"
        open={rulesOpen}
        onCancel={() => setRulesOpen(false)}
        footer={null}
        width="90%"
        style={{ top: 20 }}
        destroyOnClose
      >
        {rulesHtml ? (
          <div
            style={{ fontSize: 13, lineHeight: 1.7, color: "var(--tech-text)" }}
            dangerouslySetInnerHTML={{
              __html: sanitizeIntegralHtml(rulesHtml),
            }}
          />
        ) : (
          <Text type="secondary">暂无规则内容</Text>
        )}
      </Modal>
    </Space>
  );
};

export default MyIntegralPage;