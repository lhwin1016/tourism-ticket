import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Form,
  Input,
  Space,
  Spin,
  Typography,
  message,
} from "antd";
import {
  KeyOutlined,
  MobileOutlined,
  SafetyOutlined,
} from "@ant-design/icons";
import axios from "axios";
import { useCookies } from "../context/CookieContext";

const { Title, Text } = Typography;

const RANDOM_IMG_PATH = "/hdggwh-os/sys/randomImage";
const SEND_SMS_PATH = "/hdggwh-os/content/member/senMessage/_PUB";
const SUBMIT_PATH = "/Member/Regist/index/submit/true/type/fast";

const newCheckKey = () =>
  `${Date.now()}${Math.floor(Math.random() * 1000)}`;

// 登录表单 — 模拟 hdxgw 的短信验证码登录流程
// 三步:
//  1. GET  /hdggwh-os/sys/randomImage/{checkKey} 拿图形验证码(base64)
//  2. POST /hdggwh-os/content/member/senMessage/_PUB 发短信验证码
//  3. POST /Member/Regist/index/submit/true/type/fast 提交登录
// 成功后从 document.cookie 拿 Set-Cookie,同步到 CookieContext + localStorage
const PhoneLoginPanel = ({ onLoginComplete }) => {
  const [phone, setPhone] = useState("");
  const [captchaImg, setCaptchaImg] = useState("");
  const [captchaCode, setCaptchaCode] = useState("");
  const [checkKey, setCheckKey] = useState(() => newCheckKey());
  const [smsCode, setSmsCode] = useState("");
  const [smsSent, setSmsSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  // 后端返回的 "短信验证码 5 分钟有效" 等提示,放到 SMS 输入框下方 Alert 里高亮显示
  const [smsNotice, setSmsNotice] = useState("");
  // smsNotice 的样式类型:warning(5分钟有效,常驻直到用户输入) / success(发送成功,3s 后消失)
  const [smsNoticeType, setSmsNoticeType] = useState("warning");
  // 自动消失的定时器 id,组件卸载或新通知覆盖前要清掉
  const smsNoticeTimerRef = useRef(null);
  // "请输入短信验证码" 等登录校验提示,放到 SMS 输入框下方常驻,3s 后消失
  const [smsCodeNotice, setSmsCodeNotice] = useState("");
  const smsCodeNoticeTimerRef = useRef(null);
  // "请输入图形验证码" 等前端校验提示,放到 captcha 输入框下方常驻
  const [captchaNotice, setCaptchaNotice] = useState("");
  // "请输入有效的手机号" 放到手机号输入框下方常驻
  const [phoneNotice, setPhoneNotice] = useState("");
  const { setCookies } = useCookies();
  const cooldownTimerRef = useRef(null);
  const smsInputRef = useRef(null);

  useEffect(() => {
    return () => {
      if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
      if (smsNoticeTimerRef.current) clearTimeout(smsNoticeTimerRef.current);
      if (smsCodeNoticeTimerRef.current) clearTimeout(smsCodeNoticeTimerRef.current);
    };
  }, []);

  // 短信验证码输入框刚出现时自动聚焦,方便直接输入
  useEffect(() => {
    if (smsSent) {
      // 异步等 Input 挂载完再 focus
      const t = setTimeout(() => {
        smsInputRef.current?.focus?.();
      }, 50);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [smsSent]);

  const loadCaptcha = useCallback(async () => {
    try {
      const key = newCheckKey();
      setCheckKey(key);
      setCaptchaCode("");
      const resp = await axios.get(`${RANDOM_IMG_PATH}/${key}`, {
        withCredentials: true,
      });
      const data = resp?.data ?? resp;
      const result = data?.result;
      if (typeof result === "string" && /^data:image\//i.test(result)) {
        setCaptchaImg(result);
      } else {
        message.warning("获取验证码失败");
      }
    } catch (e) {
      message.warning("获取验证码失败:" + (e?.message || ""));
    }
  }, []);

  useEffect(() => {
    loadCaptcha();
  }, [loadCaptcha]);

  const startCooldown = useCallback((seconds = 60) => {
    setCooldown(seconds);
    if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
    cooldownTimerRef.current = setInterval(() => {
      setCooldown((c) => {
        if (c <= 1) {
          if (cooldownTimerRef.current) clearInterval(cooldownTimerRef.current);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  }, []);

  const handleSend = useCallback(async () => {
    setError("");
    if (!/^1\d{10}$/.test(phone)) {
      setPhoneNotice("请输入有效的手机号");
      return;
    }
    setPhoneNotice("");
    if (!captchaCode) {
      setCaptchaNotice("请输入图形验证码");
      return;
    }
    setCaptchaNotice("");
    setSending(true);
    try {
      const resp = await axios.post(
        SEND_SMS_PATH,
        { phone, code: captchaCode, checkKey },
        {
          headers: { "Content-Type": "application/json" },
          withCredentials: true,
        },
      );
      const data = resp?.data ?? resp;
      const msg = String(data?.message || data?.result || "");
      // 后端返回 "短信验证码 5 分钟有效" 类文案,说明旧的验证码仍在有效期,
      // 不需要重新发,直接把短信输入框放出来,让用户直接填旧的即可
      const stillValid = /5\s*分钟有效/.test(msg);
      const ok =
        data?.success === true || data?.code === 200 || stillValid;
      if (ok) {
        if (stillValid) {
          // 5 分钟有效:warning Alert,3 秒后自动消失
          // 统一文案,不再透传后端 msg
          if (smsNoticeTimerRef.current) clearTimeout(smsNoticeTimerRef.current);
          setSmsNoticeType("warning");
          setSmsNotice("已发短信验证码,5分钟内有效,请勿重新获取");
          smsNoticeTimerRef.current = setTimeout(() => {
            setSmsNotice("");
            smsNoticeTimerRef.current = null;
          }, 3000);
        } else {
          // 验证码已发送:success Alert,3 秒后自动消失
          if (smsNoticeTimerRef.current) clearTimeout(smsNoticeTimerRef.current);
          setSmsNoticeType("success");
          setSmsNotice(msg || "短信验证码已发送,请您注意查收");
          smsNoticeTimerRef.current = setTimeout(() => {
            setSmsNotice("");
            smsNoticeTimerRef.current = null;
          }, 3000);
        }
        setSmsSent(true);
        startCooldown(60);
      } else {
        if (smsNoticeTimerRef.current) clearTimeout(smsNoticeTimerRef.current);
        smsNoticeTimerRef.current = null;
        setSmsNotice("");
        setSmsNoticeType("warning");
        // 服务端返回的若是图形验证码相关错误,放到 captcha 输入框下方,让用户看清在哪改
        if (msg && /验证码/.test(msg)) {
          setCaptchaNotice(msg);
        } else {
          message.error(msg || "发送失败");
        }
        await loadCaptcha();
      }
    } catch (e) {
      message.error("发送失败:" + (e?.message || ""));
      await loadCaptcha();
    } finally {
      setSending(false);
    }
  }, [phone, captchaCode, checkKey, loadCaptcha, startCooldown]);

  const handleLogin = useCallback(async () => {
    setError("");
    if (!/^1\d{10}$/.test(phone)) {
      setPhoneNotice("请输入有效的手机号");
      return;
    }
    setPhoneNotice("");
    if (!smsCode || smsCode.length < 4) {
      setSmsCodeNotice("请输入短信验证码");
      if (smsCodeNoticeTimerRef.current) clearTimeout(smsCodeNoticeTimerRef.current);
      smsCodeNoticeTimerRef.current = setTimeout(() => {
        setSmsCodeNotice("");
        smsCodeNoticeTimerRef.current = null;
      }, 3000);
      return;
    }
    setSmsCodeNotice("");
    setSubmitting(true);
    try {
      const formBody = new URLSearchParams({
        forward: "",
        mobile: phone,
        fastcode: smsCode,
        isread: "1",
      }).toString();

      // 不自动跟 redirect — 先看响应体判断是否登录成功
      const resp = await axios.post(SUBMIT_PATH, formBody, {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        withCredentials: true,
        maxRedirects: 0,
        validateStatus: (s) => s >= 200 && s < 400,
      });

      const data = resp?.data ?? resp;
      // eslint-disable-next-line no-console
      console.log("[PhoneLogin] submit:", resp.status, data);

      const ok =
        data?.status === "1" ||
        data?.status === 1 ||
        data?.success === true ||
        (typeof data?.msg === "string" && /登录成功/.test(data.msg));

      if (!ok) {
        setError(
          data?.msg || data?.message || `登录失败 (HTTP ${resp.status})`,
        );
        setSubmitting(false);
        return;
      }

      // 抓取浏览器已种下的 cookie(proxy 已剥掉 Domain/Secure/HttpOnly/SameSite)
      const cookies = document.cookie;
      if (!cookies) {
        setError("登录响应成功但浏览器未收到 cookie");
        setSubmitting(false);
        return;
      }

      // 持久化 + 通知 CookieContext
      try {
        localStorage.setItem("ticket_cookies", cookies);
      } catch {
        /* ignore */
      }
      try {
        setCookies(cookies);
      } catch {
        /* ignore */
      }
      message.success("登录成功");

      // 跟一下 auto_url 把可能的额外 cookie 也同步
      let autoUrl = data?.auto_url;
      if (autoUrl) {
        const relative = String(autoUrl).replace(
          /^https?:\/\/hdwlszpt\.bjhddsj\.cn/i,
          "",
        );
        try {
          await axios.get(relative, {
            withCredentials: true,
            maxRedirects: 0,
            validateStatus: () => true,
          });
        } catch {
          /* ignore */
        }
      }

      // 重新读一次 document.cookie,把 auto_url 派发的额外 cookie 也同步
      const updated = document.cookie;
      if (updated && updated !== cookies) {
        try {
          localStorage.setItem("ticket_cookies", updated);
        } catch {
          /* ignore */
        }
        try {
          setCookies(updated);
        } catch {
          /* ignore */
        }
      }

      onLoginComplete?.();
    } catch (e) {
      setError(e?.message || "登录失败");
    } finally {
      setSubmitting(false);
    }
  }, [phone, smsCode, setCookies, onLoginComplete]);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2000,
        background: "var(--tech-bg)",
        display: "flex",
        flexDirection: "column",
        overflow: "auto",
      }}
    >
      <div
        style={{
          padding: "12px 20px",
          borderBottom: "1px solid var(--tech-line)",
          background: "var(--tech-bg-soft)",
          flexShrink: 0,
        }}
      >
        <Space
          style={{ width: "100%", justifyContent: "space-between" }}
          align="center"
        >
          <Space size={8} align="center">
            <span
              style={{
                color: "var(--tech-orange, #fa8c16)",
                fontWeight: 600,
              }}
            >
              未登录
            </span>
            <Text type="secondary">请完成手机号短信登录</Text>
          </Space>
        </Space>
      </div>

      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 420,
            background: "var(--tech-bg-soft, #fff)",
            padding: 32,
            borderRadius: 8,
            border: "1px solid var(--tech-line)",
          }}
        >
          <Title
            level={3}
            style={{
              marginTop: 0,
              marginBottom: 24,
              textAlign: "center",
              color: "var(--tech-text, #111827)",
              fontWeight: 600,
              letterSpacing: 1,
            }}
          >
            手机号登录
          </Title>

          {error && (
            <Alert
              type="error"
              showIcon
              message={error}
              style={{ marginBottom: 16 }}
            />
          )}

          <Alert
            type="info"
            showIcon
            message="请使用【海淀文化数字平台】注册账号进行登录"
            style={{ marginBottom: 16 }}
          />

          <Form layout="vertical" size="large">
            <Form.Item
              label="手机号"
              validateStatus={phoneNotice ? "error" : undefined}
              help={phoneNotice || undefined}
            >
              <Input
                prefix={<MobileOutlined />}
                placeholder="请输入手机号"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value.replace(/\D/g, ""));
                  if (phoneNotice) setPhoneNotice("");
                }}
                maxLength={11}
                disabled={smsSent}
              />
            </Form.Item>

            <Form.Item label="图形验证码">
              <Space.Compact style={{ width: "100%" }}>
                <Input
                  prefix={<SafetyOutlined />}
                  placeholder="图形验证码"
                  value={captchaCode}
                  onChange={(e) => {
                    setCaptchaCode(e.target.value);
                    if (captchaNotice) setCaptchaNotice("");
                  }}
                  maxLength={6}
                  style={{ width: "calc(100% - 110px)" }}
                />
                <div
                  onClick={loadCaptcha}
                  style={{
                    width: 110,
                    height: 40, // 跟 size="large" 的 Input 同高,Space.Compact 才会贴齐
                    border: "1px solid var(--tech-line)",
                    borderLeft: 0,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: "#fafafa",
                    overflow: "hidden",
                  }}
                  title="点击刷新"
                >
                  {captchaImg ? (
                    <img
                      src={captchaImg}
                      alt="captcha"
                      style={{ height: "100%", maxWidth: "100%" }}
                    />
                  ) : (
                    <Spin size="small" />
                  )}
                </div>
              </Space.Compact>
              {captchaNotice && (
                <div
                  style={{
                    marginTop: 6,
                    color: "#ff4d4f",
                    fontSize: 12,
                    lineHeight: 1.4,
                  }}
                >
                  {captchaNotice}
                </div>
              )}
            </Form.Item>

            {!smsSent ? (
              <Form.Item>
                <Button
                  type="primary"
                  block
                  loading={sending}
                  onClick={handleSend}
                  disabled={cooldown > 0}
                >
                  {cooldown > 0
                    ? `${cooldown}s 后重新获取`
                    : "获取短信验证码"}
                </Button>
              </Form.Item>
            ) : (
              <>
                <Form.Item
                  label="短信验证码"
                  validateStatus={smsCodeNotice ? "error" : undefined}
                  help={smsCodeNotice || undefined}
                >
                  <Input
                    ref={smsInputRef}
                    prefix={<KeyOutlined />}
                    placeholder="短信验证码"
                    value={smsCode}
                    onChange={(e) => {
                      setSmsCode(e.target.value.replace(/\D/g, ""));
                      if (smsCodeNotice) {
                        setSmsCodeNotice("");
                        if (smsCodeNoticeTimerRef.current) {
                          clearTimeout(smsCodeNoticeTimerRef.current);
                          smsCodeNoticeTimerRef.current = null;
                        }
                      }
                      if (smsNotice) setSmsNotice("");
                    }}
                    maxLength={6}
                  />
                </Form.Item>

                {smsNotice && (
                  <Alert
                    type={smsNoticeType}
                    showIcon
                    message={smsNotice}
                    style={{ marginBottom: 16 }}
                  />
                )}

                <Form.Item>
                  <Button
                    type="primary"
                    block
                    loading={submitting}
                    onClick={handleLogin}
                  >
                    登录
                  </Button>
                </Form.Item>

                <div style={{ textAlign: "center", marginTop: -8 }}>
                  <Button
                    type="link"
                    size="small"
                    onClick={() => {
                      setSmsSent(false);
                      setSmsCode("");
                      setSmsNotice("");
                      loadCaptcha();
                    }}
                  >
                    重新获取验证码
                  </Button>
                </div>
              </>
            )}
          </Form>

          <div
            style={{
              marginTop: 16,
              fontSize: 12,
              color: "var(--tech-text-secondary)",
              textAlign: "center",
            }}
          >
            <Text type="secondary" style={{ fontSize: 12 }}>
              登录即表示同意相关服务条款
            </Text>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PhoneLoginPanel;