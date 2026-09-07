import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Button,
  Card,
  Empty,
  Pagination,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { getActivityList } from "../api/ticket";

const { Text } = Typography;

const PAGE_SIZE = 30;

// 拉取策略:
// - 在飞请求:StrictMode 双 mount 共享同一个 promise,不发两次
// - 已完成快照:同 (pageNo, pageSize) 缓存最近一次结果,翻页命中不重拉
// - 显式刷新 / 翻页:绕过 per-page 缓存,一定打接口
// - lastViewCache:每次成功 fetch 把最新一页 (pageNo, items, total) 写进来,
//   切 tab 再切回时 useState 懒初始化从这里取,直接展示最后看到的视图
//   (pageNo + 列表 + 总数),不闪空状态也不再发请求
const inflightByKey = new Map();
const cacheByKey = new Map();
let lastViewCache = null; // { pageNo, items, total }
const fetchActivityListPage = (pn, ps, opts = {}) => {
  const key = `${pn}|${ps}`;
  if (opts.fresh) {
    inflightByKey.delete(key);
    cacheByKey.delete(key);
  } else if (inflightByKey.has(key)) {
    return inflightByKey.get(key);
  } else if (cacheByKey.has(key)) {
    return Promise.resolve(cacheByKey.get(key));
  }
  const p = getActivityList({ pageNo: pn, pageSize: ps })
    .then((resp) => {
      cacheByKey.set(key, resp);
      inflightByKey.delete(key);
      const data = resp?.data;
      if (data?.success) {
        const records = Array.isArray(data.result?.records)
          ? data.result.records
          : [];
        lastViewCache = {
          pageNo: pn,
          items: records,
          total: Number(data.result?.total ?? 0),
        };
      }
      return resp;
    })
    .catch((err) => {
      inflightByKey.delete(key);
      cacheByKey.delete(key);
      throw err;
    });
  inflightByKey.set(key, p);
  return p;
};

// 把 buttonStatus 映射为带颜色的 Tag:
//   yes → 绿色「在线报名」
//   no  → 红色「报名已满」
const renderButtonStatusTag = (status) => {
  if (status === "yes") return <Tag color="green">在线报名</Tag>;
  if (status === "no") return <Tag color="red">报名已满</Tag>;
  return null;
};

// 从 record 中取活动 id —— activityList/_PUB 返回的是小写 contentid,
// 统一兼容驼峰/小写两种命名,避免后续拿到 undefined
const getActivityId = (item) => item?.contentid ?? item?.contentId ?? null;

