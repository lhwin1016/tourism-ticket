import React from "react";
import { Card, Timeline, Typography } from "antd";
import {
  BellOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  FireOutlined,
  FileTextOutlined,
  HourglassOutlined,
  KeyOutlined,
  ThunderboltOutlined,
  UnorderedListOutlined,
  UserSwitchOutlined,
} from "@ant-design/icons";

const { Text } = Typography;

const StepDot = ({ num, color = "blue" }) => {
  const map = {
    blue: { bg: "rgba(22, 119, 255, 0.1)", border: "rgba(22, 119, 255, 0.4)", text: "#1677ff" },
    green: { bg: "rgba(82, 196, 26, 0.1)", border: "rgba(82, 196, 26, 0.4)", text: "#52c41a" },
  };
  const c = map[color] || map.blue;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 22,
        height: 22,
        borderRadius: "50%",
        background: c.bg,
        border: `1px solid ${c.border}`,
        color: c.text,
        fontFamily: "var(--tech-mono)",
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 1,
      }}
    >
      {num}
    </span>
  );
};

const IconDot = ({ Icon, color = "var(--tech-text-dim)" }) => (
  <span
    style={{
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      width: 22,
      height: 22,
      borderRadius: "50%",
      background: "var(--tech-bg-soft)",
      border: "1px solid var(--tech-line)",
      color,
      fontSize: 12,
    }}
  >
    <Icon />
  </span>
);

const SectionTitle = ({ children }) => (
  <div
    style={{
      display: "flex",
      alignItems: "center",
      gap: 8,
      marginBottom: 4,
    }}
  >
    <Text strong style={{ fontSize: 14 }}>
      {children}
    </Text>
  </div>
);

const Li = ({ children }) => (
  <div
    style={{
      fontSize: 13,
      lineHeight: 1.85,
      color: "var(--tech-text-dim)",
    }}
  >
    {children}
  </div>
);

const CodeChip = ({ children }) => (
  <Text code style={{ fontSize: 12 }}>
    {children}
  </Text>
);

const K = ({ color, children }) => (
  <b style={{ color: `var(--tech-${color})` }}>{children}</b>
);

const Num = ({ children }) => (
  <span
    style={{
      color: "var(--tech-blue)",
      fontFamily: "var(--tech-mono)",
      fontWeight: 600,
    }}
  >
    {children}
  </span>
);

