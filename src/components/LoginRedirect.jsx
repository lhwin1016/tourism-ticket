import React, { useEffect, useState } from "react";
import { Space, Spin, Typography } from "antd";
import { useCookies } from "../context/CookieContext";
import PhoneLoginPanel from "./PhoneLoginPanel";

const { Text } = Typography;

// LoginRedirect 现在只做一件事:根据 CookieContext 的 hasCookies 状态,
// 在「已登录 → children」和「未登录 → PhoneLoginPanel」之间切换。
// PhoneLoginPanel 负责跑完整的三步短信登录流程,登录成功后 setCookies
// → CookieContext 更新 hasCookies → 下面的 useEffect 切到 loggedIn。
const LoginRedirect = ({
  children,
  forceReLogin = false,
  onReLoginComplete,
}) => {
  // 初始 phase:localStorage 已有 cookies → 直接 loggedIn,避免一闪 loading
  const [phase, setPhase] = useState(() => {
    if (typeof window === "undefined") return "checking";
    try {
      return localStorage.getItem("ticket_cookies") ? "loggedIn" : "checking";
    } catch {
      return "checking";
    }
  });
  const { hasCookies } = useCookies();

  // phase 由 hasCookies / forceReLogin 驱动
  useEffect(() => {
    if (forceReLogin) {
      setPhase("needLogin");
      return;
    }
    setPhase(hasCookies ? "loggedIn" : "needLogin");
  }, [hasCookies, forceReLogin]);

  if (phase === "checking") {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--tech-bg)",
        }}
      >
        <Space direction="vertical" align="center">
          <Spin size="large" />
          <Text type="secondary">校验登录状态中…</Text>
        </Space>
      </div>
    );
  }

  if (phase === "loggedIn") {
    // hasCookies 还没跟上的极短过渡窗口:显示过渡提示,不渲染 children 避免无 cookies 的请求
    if (!hasCookies) {
      return (
        <div
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "var(--tech-bg)",
          }}
        >
          <Space direction="vertical" align="center">
            <Text>登录成功,正在进入…</Text>
          </Space>
        </div>
      );
    }
    return children;
  }

  return <PhoneLoginPanel onLoginComplete={onReLoginComplete} />;
};

export default LoginRedirect;