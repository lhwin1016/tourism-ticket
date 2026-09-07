// Preload script - secure bridge between Electron main and renderer.
// The renderer currently doesn't need any Node APIs, so this is a placeholder
// that explicitly enables contextIsolation. Add contextBridge.exposeInMainWorld()
// calls here when exposing features (e.g., native dialogs, file system).

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronEnv', {
  isElectron: true,
  platform: process.platform,
  // 抢票成功 → 主进程弹系统通知 + 抢焦点对应窗口
  // payload: { title?: string, body?: string }
  notifySeckillSuccess: (payload) => ipcRenderer.send('seckill-success', payload || {}),
  // 当月活动新增 → 主进程弹系统通知 + 抢焦点对应窗口
  // payload: { title?: string, body?: string }
  notifyActivityNew: (payload) => ipcRenderer.send('activity-new-listings', payload || {}),
  // 主进程 → 渲染端:通知点击后要求跳转到活动列表 + 拉取最新
  // 订阅后返回 unsubscribe;payload 是发通知时传的原始对象
  onActivityJumpToList: (callback) => {
    const handler = (_event, payload) => {
      try {
        callback?.(payload || {});
      } catch (e) {
        // 渲染端回调报错不影响 IPC,只记录
        // eslint-disable-next-line no-console
        console.error('[preload] onActivityJumpToList callback threw:', e);
      }
    };
    ipcRenderer.on('activity-jump-to-list', handler);
    return () => ipcRenderer.removeListener('activity-jump-to-list', handler);
  },
  // 「我的预约」队列持久化:写到 userData/queues.json,跨窗口 / 关闭重开仍可读取
  // 按 accountId(手机号)分桶,多账号不同窗口互不串
  // 返回 { queues, waitlists } —— 同时加载抢票队列 + 候补队列
  loadQueues: (accountId) => ipcRenderer.invoke('queues-load', accountId),
  saveQueues: (accountId, queues, waitlists) =>
    ipcRenderer.invoke('queues-save', { accountId, queues, waitlists }),
  // 候补队列单独读写(快速更新候补状态时不必重传整个 queues)
  loadWaitlists: (accountId) => ipcRenderer.invoke('queues-load', accountId).then((r) => r?.waitlists ?? []),
  saveWaitlists: (accountId, waitlists) =>
    ipcRenderer.invoke('queues-save', { accountId, queues: undefined, waitlists }),
  // 候补命中 → 主进程弹系统通知 + 抢焦点;
  // 点击通知 → 主进程把 queueId 经 waitlist-jump-to-queue 转回渲染端
  // payload: { title, body, queueId, contentId, screenId }
  notifyWaitlistAvailable: (payload) => ipcRenderer.send('notify-waitlist-available', payload || {}),
  // 主进程 → 渲染端:通知点击后切到「我的预约」+ 高亮 queueId 对应队列
  // payload: { queueId }
  onWaitlistJumpToQueue: (callback) => {
    const handler = (_event, payload) => {
      try {
        callback?.(payload || {});
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error('[preload] onWaitlistJumpToQueue callback threw:', e);
      }
    };
    ipcRenderer.on('waitlist-jump-to-queue', handler);
    return () => ipcRenderer.removeListener('waitlist-jump-to-queue', handler);
  },
  // 抢票前 1min 自动抢焦点:渲染端设置 queue.qptime 后调 schedulePrefocus
  // 主进程按"最早"原则保留一个定时器,到点后系统通知 + 抢回窗口焦点
  // payload: { qptime: number, screenName?: string }
  schedulePrefocus: (payload) =>
    ipcRenderer.send('seckill-prefocus', payload || {}),
  cancelPrefocus: () => ipcRenderer.send('seckill-prefocus-cancel'),
  // 主进程 → 渲染端:窗口关闭前的最后一次 save 机会
  // 渲染端在 callback 内完成 flush,然后用 ackClose() 通知主进程允许 destroy
  // ackClose 配套:把 ipcRenderer.send 包一层,让渲染端能主动发回 ack
  ackClose: () => ipcRenderer.send('app-before-close-ack'),
  onBeforeClose: (callback) => {
    const handler = () => {
      try {
        callback?.();
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error('[preload] onBeforeClose callback threw:', e);
      }
    };
    ipcRenderer.on('app-before-close', handler);
    return () => ipcRenderer.removeListener('app-before-close', handler);
  },
});
