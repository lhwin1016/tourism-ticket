import React, { useEffect, useState } from "react";
import { Button, Modal, Popconfirm, Space, Tag, Tooltip, Typography } from "antd";
import {
  CloseCircleOutlined,
  EditOutlined,
  LoginOutlined,
  ReloadOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { useCookies } from "../context/CookieContext";

const { Text } = Typography;

const countDocumentCookies = () => {
  if (typeof document === "undefined") return 0;
  return document.cookie
    .split(/;\s*/)
    .map((s) => s.trim())
    .filter(Boolean).length;
};

const Field = ({ label, children }) => (
  <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
    <Text type="secondary" style={{ fontSize: 12, minWidth: 84 }}>
      {label}
    </Text>
    <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
  </div>
);

const LoginStatusBadge = ({ onEdit }) => {
  const {
    cookies,
    hasCookies,
    userInfo,
    userInfoLoading,
    userInfoError,
    userInfoRaw,
    refreshUserInfo,
    clearCookies,
  } = useCookies();
  const [modalOpen, setModalOpen] = useState(false);
  const [docCookieCount, setDocCookieCount] = useState(0);

  useEffect(() => {
    setDocCookieCount(countDocumentCookies());
  }, [cookies]);

  const username = userInfo?.username || "";
  const mobile = userInfo?.mobile || "";
  const hasUserInfo = !!(username || mobile);

  const handleClick = () => {
    if (!hasCookies) {
      onEdit?.();
      return;
    }
    setModalOpen(true);
  };

  return (
    <>
      <Tooltip
        title={hasCookies ? "查看登录信息" : "未配置 cookies，点击设置"}
      >
        <Button
          size="small"
          icon={<UserOutlined />}
          onClick={handleClick}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            height: 28,
          }}
        >
          {hasCookies && hasUserInfo ? (
            <span style={{ display: "inline-flex", gap: 6, alignItems: "baseline" }}>
              <span style={{ fontWeight: 500, fontSize: 12, fontFamily: "var(--tech-mono)" }}>
                {username || "(无名称)"}
              </span>
              <span style={{ color: "var(--tech-text-dim)", fontSize: 12, fontFamily: "var(--tech-mono)" }}>
                {mobile || "(无手机号)"}
              </span>
            </span>
          ) : hasCookies ? (
            <Tag color="orange" style={{ margin: 0, fontSize: 11 }}>
              未取到用户信息
            </Tag>
          ) : (
            <span style={{ fontSize: 12, color: "var(--tech-text-dim)" }}>
              未配置 cookies
            </span>
          )}
        </Button>
      </Tooltip>

      <Modal
        title={
          <Space>
            <UserOutlined />
            <span>登录信息</span>
          </Space>
        }
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        footer={[
          <Popconfirm
            key="force"
            title="清除 cookies 并跳到登录页?"
            description="已激活的授权码不受影响,只是重新走一遍 hdwlszpt 登录。"
            okText="强制重新登录"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => {
              clearCookies();
              setModalOpen(false);
              // reload 让 LoginRedirect 重新校验 → 看到没 cookie → 显示 iframe 登录页
              setTimeout(() => window.location.reload(), 50);
            }}
          >
            <Button danger icon={<LoginOutlined />}>
              强制重新登录
            </Button>
          </Popconfirm>,
          <Button
            key="clear"
            icon={<CloseCircleOutlined />}
            onClick={() => {
              clearCookies();
              setModalOpen(false);
            }}
          >
            清除
          </Button>,
          <Button
            key="edit"
            icon={<EditOutlined />}
            onClick={() => {
              setModalOpen(false);
              onEdit?.();
            }}
          >
            设置 Cookies
          </Button>,
          <Button
            key="refresh"
            icon={<ReloadOutlined />}
            loading={userInfoLoading}
            onClick={refreshUserInfo}
          >
            重新检测
          </Button>,
          <Button
            key="close"
            type="primary"
            onClick={() => setModalOpen(false)}
          >
            关闭
          </Button>,
        ]}
        width={600}
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          {userInfoError && (
            <Text type="warning" style={{ fontSize: 12 }}>
              {userInfoError}
            </Text>
          )}

          <Field label="用户名">
            <Text strong style={{ fontFamily: "var(--tech-mono)" }}>
              {username || <Text type="secondary">未取到</Text>}
            </Text>
          </Field>
          <Field label="手机号">
            <Text style={{ fontFamily: "var(--tech-mono)" }}>
              {mobile || <Text type="secondary">未取到</Text>}
            </Text>
          </Field>
          <Field label="已生效 cookie 数">
            <Text strong>{docCookieCount}</Text>
          </Field>
          <Field label="Cookies">
            <pre
              className="tech-json"
              style={{
                maxHeight: 160,
                overflow: "auto",
                margin: 0,
                fontSize: 12,
                padding: 8,
                background: "var(--tech-bg-soft)",
                border: "1px solid var(--tech-line)",
                borderRadius: 3,
                wordBreak: "break-all",
                whiteSpace: "pre-wrap",
              }}
            >
              {cookies || "(空)"}
            </pre>
          </Field>
          {userInfoRaw && (
            <Field label="checkLogin 响应">
              <pre
                className="tech-json"
                style={{
                  maxHeight: 200,
                  overflow: "auto",
                  margin: 0,
                  fontSize: 12,
                  padding: 8,
                  background: "var(--tech-bg-soft)",
                  border: "1px solid var(--tech-line)",
                  borderRadius: 3,
                }}
              >
                {JSON.stringify(userInfoRaw, null, 2)}
              </pre>
            </Field>
          )}
        </Space>
      </Modal>
    </>
  );
};

export default LoginStatusBadge;
