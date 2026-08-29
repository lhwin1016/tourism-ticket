import React, { useEffect, useState } from "react";
import { Button, Input, Modal, Space, Typography, message } from "antd";
import { ThunderboltOutlined } from "@ant-design/icons";
import { useCookies } from "../context/CookieContext";
import { DEFAULT_COOKIES } from "../config/defaults";
import {
  fetchCookiesViaExtension,
  isExtensionHelperPresent,
  waitForExtensionHelper,
} from "../utils/cookieFetcher";

const { Text } = Typography;

const CookiesDialog = ({ open, mode, onClose }) => {
  const { cookies, setCookies, clearCookies } = useCookies();
  const [draft, setDraft] = useState("");
  const [helperReady, setHelperReady] = useState(false);
  const [fetching, setFetching] = useState(false);

  // Electron 生产模式下不渲染「扩展自动获取」入口(cookie 由 app 内登录流程直接写入)
  // 仅 dev 浏览器调试场景下保留,方便在 localhost:3000 直接拿 cookie
  const isElectron =
    typeof window !== "undefined" && window.electronEnv?.isElectron === true;

  // 弹窗打开时按模式预填
  useEffect(() => {
    if (!open) return;
    if (mode === "self") {
      setDraft(DEFAULT_COOKIES);
    } else {
      setDraft(cookies || "");
    }
  }, [open, mode, cookies]);

  // 检测扩展(仅 dev 浏览器模式有意义;Electron 下跳过)
  useEffect(() => {
    if (!open) return;
    if (isElectron) {
      setHelperReady(false);
      return;
    }
    let cancelled = false;
    (async () => {
      const ready = await waitForExtensionHelper(2000);
      if (!cancelled) {
        setHelperReady(ready || isExtensionHelperPresent());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, isElectron]);

  const handleSave = () => {
    if (!draft.trim()) {
      message.warning("请输入 cookies");
      return;
    }
    setCookies(draft.trim());
    message.success("已保存 cookies");
    onClose?.();
  };

  const handleClear = () => {
    setDraft("");
    clearCookies();
    message.info("已清空 cookies");
  };

  const handleAutoFetch = async () => {
    setFetching(true);
    try {
      const resp = await fetchCookiesViaExtension({ includeHttpOnly: true });
      if (!resp?.success) {
        let msg = resp?.error || "获取失败";
        if (resp?.hint) msg = `${msg} — ${resp.hint}`;
        message.error(msg);
        return;
      }
      if (!resp.cookies) {
        message.error(
          "扩展返回了空 cookie，请确认已在 hdwlszpt.bjhddsj.cn 登录后再试",
        );
        return;
      }
      setDraft(resp.cookies);
      message.success("已自动获取 cookies");
    } catch (err) {
      message.error(err?.message || "未知错误");
    } finally {
      setFetching(false);
    }
  };

  return (
    <Modal
      title={
        <Space>
          <span style={{ fontFamily: "var(--tech-mono)", letterSpacing: 1.5 }}>
            {" "}
            AUTH · COOKIES
          </span>
        </Space>
      }
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="clear" danger onClick={handleClear}>
          清空
        </Button>,
        <Button key="cancel" onClick={onClose}>
          取消
        </Button>,
        <Button key="save" type="primary" onClick={handleSave}>
          保存
        </Button>,
      ]}
      width={680}
      destroyOnClose
    >
      <Space direction="vertical" style={{ width: "100%" }} size={12}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          {mode === "self"
            ? " 默认 cookies 已自动填入，可直接保存或修改后保存。"
            : isElectron
              ? " 当前为桌面客户端模式，正常使用无需粘贴 cookie（登录流程会在 app 内完成）。仅在调试接口时手动填写。"
              : " 请从浏览器复制完整 cookies 字符串（含 PHPSESSID、X-Access-Token 等）后粘贴到下方。"}
        </Text>
        <Input.TextArea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="PHPSESSID=xxxxx; X-Access-Token=xxxxx; ..."
          autoSize={{ minRows: 4, maxRows: 8 }}
        />
        {/* 扩展自动获取入口仅在 dev 浏览器模式展示;Electron 生产模式下完全隐藏 */}
        {!isElectron && (
          <Space wrap>
            <div
              style={{
                display: "inline-flex",
                alignItems: "stretch",
                border: "1px solid var(--tech-line)",
                borderRadius: 4,
                overflow: "hidden",
                background: "#ffffff",
              }}
            >
              <Button
                icon={<ThunderboltOutlined />}
                type={helperReady ? "primary" : "default"}
                loading={fetching}
                onClick={handleAutoFetch}
                style={{
                  border: "none",
                  borderRadius: 0,
                  boxShadow: "none",
                  height: 32,
                }}
              >
                从浏览器扩展自动获取
              </Button>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "0 12px",
                  fontSize: 12,
                  fontFamily: "var(--tech-mono)",
                  background: helperReady
                    ? "rgba(82, 196, 26, 0.08)"
                    : "var(--tech-bg-soft)",
                  color: helperReady ? "#389e0d" : "var(--tech-text-dim)",
                  borderLeft: "1px solid var(--tech-line)",
                  lineHeight: 1,
                }}
              >
                {helperReady
                  ? "扩展已就绪 · ONLINE"
                  : "扩展未检测到 · OFFLINE"}
              </div>
            </div>
          </Space>
        )}
      </Space>
    </Modal>
  );
};

export default CookiesDialog;
