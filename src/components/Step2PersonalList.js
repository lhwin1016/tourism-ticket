import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Empty,
  Space,
  Spin,
  Typography,
  message,
} from "antd";
import { CheckOutlined } from "@ant-design/icons";
import { getPersonalList } from "../api/ticket";
import { parseRemark } from "../utils/remarkParser";

const { Text } = Typography;

const Step2PersonalList = ({
  contentId,
  screenId,
  autoSelectAll = false,
  autoProceed = false,
  proceedDelayMs = 800,
  maxPersonCount = null,
  onConfirm,
  disabled,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [conditions, setConditions] = useState("");
  const [list, setList] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [status, setStatus] = useState("idle"); // idle | loading | selected | empty | error
  const versionRef = useRef(0);

  useEffect(() => {
    if (disabled) return;

    // 用 AbortController 在清理时取消上一次的请求，
    // StrictMode 第二次 effect 触发时直接把第一次的 in-flight 请求 abort 掉，
    // 避免 DevTools Network 看到 2 条相同的 personalList 请求。
    const controller = new AbortController();
    const myVersion = ++versionRef.current;
    setSelectedIds([]);

    (async () => {
      setLoading(true);
      setStatus("loading");
      setError("");
      try {
        const { data } = await getPersonalList(contentId, screenId, {
          signal: controller.signal,
        });
        if (versionRef.current !== myVersion) return;
        if (controller.signal.aborted) return;
        if (!data?.success) {
          throw new Error(data?.message || "接口返回失败");
        }
        const result = data.result || {};
        const rows = Array.isArray(result.personalList)
          ? result.personalList
          : [];
        setConditions(result.conditions || "");
        setList(rows);
        if (rows.length === 0) {
          setStatus("empty");
          return;
        }
        // 自用模式：自动按报名顺序选前 N 个
        if (autoSelectAll) {
          const cap =
            Number.isFinite(maxPersonCount) && maxPersonCount > 0
              ? Math.min(maxPersonCount, rows.length)
              : rows.length;
          const ids = rows.slice(0, cap).map((r) => r.id);
          setSelectedIds(ids);
          setStatus("selected");
          if (autoProceed) {
            setTimeout(() => {
              if (versionRef.current !== myVersion) return;
              if (controller.signal.aborted) return;
              onConfirm?.(ids, rows);
            }, proceedDelayMs);
          }
        } else {
          // 他用模式：让用户手动勾选，初始为空
          setStatus("selected");
        }
      } catch (err) {
        // 被 abort 触发的失败是预期的，不当作错误展示
        if (controller.signal.aborted) return;
        if (versionRef.current !== myVersion) return;
        setError(err.message || "请求失败");
        setStatus("error");
      } finally {
        if (versionRef.current === myVersion && !controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => {
      controller.abort();
      versionRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentId, screenId]);

  // 他用模式：勾选切换
  // remark 解析失败时,再尝试解析 conditions 字段,兜底提取限选 N
  const effectiveMaxPersonCount = useMemo(() => {
    if (Number.isFinite(maxPersonCount) && maxPersonCount > 0) {
      return maxPersonCount;
    }
    if (conditions) {
      const parsed = parseRemark(conditions);
      if (Number.isFinite(parsed.maxPersonCount) && parsed.maxPersonCount > 0) {
        return parsed.maxPersonCount;
      }
    }
    return null;
  }, [maxPersonCount, conditions]);

  const limitReached =
    Number.isFinite(effectiveMaxPersonCount) &&
    effectiveMaxPersonCount > 0 &&
    selectedIds.length >= effectiveMaxPersonCount;

  const toggleId = (id) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((x) => x !== id);
      }
      // 超出限选数量时阻止继续添加,并提示用户
      if (
        Number.isFinite(effectiveMaxPersonCount) &&
        effectiveMaxPersonCount > 0 &&
        prev.length >= effectiveMaxPersonCount
      ) {
        message.warning(
          `已达限选上限 ${effectiveMaxPersonCount} 人,请先取消已选人员再切换`,
        );
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleManualConfirm = () => {
    if (selectedIds.length === 0) return;
    onConfirm?.(selectedIds, list);
  };

  // 自定义勾选框：浅色科技风（空：白底蓝边，选中：蓝底白勾）
  const CheckBox = ({ checked }) => (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 18,
        height: 18,
        borderRadius: 3,
        background: checked ? "var(--tech-blue)" : "#ffffff",
        border: checked
          ? "1px solid var(--tech-blue)"
          : "1px solid var(--tech-line)",
        color: "#ffffff",
        fontSize: 12,
        lineHeight: 1,
        transition: "all 0.15s ease",
        flexShrink: 0,
      }}
    >
      {checked && <CheckOutlined />}
    </span>
  );

  return (
    <Spin spinning={loading}>
      {status === "loading" && (
        <Text type="secondary">正在拉取该场次的报名人员…</Text>
      )}

      {status === "empty" && (
        <Space direction="vertical" size={8}>
          <Empty description={conditions || "该场次暂无报名人员"} />
        </Space>
      )}

      {status === "error" && (
        <Space direction="vertical" size={8}>
          <Alert type="error" showIcon message={error} />
        </Space>
      )}

      {status === "selected" && (
        <Space direction="vertical" size={10} style={{ width: "100%" }}>
          {conditions && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {conditions}
            </Text>
          )}

          {/* 自用模式:顶部统计 + 自动跳转提示 */}
          {autoSelectAll && (
            <>
              <Space wrap>
                <Text>
                  已选 {selectedIds.length} / 共 {list.length} 人
                </Text>
                {Number.isFinite(effectiveMaxPersonCount) &&
                  effectiveMaxPersonCount > 0 && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      （限选 {effectiveMaxPersonCount} 人，已按报名顺序取前{" "}
                      {selectedIds.length} 个）
                    </Text>
                  )}
              </Space>
              {autoProceed && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {Math.round(proceedDelayMs / 1000)}{" "}
                  秒后自动跳转到「提交订单」…
                </Text>
              )}
            </>
          )}

          {/* 他用模式:统计放在人员列表上方 */}
          {!autoSelectAll && (
            <>
              <Space wrap>
                <Text>
                  已选 {selectedIds.length} / 共 {list.length} 人
                </Text>
                {Number.isFinite(effectiveMaxPersonCount) &&
                  effectiveMaxPersonCount > 0 && (
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      （限选 {effectiveMaxPersonCount} 人，已达上限时无法继续添加）
                    </Text>
                  )}
              </Space>

              <div
                style={{
                  maxHeight: 360,
                  overflowY: "auto",
                  border: "1px solid var(--tech-line)",
                  borderRadius: 4,
                  padding: 4,
                  background: "var(--tech-bg-soft)",
                }}
              >
                <Space direction="vertical" size={0} style={{ width: "100%" }}>
                  {list.map((u) => {
                    const checked = selectedIds.includes(u.id);
                    const disabled = limitReached && !checked;
                    const phone = u.tel ?? u.mobile ?? u.phone ?? "";
                    return (
                      <div
                        key={u.id}
                        onClick={() => {
                          if (disabled) {
                            message.warning(
                              `已达限选上限 ${effectiveMaxPersonCount} 人,请先取消已选人员`,
                            );
                            return;
                          }
                          toggleId(u.id);
                        }}
                        style={{
                          position: "relative",
                          padding: "0 12px 0 18px",
                          height: 40,
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          cursor: disabled ? "not-allowed" : "pointer",
                          opacity: disabled ? 0.45 : 1,
                          background: checked
                            ? "rgba(22, 119, 255, 0.06)"
                            : "transparent",
                          borderLeft: checked
                            ? "3px solid var(--tech-blue)"
                            : "3px solid transparent",
                          transition: "background-color 0.15s ease",
                        }}
                        onMouseEnter={(e) => {
                          if (disabled) return;
                          if (!checked)
                            e.currentTarget.style.background =
                              "rgba(22, 119, 255, 0.03)";
                        }}
                        onMouseLeave={(e) => {
                          if (disabled) return;
                          if (!checked)
                            e.currentTarget.style.background = "transparent";
                        }}
                      >
                        <CheckBox checked={checked} />
                        <span
                          style={{
                            fontFamily: "var(--tech-mono)",
                            fontSize: 13,
                            fontWeight: 500,
                            color: checked
                              ? "var(--tech-blue)"
                              : "var(--tech-text)",
                            lineHeight: "20px",
                          }}
                        >
                          {u.username || u.id}
                        </span>
                        {phone && (
                          <span
                            style={{
                              fontFamily: "var(--tech-mono)",
                              fontSize: 12,
                              color: "var(--tech-text-dim)",
                              lineHeight: "20px",
                            }}
                          >
                            {phone}
                          </span>
                        )}
                        <span
                          style={{
                            fontFamily: "var(--tech-mono)",
                            fontSize: 11,
                            color: "var(--tech-text-faint)",
                            lineHeight: "20px",
                          }}
                        >
                          #{u.id}
                        </span>
                      </div>
                    );
                  })}
                </Space>
              </div>

              <div style={{ textAlign: "right" }}>
                <Button
                  type="primary"
                  size="large"
                  disabled={selectedIds.length === 0}
                  onClick={handleManualConfirm}
                >
                  确认选择下一步
                </Button>
              </div>
            </>
          )}
        </Space>
      )}
    </Spin>
  );
};

export default Step2PersonalList;