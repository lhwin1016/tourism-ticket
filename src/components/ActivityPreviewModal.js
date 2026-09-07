import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Alert,
  Button,
  Descriptions,
  Modal,
  Space,
  Spin,
  Tag,
  Typography,
  message,
} from "antd";
import {
  ExportOutlined,
  LeftOutlined,
  RightOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";

const { Text } = Typography;
const { Item: DescItem } = Descriptions;

// 渲染后端 HTML 字段前的轻量清洗：去掉 script/style 与 on* 事件 / javascript: 协议
const sanitizeHtml = (html) => {
  if (!html || typeof html !== "string") return "";
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "");
};

// 把 button_txt 关键词映射成颜色 Tag
const renderStatusTag = (txt) => {
  if (!txt) return null;
  let color = "default";
  if (/(进行中|进行 |进行)/.test(txt)) color = "green";
  else if (/(开始|即将|未开始|预约)/.test(txt)) color = "blue";
  else if (/(结束|已结束|完|满|截止|售罄|抢完)/.test(txt)) color = "red";
  return <Tag color={color}>{txt}</Tag>;
};

// 跨 tab 持久打开的活动详情预览 Modal —— 由 App 顶层挂载,不受 tab 切换影响
// props:
//   previewItem / previewData / previewLoading / previewError: 由 App 持有并 setState
//   onClose: 关闭弹窗
//   onPick: 「选择场次」按钮回调 → App 走场次选择流程
//   siblingItems: 可选的同级列表(用于上下活动导航,日历页签可传,热门活动可不传)
const ActivityPreviewModal = ({
  previewItem,
  previewData,
  previewLoading,
  previewError,
  open = false,
  onClose,
  onPick,
  onNavigate,
  siblingItems,
}) => {
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragStateRef = useRef({
    isDragging: false,
    startX: 0,
    startY: 0,
    baseX: 0,
    baseY: 0,
  });
  const dragHandlersRef = useRef({ move: null, up: null });
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  useEffect(() => {
    dragOffsetRef.current = dragOffset;
  }, [dragOffset]);

  // 切换活动时把拖拽偏移归零,新弹窗从默认位置出现
  useEffect(() => {
    setDragOffset({ x: 0, y: 0 });
  }, [previewItem?.contentId]);

  const cleanupDrag = () => {
    if (dragHandlersRef.current.move) {
      document.removeEventListener("mousemove", dragHandlersRef.current.move);
      dragHandlersRef.current.move = null;
    }
    if (dragHandlersRef.current.up) {
      document.removeEventListener("mouseup", dragHandlersRef.current.up);
      dragHandlersRef.current.up = null;
    }
  };

  // 头部拖拽:仅响应左键、点关闭按钮不触发、只允许在 modal-header 内拖
  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (e) => {
      if (e.button !== 0) return;
      if (e.target.closest(".activity-preview-wrap .ant-modal-close")) return;
      if (!e.target.closest(".activity-preview-wrap .ant-modal-header")) return;
      cleanupDrag();
      dragStateRef.current = {
        isDragging: true,
        startX: e.clientX,
        startY: e.clientY,
        baseX: dragOffsetRef.current.x,
        baseY: dragOffsetRef.current.y,
      };
      const handleMouseMove = (ev) => {
        if (!dragStateRef.current.isDragging) return;
        const dx = ev.clientX - dragStateRef.current.startX;
        const dy = ev.clientY - dragStateRef.current.startY;
        setDragOffset({
          x: dragStateRef.current.baseX + dx,
          y: dragStateRef.current.baseY + dy,
        });
      };
      const handleMouseUp = () => {
        dragStateRef.current.isDragging = false;
        cleanupDrag();
      };
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      dragHandlersRef.current.move = handleMouseMove;
      dragHandlersRef.current.up = handleMouseUp;
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      cleanupDrag();
    };
  }, [open]);

  // 弹窗高度:用于把上下箭头垂直对齐到弹窗中心
  const [modalHeight, setModalHeight] = useState(0);
  useEffect(() => {
    if (!open) {
      setModalHeight(0);
      return;
    }
    const timer = setTimeout(() => {
      const el = document.querySelector(
        ".activity-preview-wrap .ant-modal-content",
      );
      if (!el) return;
      const update = () => setModalHeight(el.offsetHeight);
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      el.__previewNavRO = ro;
    }, 0);
    return () => {
      clearTimeout(timer);
      const el = document.querySelector(
        ".activity-preview-wrap .ant-modal-content",
      );
      if (el?.__previewNavRO) {
        el.__previewNavRO.disconnect();
        delete el.__previewNavRO;
      }
    };
  }, [open]);

  // mask 从 header + tabs 下方开始,这样切 tab 不被 mask 拦截
  const [maskTopOffset, setMaskTopOffset] = useState(0);
  useEffect(() => {
    if (!open) return;
    const header = document.querySelector(".tech-header");
    const nav = document.querySelector(".tech-nav");
    if (!header || !nav) return;
    const update = () => {
      setMaskTopOffset(
        header.getBoundingClientRect().height +
          nav.getBoundingClientRect().height,
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(header);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [open]);

  // 兜底:rc-dialog 9.6.0 的 onWrapperClick 只在 e.target === wrap 时才关弹窗,
  // 点 mask 不会触发关闭,这里直接给 .ant-modal-mask 绑 click
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      const mask = document.querySelector(
        ".activity-preview-wrap .ant-modal-mask",
      );
      if (!mask || mask.__previewMaskClickBound) return;
      const handleClick = () => onClose?.();
      mask.addEventListener("click", handleClick);
      mask.__previewMaskClickBound = handleClick;
    }, 0);
    return () => {
      clearTimeout(timer);
      const mask = document.querySelector(
        ".activity-preview-wrap .ant-modal-mask",
      );
      if (mask?.__previewMaskClickBound) {
        mask.removeEventListener("click", mask.__previewMaskClickBound);
        delete mask.__previewMaskClickBound;
      }
    };
  }, [open, onClose]);

  // 上下活动导航 —— 仅在传 siblingItems 时启用。
  // 日历 items 用 dayNum 升序;热门活动 records 没有 dayNum,按原数组顺序排在后面,
  // 这样两个 tab 都能正常上下翻。
  // records 上的 id 字段是 contentid(小写)而不是 contentId(驼峰),统一兼容。
  const cidOf = (it) => String(it?.contentId ?? it?.contentid ?? "");
  const navigableItems = useMemo(() => {
    if (!Array.isArray(siblingItems) || siblingItems.length === 0) return [];
    const filtered = siblingItems.filter((it) => {
      if (!it) return false;
      const cid = cidOf(it);
      return cid !== "";
    });
    if (filtered.length === 0) return [];
    const dayNumRe = /^\d+$/;
    const enriched = filtered.map((it, idx) => ({ it, idx }));
    enriched.sort((a, b) => {
      const ad = dayNumRe.test(a.it.dayNum || "")
        ? parseInt(a.it.dayNum, 10)
        : Infinity;
      const bd = dayNumRe.test(b.it.dayNum || "")
        ? parseInt(b.it.dayNum, 10)
        : Infinity;
      if (ad !== bd) return ad - bd;
      return a.idx - b.idx;
    });
    return enriched.map((e) => e.it);
  }, [siblingItems]);
  const currentPreviewIdx = useMemo(() => {
    if (!previewItem || !navigableItems.length) return -1;
    const target = cidOf(previewItem);
    if (!target) return -1;
    return navigableItems.findIndex((it) => cidOf(it) === target);
  }, [previewItem, navigableItems]);
  const canNav = navigableItems.length > 1 && currentPreviewIdx >= 0;
  const goPrev = () => {
    if (!canNav) return;
    const prevIdx =
      (currentPreviewIdx - 1 + navigableItems.length) % navigableItems.length;
    const it = navigableItems[prevIdx];
    if (it && onNavigate) onNavigate(it);
  };
  const goNext = () => {
    if (!canNav) return;
    const nextIdx = (currentPreviewIdx + 1) % navigableItems.length;
    const it = navigableItems[nextIdx];
    if (it && onNavigate) onNavigate(it);
  };

  return (
    <>
      <Modal
        open={open}
        onCancel={onClose}
        title={
          previewItem ? (
            <Space size={8}>
              <span>
                {(previewData && previewData.title) ||
                  previewItem.title ||
                  "(无标题)"}
              </span>
              <Text
                type="secondary"
                className="tech-mono tech-id-copyable"
                style={{ fontSize: 12, cursor: "pointer" }}
                title="点击复制 ID"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => {
                  const text = String(previewItem.contentId || "");
                  if (!text) return;
                  const done = () => message.success(`已复制 ID:${text}`);
                  if (
                    typeof navigator !== "undefined" &&
                    navigator.clipboard?.writeText
                  ) {
                    navigator.clipboard.writeText(text).then(done).catch(() => {
                      const ta = document.createElement("textarea");
                      ta.value = text;
                      ta.style.position = "fixed";
                      ta.style.opacity = "0";
                      document.body.appendChild(ta);
                      ta.select();
                      try {
                        document.execCommand("copy");
                        done();
                      } catch {
                        message.error("复制失败,请手动选中");
                      } finally {
                        document.body.removeChild(ta);
                      }
                    });
                  }
                }}
              >
                ID {previewItem.contentId}
              </Text>
            </Space>
          ) : null
        }
        width="70%"
        style={{
          top: 130,
          transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)`,
        }}
        mask
        maskClosable
        keyboard
        wrapClassName="activity-preview-wrap"
        styles={{
          content: {
            height: "calc(100vh - 180px)",
            display: "flex",
            flexDirection: "column",
          },
          mask: {
            top: maskTopOffset,
            height: `calc(100vh - ${maskTopOffset}px)`,
          },
          footer: {
            borderTop: "1px solid var(--tech-line)",
            paddingTop: 12,
            marginTop: 8,
          },
        }}
        bodyStyle={{
          flex: "1 1 0",
          minHeight: 0,
          maxHeight: "none",
          overflowY: "auto",
        }}
        footer={
          previewItem
            ? [
                <Button
                  key="open"
                  icon={<ExportOutlined />}
                  onClick={() =>
                    window.open(
                      `https://hdwlszpt.bjhddsj.cn/new-zkdn-vue/PcDetails.html?id=${previewItem.contentId}`,
                      "_blank",
                      "noopener,noreferrer",
                    )
                  }
                >
                  新窗口查看详细信息
                </Button>,
                <Button
                  key="grab"
                  type="primary"
                  icon={<ThunderboltOutlined />}
                  onClick={() =>
                    onPick?.({
                      contentId: String(previewItem.contentId || ""),
                      title: previewItem.title || "",
                    })
                  }
                >
                  选择场次
                </Button>,
              ]
            : null
        }
        destroyOnClose
      >
        {previewItem && (
          <Spin spinning={previewLoading}>
            {previewError && (
              <Alert
                type="error"
                showIcon
                message="详情加载失败"
                description={previewError}
                style={{ marginBottom: 12 }}
              />
            )}

            {previewData && !previewError && (
              <Space
                direction="vertical"
                size={16}
                style={{ width: "100%" }}
              >
                <div className="preview-cover-row">
                  {(previewData.thumb || previewItem.img) ? (
                    <img
                      src={previewData.thumb || previewItem.img}
                      alt=""
                      className="preview-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                  ) : (
                    <div className="preview-cover preview-cover-empty">
                      暂无封面
                    </div>
                  )}
                  <Space
                    direction="vertical"
                    size={6}
                    style={{ flex: 1, minWidth: 0 }}
                  >
                    <div
                      className="preview-title"
                      title={
                        previewData.title ||
                        previewItem.title ||
                        "(无标题)"
                      }
                    >
                      {previewData.title ||
                        previewItem.title ||
                        "(无标题)"}
                    </div>
                    <Space size={8} wrap>
                      {previewData.button_txt &&
                        renderStatusTag(previewData.button_txt)}
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        日期{" "}
                        <Text
                          className="tech-mono"
                          strong
                          style={{ fontSize: 12 }}
                        >
                          {previewItem.dayNum
                            ? `${previewItem.dayNum} 日`
                            : "—"}
                        </Text>
                      </Text>
                    </Space>
                  </Space>
                </div>

                <Descriptions
                  size="small"
                  column={1}
                  bordered
                  style={{ marginTop: 4 }}
                >
                  {(previewData.date || previewData.endDate) && (
                    <DescItem label="活动时间">
                      <Text className="tech-mono" style={{ fontSize: 13 }}>
                        {previewData.date || "—"}
                        {previewData.endDate
                          ? `  ~  ${previewData.endDate}`
                          : ""}
                      </Text>
                    </DescItem>
                  )}
                  {previewData.address && (
                    <DescItem label="活动地址">
                      {previewData.address}
                    </DescItem>
                  )}
                  {previewData.tel && (
                    <DescItem label="咨询电话">
                      <Text className="tech-mono">{previewData.tel}</Text>
                    </DescItem>
                  )}
                  {previewData.totalvotes != null && (
                    <DescItem label="余票">
                      <Text
                        className={
                          Number(previewData.votes) > 0
                            ? "tech-num tech-num-green"
                            : "tech-num tech-num-red"
                        }
                        style={{ fontSize: 15 }}
                      >
                        {previewData.votes ?? 0}
                      </Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {" "}
                        / {previewData.totalvotes}
                      </Text>
                      <Text
                        type="secondary"
                        style={{ fontSize: 12, marginLeft: 8 }}
                      >
                        （剩余 / 总票数）
                      </Text>
                    </DescItem>
                  )}
                </Descriptions>

                {previewData.content && (
                  <div>
                    <div className="preview-section-title">活动详情</div>
                    <div
                      className="preview-content-html"
                      dangerouslySetInnerHTML={{
                        __html: sanitizeHtml(previewData.content),
                      }}
                    />
                  </div>
                )}
              </Space>
            )}
          </Spin>
        )}
      </Modal>

      {/* 上下活动导航箭头:用 Portal 渲染到 body,绕开 Modal 的 overflow 裁剪 */}
      {open &&
        previewItem &&
        canNav &&
        createPortal(
          <div
            style={{
              position: "fixed",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              pointerEvents: "none",
              transform: `translate(${dragOffset.x}px, ${dragOffset.y}px)`,
              zIndex: 1100,
            }}
          >
            <Button
              className="preview-nav-arrow preview-nav-arrow-left"
              type="primary"
              shape="circle"
              size="large"
              icon={<LeftOutlined />}
              onClick={goPrev}
              disabled={!canNav}
              aria-label="上一个活动"
              style={{
                position: "absolute",
                left: "calc(15% - 64px)",
                top: modalHeight ? `calc(130px + ${modalHeight / 2}px)` : "50%",
                transform: "translateY(-50%)",
                width: 56,
                height: 56,
                fontSize: 22,
                pointerEvents: "auto",
                boxShadow: "0 2px 10px rgba(0,0,0,0.18)",
              }}
            />
            <Button
              className="preview-nav-arrow preview-nav-arrow-right"
              type="primary"
              shape="circle"
              size="large"
              icon={<RightOutlined />}
              onClick={goNext}
              disabled={!canNav}
              aria-label="下一个活动"
              style={{
                position: "absolute",
                right: "calc(15% - 64px)",
                top: modalHeight ? `calc(130px + ${modalHeight / 2}px)` : "50%",
                transform: "translateY(-50%)",
                width: 56,
                height: 56,
                fontSize: 22,
                pointerEvents: "auto",
                boxShadow: "0 2px 10px rgba(0,0,0,0.18)",
              }}
            />
          </div>,
          document.body,
        )}
    </>
  );
};

export default ActivityPreviewModal;