const InstructionsPanel = () => {
  const steps = [
    {
      dot: <IconDot Icon={KeyOutlined} color="var(--tech-blue)" />,
      content: (
        <>
          <SectionTitle>登录与授权</SectionTitle>
          <Li>
            首次使用需在登录页输入手机号 + 图形验证码 → 短信验证码 → 提交登录
          </Li>
          <Li>
            验证码错误(图形 / 短信)会显示在<b>输入框下方</b>的红框内,无需查看顶部 toast
          </Li>
          <Li>
            登录通过后进入授权闸门,粘贴授权码激活。授权码决定后续三种工作流之一(见「我的预约」)
          </Li>
          <Li>
            授权信息、cookies 都存在本地 <CodeChip>localStorage</CodeChip>,不会上传第三方
          </Li>
          <Li>
            登录完成 + 授权激活后,<b>自动跳转到「活动列表」页签</b>(不会停留在登录/授权页)
          </Li>
        </>
      ),
    },
    {
      dot: <IconDot Icon={CalendarOutlined} color="var(--tech-blue)" />,
      content: (
        <>
          <SectionTitle>活动列表</SectionTitle>
          <Li>
            按月份浏览可抢票活动,日历视图 + 周末 / 工作日 / 全部筛选 + 标题关键字过滤
          </Li>
          <Li>
            点击活动卡片弹出详情弹窗(宽度 <Num>70%</Num>、高度固定一屏、左右两边可切上下活动、点遮罩关闭)
          </Li>
          <Li>
            弹窗按住<b>标题栏</b>可拖拽到任意位置;切到「我的预约」再回来仍自动重显同一活动
          </Li>
          <Li>
            弹窗<b>每个页签独立</b>:在「活动列表」打开的活动,切到「热门活动」打开另一个,互不干扰,
            再切回去各自还原
          </Li>
          <Li>
            弹窗标题里的 <K color="orange">ID xxx</K> <b>点击即可复制</b>,便于贴到「抢票 Tab」手动查询
          </Li>
          <Li>
            月份 / 筛选 / 关键字 / 查询结果会持久化到 <CodeChip>sessionStorage</CodeChip>,
            刷新页面后日历视图保持原样,弹窗上下活动也跟当前月份走
          </Li>
          <Li>
            弹窗内点「<K color="blue">选择场次</K>」创建队列,自动跳到「我的预约」
          </Li>
          <Li>
            场次卡片:选中后<b>边框变粗 + 背景加深(60% 蓝) + 阴影浮起 + 左上角斜三角对号</b>,一眼可辨
          </Li>
        </>
      ),
    },
    {
      dot: <IconDot Icon={FireOutlined} color="var(--tech-blue)" />,
      content: (
        <>
          <SectionTitle>热门活动(<K color="orange">仅管理员</K>)</SectionTitle>
          <Li>
            拉取 <CodeChip>activityList/_PUB</CodeChip> 接口的活动列表(每页 <Num>30</Num> 条),
            仅显示当前账号<b>全部</b>可抢活动,不受月份限制
          </Li>
          <Li>
            同一份数据有<b>模块级缓存</b>:切到其他页签再回来不重拉;点「<K color="blue">刷新</K>」或翻页强制绕过缓存
          </Li>
          <Li>
            卡片展示:<b>标题(单行省略 + 悬浮显示全部)</b> + 活动时间 <CodeChip>startDate ~ endDate</CodeChip> +
            剩余票数 <CodeChip>votes</CodeChip>(左侧) + <K color="green">在线报名</K> /
            <K color="red">报名已满</K> 状态标签(右侧)
          </Li>
          <Li>
            点击卡片弹出<b>与「活动列表」相同</b>的详情弹窗,左右箭头按 API 返回顺序翻页,
            互不干扰(每个 tab 独立一份预览)
          </Li>
        </>
      ),
    },
    {
      dot: <IconDot Icon={ThunderboltOutlined} color="var(--tech-blue)" />,
      content: (
        <>
          <SectionTitle>抢票 Tab(手动查询)</SectionTitle>
          <Li>
            手动输入活动 ID,点「<K color="blue">查询场次</K>」打开 SessionSelectDialog 选场次
          </Li>
          <Li>
            选完场次后的「选人 / 提交」行为<b>由授权码决定</b>,不在此页签手动切换
          </Li>
          <Li>
            场次卡片显示完整信息:日期 / 开始 / 已报总数 / 剩余 / <K color="orange">单次最多 / 性别 / ADD / ID</K>
          </Li>
        </>
      ),
    },
    {
      dot: <IconDot Icon={UnorderedListOutlined} color="var(--tech-blue)" />,
      content: (
        <>
          <SectionTitle>我的预约</SectionTitle>
          <Li>
            最多并行 <Num>6</Num> 个队列,每张卡片流程:
            <K color="blue">已选场次</K> → <K color="blue">已选人员</K> →
            <K color="blue">抢票倒计时</K> → <K color="blue">提交订单</K>
          </Li>
          <Li>
            根据授权码分为<b>三种工作流</b>:
            <div style={{ paddingLeft: 12, marginTop: 4 }}>
              ① <K color="blue">管理员授权</K>(自用模式):
              选完场次 → <b>手动勾选人员</b> → 倒计时 → <b>自动提交</b>(提交之后的环节自动,选人不自动)
            </div>
            <div style={{ paddingLeft: 12 }}>
              ② <K color="blue">他用 + 提前选人</K>(<CodeChip>prePickPersons=true</CodeChip>):
              选完场次 → 立即在内联面板手动勾选人员 → 进入「我的预约」 → 倒计时结束按授权自动 / 手动提交
            </div>
            <div style={{ paddingLeft: 12 }}>
              ③ <K color="blue">他用 + 不提前选人</K>(<CodeChip>prePickPersons=false</CodeChip>):
              选完场次 → 直接进「我的预约」 → 倒计时归零时弹出选人窗口 → 选完按授权自动 / 手动提交
            </div>
          </Li>
          <Li>
            <K color="blue">自动提交</K>(<CodeChip>autoSubmit</CodeChip>)仅在他用模式下可关闭;
            管理员授权永远开启,无需也禁止关闭
          </Li>
          <Li>
            限选 N 名优先解析活动 <CodeChip>remark</CodeChip>;解析失败时再尝试「个人报名条件」字段(<CodeChip>conditions</CodeChip>)兜底。达上限后未选项自动 <K color="orange">置灰 + 不可点击</K>,顶部 toast 提示「已达限选上限」
          </Li>
          <Li>
            倒计时一过:开启自动提交 → 后台直接调接口;否则卡片底部显示<b>提交按钮</b>供手动触发
          </Li>
          <Li>
            队列列表持久化到 <CodeChip>localStorage</CodeChip>,刷新 / 切换授权后仍存在
          </Li>
          <Li>
            <K color="orange">队列一旦创建不可改场次</K>:只能整体删除后重新添加。需要更换场次请用卡片右上角 <K color="red">删除按钮</K>(Popconfirm 确认)
          </Li>
        </>
      ),
    },
    {
      dot: <IconDot Icon={BellOutlined} color="var(--tech-blue)" />,
      content: (
        <>
          <SectionTitle>新增活动通知</SectionTitle>
          <Li>
            启动后每 <Num>5</Num> 分钟轮询<b>当月</b>「活动列表」接口,对比上次基线,
            出现新活动时弹系统通知(标题 + 前 <Num>3</Num> 条活动名)
          </Li>
          <Li>
            首次建立基线 / 启动时 cookies 还没就绪导致的「基线为空」场景,
            会自动重建基线,<b>不会狂推通知</b>
          </Li>
          <Li>
            点击通知:窗口抢焦点 + 自动跳到「活动列表」对应日期格子,
            新活动卡片<b>红框 + 「新」角标</b>高亮,看过即消红框
          </Li>
          <Li>
            多窗口场景基线按 <CodeChip>YYYY-M</CodeChip> 单独存,翻历史月份不会污染当月基线
          </Li>
        </>
      ),
    },
    {
      dot: <IconDot Icon={HourglassOutlined} color="var(--tech-orange)" />,
      content: (
        <>
          <SectionTitle>我的候补(<K color="orange">仅管理员</K>)</SectionTitle>
          <Li>
            在「选择场次」弹窗,已满场次(<CodeChip>remain ≤ 0</CodeChip>)旁边出现
            「<K color="blue">加入候补</K>」按钮;点过则变「<K color="green">已加入候补</K>」+ 取消链接
          </Li>
          <Li>
            后台每 <Num>90</Num> 秒对所有候补项轮询一次(去重 contentId,并发 <CodeChip>getScreenList</CodeChip>);
            检测到余票即自动创建抢票队列(走标准 Step1→Step2→Step3 流程),
            并弹系统通知:<b>「活动名 · 场次 · 已加入抢票队列」</b>
          </Li>
          <Li>
            通知点击 → 抢焦点 + 切到「我的预约」+ 新队列卡片 <Num>1.5s</Num> 蓝色脉冲高亮
          </Li>
          <Li>
            他用模式下,候补触发的队列会停在 Step2 等待选人,不会自动选人
          </Li>
          <Li>
            接口不再返回该场次 → 标为「<K color="red">场次已下线</K>」,仍可手动取消候补
          </Li>
          <Li>
            候补数据持久化到 <CodeChip>queues.json</CodeChip> 的 <CodeChip>waitlists</CodeChip> 字段,
            按账号分别存储,关闭 app 后再开仍在
          </Li>
        </>
      ),
    },
    {
      dot: <IconDot Icon={ClockCircleOutlined} color="var(--tech-text-dim)" />,
      content: (
        <>
          <SectionTitle>抢票倒计时</SectionTitle>
          <Li>
            从 <CodeChip>activityInfo</CodeChip> 接口的 <CodeChip>qptime</CodeChip> 字段读取
          </Li>
          <Li>
            支持秒级 / 毫秒级时间戳、日期字符串
          </Li>
          <Li>
            只要拿到 qptime 就一直显示,到点后稳定在 <CodeChip>00:00:00</CodeChip>,不会出现「找不到提交按钮」
          </Li>
        </>
      ),
    },
    {
      dot: <IconDot Icon={FileTextOutlined} color="var(--tech-orange)" />,
      content: (
        <>
          <SectionTitle>限报规则解析</SectionTitle>
          <Li>
            支持<K color="blue">阿拉伯数字</K> + <K color="blue">中文数字</K>(一 / 二 / ... / 十 / 二十)
          </Li>
          <Li>
            单位自动识别:<CodeChip>票</CodeChip> / <CodeChip>人</CodeChip> /
            <CodeChip>个人</CodeChip> / <CodeChip>场次</CodeChip>
          </Li>
          <Li>
            例:<CodeChip>每人最多选择1张票</CodeChip> → N = <Num>1</Num>
          </Li>
          <Li>
            兜底:限定词(<CodeChip>限</CodeChip> / <CodeChip>最多</CodeChip> /
            <CodeChip>不超过</CodeChip> / <CodeChip>每[人用户]</CodeChip>) +
            N + <CodeChip>张</CodeChip> 也认作票数,如「<CodeChip>限报3张</CodeChip>」 → <Num>3</Num>
          </Li>
          <Li>
            remark 解析失败时,会用「个人报名条件」(<CodeChip>conditions</CodeChip>)再走一遍同一套解析兜底
          </Li>
        </>
      ),
    },
    {
      dot: <IconDot Icon={UserSwitchOutlined} color="var(--tech-text-dim)" />,
      content: (
        <>
          <SectionTitle>账号切换</SectionTitle>
          <Li>
            右上角头像下拉 → 「<K color="blue">切换账号</K>」会清空 cookies,强制重新登录
          </Li>
          <Li>
            切换账号不会清空队列列表(由 localStorage 持久化)
          </Li>
          <Li>
            授权码本身没有「热切换」入口,需要换授权码请退出当前账号或联系管理员重发
          </Li>
        </>
      ),
    },
  ];

  return (
    <Card bodyStyle={{ padding: "8px 18px 18px" }}>
      <Timeline
        style={{ marginTop: 8, paddingLeft: 4 }}
        items={steps.map((s) => ({ dot: s.dot, children: s.content }))}
      />

      <div
        style={{
          marginTop: 12,
          paddingTop: 12,
          borderTop: "1px dashed var(--tech-line)",
          fontSize: 11,
          color: "var(--tech-text-faint)",
          lineHeight: 1.7,
        }}
      >
        本工具仅供个人使用 · 请求经由本地 dev proxy 转发到{" "}
        <CodeChip>hdwlszpt.bjhddsj.cn</CodeChip>
        <br />· Cookies 仅存 localStorage,不会上传到任何第三方
        <br />· 管理员授权码 + 授权工坊已内置,首次激活后自动解锁「授权工坊」页签
      </div>
    </Card>
  );
};

export default InstructionsPanel;