const HotActivitiesPage = ({ setPreviewItem, onItemsChanged }) => {
  // 懒初始化:切回本 tab 时直接从 lastViewCache 拿最后一次成功的视图,
  // 避免 useState 默认值 → fetchPage → setState 之间的空状态闪烁
  const [items, setItems] = useState(() => lastViewCache?.items || []);
  const [total, setTotal] = useState(() => lastViewCache?.total || 0);
  const [pageNo, setPageNo] = useState(() => lastViewCache?.pageNo || 1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const reqIdRef = useRef(0);

  // 把 onItemsChanged 提到 ref —— App.js 每秒因全局 1Hz 时钟重渲染,
  // 会让传进来的 inline arrow 引用每帧都换;若直接放进 useCallback deps,
  // fetchPage 会每秒重建 → useEffect 重跑 → setLoading(true) 反复闪烁,
  // Spin 覆盖整个页面(包含翻页器)也跟着闪。
  const onItemsChangedRef = useRef(onItemsChanged);
  onItemsChangedRef.current = onItemsChanged;

  const fetchPage = useCallback(async (pn, { fresh = false } = {}) => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError("");
    try {
      const { data } = await fetchActivityListPage(pn, PAGE_SIZE, { fresh });
      if (reqId !== reqIdRef.current) return;
      if (data?.success) {
        const records = Array.isArray(data.result?.records)
          ? data.result.records
          : [];
        setItems(records);
        setTotal(Number(data.result?.total ?? 0));
        // 把当前页 items 同步给 App —— Modal 上下活动导航用
        onItemsChangedRef.current?.(records);
      } else {
        setError(data?.message || "接口返回失败");
        setItems([]);
        setTotal(0);
        onItemsChangedRef.current?.([]);
      }
    } catch (e) {
      if (reqId !== reqIdRef.current) return;
      setError(e?.message || "请求失败");
      setItems([]);
      setTotal(0);
      message.error(e?.message || "请求失败");
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // 已有 lastViewCache → 状态已在 useState 懒初始化时填好,直接展示,不重拉
    if (lastViewCache) return;
    // 首次进入本 tab(session 内第一次)才发请求
    fetchPage(1, { fresh: true });
  }, [fetchPage]);

  const handlePickItem = (item) => {
    const cid = getActivityId(item);
    if (!cid) {
      message.warning("该活动缺少 contentid,无法进入");
      return;
    }
    // 弹窗由 App 顶层 ActivityPreviewModal 统一管理,跨 tab 持续可见
    setPreviewItem?.({
      contentId: String(cid),
      title: item.title || "",
      thumb: item.thumb,
      img: item.img,
      buttonStatus: item.buttonStatus,
    });
  };

  return (
    <Spin spinning={loading}>
      {error ? (
        <Card>
          <Text type="danger">加载失败:{error}</Text>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <Empty description="暂无热门活动" />
        </Card>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
            gap: 12,
          }}
        >
          {items.map((item) => {
            const cid = getActivityId(item);
            return (
              <Card
                key={cid || item.title}
                size="small"
                hoverable
                onClick={() => handlePickItem(item)}
                style={{ cursor: "pointer" }}
                styles={{ body: { padding: 12 } }}
              >
                <Space
                  direction="vertical"
                  size={8}
                  style={{ width: "100%" }}
                >
                  {(item.thumb || item.img) && (
                    <img
                      src={item.thumb || item.img}
                      alt=""
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                      style={{
                        width: "100%",
                        height: 120,
                        objectFit: "cover",
                        borderRadius: 4,
                      }}
                    />
                  )}
                  <Text
                    component="div"
                    strong
                    ellipsis={{ tooltip: item.title || "(无标题)" }}
                    style={{
                      fontSize: 14,
                      wordBreak: "break-word",
                    }}
                  >
                    {item.title || "(无标题)"}
                  </Text>
                  {(item.startDate || item.date) && (
                    <Text
                      type="secondary"
                      className="tech-mono"
                      style={{ fontSize: 11 }}
                      title={`${item.startDate || item.date}${
                        item.endDate ? ` ~ ${item.endDate}` : ""
                      }`}
                    >
                      {item.startDate || item.date}
                      {item.endDate ? ` ~ ${item.endDate}` : ""}
                    </Text>
                  )}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                      flexWrap: "wrap",
                    }}
                  >
                    {item.votes != null ? (
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          color:
                            Number(item.votes) > 0
                              ? "var(--tech-green, #52c41a)"
                              : "var(--tech-red, #ff4d4f)",
                        }}
                      >
                        剩余{" "}
                        <span className="tech-num">{item.votes}</span>
                        {item.totalvotes != null && (
                          <Text
                            type="secondary"
                            style={{ fontSize: 12 }}
                          >
                            {" "}
                            / {item.totalvotes}
                          </Text>
                        )}
                      </Text>
                    ) : (
                      <span />
                    )}
                    {renderButtonStatusTag(item.buttonStatus)}
                  </div>
                </Space>
              </Card>
            );
          })}
        </div>
      )}

      {/* 底部工具条:左侧翻页器 + 右侧"共 N 条 / 刷新",钉在 Content 底部不随网格滚动。
          用 sticky + bottom:0 + 与 Content 同色背景 + 顶部阴影,
          滚动时工具条始终浮在视口下沿,卡片网格从下方滑过 */}
      <div
        style={{
          position: "sticky",
          bottom: 0,
          display: "grid",
          gridTemplateColumns: "1fr auto 1fr",
          alignItems: "center",
          gap: 12,
          marginTop: 16,
          padding: "12px 16px",
          background: "var(--tech-bg)",
          borderTop: "1px solid var(--tech-line)",
          boxShadow: "0 -4px 12px rgba(0, 0, 0, 0.06)",
          zIndex: 5,
        }}
      >
        {/* 三栏 grid:1fr | auto | 1fr → 翻页器永远居中,右侧"共 N 条 + 刷新"贴右 */}
        <span />
        {items.length > 0 ? (
          <Pagination
            current={pageNo}
            pageSize={PAGE_SIZE}
            total={total}
            showSizeChanger={false}
            onChange={(pn) => {
              setPageNo(pn);
              fetchPage(pn, { fresh: true });
            }}
            disabled={loading}
          />
        ) : (
          <span />
        )}
        <Space
          size={8}
          align="center"
          wrap
          style={{ justifyContent: "flex-end" }}
        >
          <Tag style={{ margin: 0 }}>共 {total} 条</Tag>
          <Tooltip title="回到第一页并重新拉取">
            <Button
              size="small"
              type="text"
              icon={<ReloadOutlined />}
              onClick={() => {
                if (pageNo !== 1) setPageNo(1);
                fetchPage(1, { fresh: true });
              }}
              disabled={loading}
            >
              刷新
            </Button>
          </Tooltip>
        </Space>
      </div>
    </Spin>
  );
};

export default HotActivitiesPage;
