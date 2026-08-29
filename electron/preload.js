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
});
