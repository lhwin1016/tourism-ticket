import React, { useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Input,
  Space,
  Tag,
  Typography,
  message,
} from "antd";
import {
  CheckCircleOutlined,
  KeyOutlined,
  SafetyOutlined,
  SwapOutlined,
} from "@ant-design/icons";
import { activateLicense, clearActiveLicense } from "../utils/licenseValidator";
import { useCookies } from "../context/CookieContext";

const { Text, Title } = Typography;

const LicenseGate = ({ license, onActivated, children }) => {
  const codeInputRef = useRef(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [showSwitch, setShowSwitch] = useState(false);
  const { hasCookies } = useCookies();

  const handleSubmit = async () => {
    setError("");
    if (!code.trim()) {
      setError("请输入授权码");
      return;
    }
    setSubmitting(true);
    try {
      const result = await activateLicense(code);
      if (!result.ok) {
        setError(result.reason || "授权失败");
        return;
      }
      message.success(`授权已激活 · ${result.license.label}`);
      setCode("");
      onActivated?.(result.license);
    } catch (e) {
      setError(e?.message || "激活过程出错");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitch = () => {
    clearActiveLicense();
    setShowSwitch(false);
    setCode("");
    setError("");
    onActivated?.(null);
  };

  // 渲染功能标签
  const renderFeatureTags = (lic) => {
    const tags = [];
    if (lic.mode === "self") tags.push(<Tag key="m" color="blue">自用模式</Tag>);
    else tags.push(<Tag key="m">他用模式</Tag>);
    if (lic.prePickPersons) tags.push(<Tag key="pp" color="cyan">提前选人</Tag>);
    if (lic.autoSubmit) tags.push(<Tag key="au" color="cyan">自动提交</Tag>);
    return tags;
  };

  // 已激活状态：可选择切换 / 进入应用
  if (license && !showSwitch) {
    const remainingDays = (() => {
      if (!license.expiresAt) return null;
      const d = Math.ceil(
        (new Date(license.expiresAt) - new Date()) / (24 * 60 * 60 * 1000),
      );
      return d;
    })();
    const expiringSoon =
      remainingDays !== null && remainingDays <= 7 && remainingDays >= 0;

    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          background: "var(--tech-bg)",
        }}
      >
        <div style={{ width: "100%", maxWidth: 480 }}>
          <Card style={{ padding: 8 }}>
            <div style={{ textAlign: "center", marginBottom: 16 }}>
              <SafetyOutlined
                style={{ fontSize: 32, color: "var(--tech-green)" }}
              />
            </div>
            <h2
              style={{ margin: "0 0 4px", fontSize: 18, textAlign: "center" }}
            >
              已激活授权
            </h2>
            <Text
              type="secondary"
              style={{
                display: "block",
                textAlign: "center",
                marginBottom: 16,
              }}
            >
              {license.label}
            </Text>
            <div style={{ marginBottom: 16, textAlign: "center" }}>
              <Space size={6} wrap style={{ justifyContent: "center" }}>
                {renderFeatureTags(license)}
              </Space>
            </div>
            <div style={{ marginBottom: 16 }}>
              <Space direction="vertical" size={8} style={{ width: "100%" }}>
                {license.expiresAt && (
                  <div>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      到期日：
                    </Text>
                    <Tag
                      color={expiringSoon ? "orange" : "blue"}
                      style={{ marginLeft: 4 }}
                    >
                      {license.expiresAt}
                      {remainingDays !== null &&
                        remainingDays >= 0 &&
                        ` (剩 ${remainingDays} 天)`}
                    </Tag>
                  </div>
                )}
                {license.maxDevices && (
                  <div>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      设备数上限：
                    </Text>
                    <Text style={{ fontSize: 12, marginLeft: 4 }}>
                      {license.maxDevices}
                    </Text>
                  </div>
                )}
                <div>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    授权码：
                  </Text>
                  <Text code style={{ fontSize: 11, marginLeft: 4, wordBreak: "break-all" }}>
                    {license.code}
                  </Text>
                </div>
              </Space>
            </div>
            <Space direction="vertical" style={{ width: "100%" }}>
              <Button
                type="primary"
                size="large"
                block
                icon={<CheckCircleOutlined />}
                onClick={() => onActivated?.(license)}
              >
                进入系统
              </Button>
              <Button
                type="text"
                size="small"
                icon={<SwapOutlined />}
                onClick={() => setShowSwitch(true)}
              >
                切换其他授权码
              </Button>
            </Space>
          </Card>
        </div>
      </div>
    );
  }

  // 激活输入页（首次 / 切换）
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        background: "var(--tech-bg)",
      }}
    >
      <div style={{ width: "100%", maxWidth: 480 }}>
        <Card>
          <div style={{ textAlign: "center", marginBottom: 16 }}>
            <KeyOutlined style={{ fontSize: 32, color: "var(--tech-cyan)" }} />
          </div>
          <h2 style={{ margin: "0 0 16px", fontSize: 18, textAlign: "center" }}>
            请输入授权码
          </h2>

          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Input
              size="large"
              placeholder="WV1.<payload>.<signature> 或 24 位字母数字管理员码"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setError("");
              }}
              onPressEnter={handleSubmit}
              onFocus={(e) => e.target.select()}
              allowClear
              ref={codeInputRef}
              suffix={
                code ? (
                  <span
                    onClick={() => codeInputRef.current?.focus()}
                    style={{
                      color: "var(--tech-cyan)",
                      fontSize: 12,
                      userSelect: "none",
                      cursor: "pointer",
                    }}
                  >
                    全选
                  </span>
                ) : null
              }
            />

            {error && <Alert type="error" showIcon message={error} />}

            <Button
              type="primary"
              size="large"
              block
              loading={submitting}
              onClick={handleSubmit}
            >
              激活授权
            </Button>

            {license && (
              <Button
                type="text"
                size="small"
                icon={<SwapOutlined />}
                onClick={() => {
                  setShowSwitch(false);
                  setCode("");
                  setError("");
                }}
              >
                返回当前授权
              </Button>
            )}

            <Alert
              type="warning"
              showIcon
              message={
                <Space direction="vertical" size={2}>
                  <span>没有授权码？请向管理员索取。授权码区分大小写,请准确输入。</span>
                  <span style={{ color: "var(--tech-text-secondary)" }}>
                    管理员授权码为 24 位字母数字混合(无固定前缀),仅供开发者本地自用,不会绑定手机号。
                  </span>
                  {!hasCookies && (
                    <span style={{ color: "var(--tech-orange, #fa8c16)" }}>
                      当前尚未登录,激活授权后还需要在顶部粘贴 Cookie 或扫码登录才能使用抢票功能。
                    </span>
                  )}
                </Space>
              }
            />
          </Space>
        </Card>
      </div>
    </div>
  );
};

export default LicenseGate;