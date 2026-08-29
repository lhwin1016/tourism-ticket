import React, { useState } from "react";
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
  message,
} from "antd";
import {
  CopyOutlined,
  DownloadOutlined,
  KeyOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import {
  buildLicensePayload,
  signLicenseCode,
  verifyLicenseCode,
  toLicenseView,
} from "../utils/licenseCode";

const { Text, Paragraph } = Typography;

// 把 codes 数组下载为文件
const downloadText = (filename, text, mime = "text/plain") => {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

const LicenseStudio = () => {
  const [mode, setMode] = useState("other");
  const [days, setDays] = useState(30);
  const [count, setCount] = useState(5);
  const [prePickPersons, setPrePickPersons] = useState(true);
  const [autoSubmit, setAutoSubmit] = useState(true);
  const [farmPoints, setFarmPoints] = useState(false);
  const [bulkRefund, setBulkRefund] = useState(false);
  const [labelPrefix, setLabelPrefix] = useState("VIP");
  const [generating, setGenerating] = useState(false);
  const [batch, setBatch] = useState([]); // [{ code, label, exp, error }]

  const handleGenerate = async () => {
    if (!Number.isFinite(count) || count <= 0) {
      message.error("生成数量需大于 0");
      return;
    }
    if (!Number.isFinite(days) || days <= 0) {
      message.error("有效期需大于 0 天");
      return;
    }
    setGenerating(true);
    const results = [];
    try {
      for (let i = 0; i < count; i++) {
        const seq = String(i + 1).padStart(3, "0");
        const label = labelPrefix
          ? `${labelPrefix}-${seq}`
          : `授权-${seq}`;
        const payload = buildLicensePayload({
          mode,
          prePickPersons,
          autoSubmit,
          farmPoints,
          bulkRefund,
          days,
          maxDevices: 1,
          label,
        });
        const code = await signLicenseCode(payload);
        // 自检:立刻校验一遍,失败就把 error 字段填上
        const verified = await verifyLicenseCode(code);
        const item = {
          seq: i + 1,
          label,
          exp: payload.exp,
          mode: payload.mode,
          prePickPersons: payload.prePickPersons,
          autoSubmit: payload.autoSubmit,
          farmPoints: payload.farmPoints,
          bulkRefund: payload.bulkRefund,
          code,
          error: verified.ok ? "" : (verified.reason || "签名校验失败"),
        };
        results.push(item);
      }
      setBatch(results);
      const failed = results.filter((r) => r.error).length;
      if (failed === 0) {
        message.success(`已生成 ${results.length} 个授权码`);
      } else {
        message.warning(`生成 ${results.length} 个,其中 ${failed} 个校验失败`);
      }
    } catch (e) {
      message.error(`生成失败:${e?.message || "未知错误"}`);
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyAll = async () => {
    if (batch.length === 0) return;
    const text = batch.map((r) => r.code).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      message.success(`已复制 ${batch.length} 条授权码`);
    } catch {
      // 后备:临时 textarea
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        message.success(`已复制 ${batch.length} 条授权码`);
      } catch {
        message.error("复制失败,请手动选择导出");
      }
      document.body.removeChild(ta);
    }
  };

  const handleExportTxt = () => {
    if (batch.length === 0) return;
    const text = batch
      .map((r) => `${r.label}\t${r.exp}\t${r.code}`)
      .join("\n");
    const ts = new Date().toISOString().slice(0, 10);
    downloadText(`licenses-${ts}.txt`, text);
  };

  const handleExportJson = () => {
    if (batch.length === 0) return;
    const payload = batch.map((r) => ({
      label: r.label,
      exp: r.exp,
      mode: r.mode,
      prePickPersons: r.prePickPersons,
      autoSubmit: r.autoSubmit,
      farmPoints: r.farmPoints,
      bulkRefund: r.bulkRefund,
      code: r.code,
    }));
    const ts = new Date().toISOString().slice(0, 10);
    downloadText(
      `licenses-${ts}.json`,
      JSON.stringify(payload, null, 2),
      "application/json",
    );
  };

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Alert
        type="info"
        showIcon
        message={
          <span>
            授权工坊 · 此页签在管理员授权码激活后可见,生成的授权码经 HMAC-SHA256 签名,
            可直接发给付费用户粘到 LicenseGate 激活。
          </span>
        }
      />

      <Card
        title={
          <Space>
            <KeyOutlined style={{ color: "var(--tech-blue)" }} />
            <span>批量生成授权码</span>
          </Space>
        }
      >
        <Form layout="vertical">
          <Space wrap size={16} style={{ width: "100%" }} align="end">
            <Form.Item label="模式" style={{ marginBottom: 0 }}>
              <Select
                value={mode}
                onChange={setMode}
                style={{ width: 180 }}
                options={[
                  { value: "other", label: "他用模式(付费用户)" },
                  { value: "self", label: "自用模式(管理员本人)" },
                ]}
              />
            </Form.Item>

            <Form.Item label="有效期(天)" style={{ marginBottom: 0 }}>
              <InputNumber
                min={1}
                max={3650}
                value={days}
                onChange={(v) => setDays(v ?? 30)}
                style={{ width: 110 }}
              />
            </Form.Item>

            <Form.Item label="生成数量" style={{ marginBottom: 0 }}>
              <InputNumber
                min={1}
                max={500}
                value={count}
                onChange={(v) => setCount(v ?? 1)}
                style={{ width: 110 }}
              />
            </Form.Item>

            <Form.Item label="批次备注前缀" style={{ marginBottom: 0 }}>
              <Input
                value={labelPrefix}
                onChange={(e) => setLabelPrefix(e.target.value)}
                placeholder="VIP"
                allowClear
                style={{ width: 140 }}
              />
            </Form.Item>
          </Space>

          <Space wrap size={24} style={{ marginTop: 12, width: "100%" }}>
            <Space size={6} align="center">
              <Switch
                checked={prePickPersons}
                onChange={setPrePickPersons}
                size="small"
              />
              <Text style={{ fontSize: 13 }}>提前选择场次用户</Text>
            </Space>
            <Space size={6} align="center">
              <Switch
                checked={autoSubmit}
                onChange={setAutoSubmit}
                size="small"
              />
              <Text style={{ fontSize: 13 }}>自动提交</Text>
            </Space>
            <Space size={6} align="center">
              <Switch
                checked={farmPoints}
                onChange={setFarmPoints}
                size="small"
              />
              <Text style={{ fontSize: 13 }}>可刷个人积分</Text>
            </Space>
            <Space size={6} align="center">
              <Switch
                checked={bulkRefund}
                onChange={setBulkRefund}
                size="small"
              />
              <Text style={{ fontSize: 13 }}>可批量退订</Text>
            </Space>
          </Space>

          <div style={{ marginTop: 16 }}>
            <Button
              type="primary"
              icon={<ThunderboltOutlined />}
              onClick={handleGenerate}
              loading={generating}
            >
              生成 {count} 个授权码
            </Button>
          </div>
        </Form>
      </Card>

      {batch.length > 0 && (
        <Card
          title={
            <Space>
              <span>已生成 {batch.length} 个授权码</span>
              <Tag color="blue">{mode === "self" ? "自用" : "他用"}</Tag>
              {prePickPersons && <Tag color="cyan">提前选人</Tag>}
              {autoSubmit && <Tag color="cyan">自动提交</Tag>}
              {farmPoints && <Tag color="gold">可刷积分</Tag>}
              {bulkRefund && <Tag color="purple">可批量退订</Tag>}
            </Space>
          }
          extra={
            <Space>
              <Button
                size="small"
                icon={<CopyOutlined />}
                onClick={handleCopyAll}
              >
                复制全部
              </Button>
              <Button
                size="small"
                icon={<DownloadOutlined />}
                onClick={handleExportTxt}
              >
                导出 TXT
              </Button>
              <Button
                size="small"
                icon={<DownloadOutlined />}
                onClick={handleExportJson}
              >
                导出 JSON
              </Button>
            </Space>
          }
        >
          <Paragraph
            style={{ fontSize: 12, marginBottom: 12, color: "var(--tech-text)" }}
          >
            每行格式: <Text code>备注 → 到期日 → 授权码</Text>。
            直接复制 TXT 内容到发卡平台即可上架销售。
          </Paragraph>
          <div
            style={{
              maxHeight: 360,
              overflowY: "auto",
              border: "1px solid var(--tech-line)",
              borderRadius: 4,
              padding: "8px 12px",
              background: "var(--tech-bg-soft)",
              fontFamily: "var(--tech-mono)",
              fontSize: 12,
              lineHeight: 1.7,
              color: "var(--tech-text)",
            }}
          >
            {batch.map((r) => (
              <div key={r.seq} style={{ display: "flex", gap: 12 }}>
                <span
                  style={{
                    color: "var(--tech-text-dim)",
                    minWidth: 32,
                  }}
                >
                  #{String(r.seq).padStart(3, "0")}
                </span>
                <span
                  style={{
                    minWidth: 120,
                    color: "var(--tech-text)",
                    fontWeight: 500,
                  }}
                >
                  {r.label}
                </span>
                <span
                  style={{
                    minWidth: 90,
                    color: "var(--tech-blue)",
                    fontWeight: 500,
                  }}
                >
                  {r.exp}
                </span>
                <span
                  style={{
                    flex: 1,
                    wordBreak: "break-all",
                    color: "var(--tech-text)",
                  }}
                >
                  {r.code}
                </span>
                {r.error && (
                  <Tag color="red" style={{ marginLeft: 4 }}>
                    {r.error}
                  </Tag>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}
    </Space>
  );
};

export default LicenseStudio;