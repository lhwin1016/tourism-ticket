const getBrowserApi = () => {
  try {
    if (typeof chrome !== 'undefined' && chrome && chrome.runtime) return chrome;
  } catch (e) {}
  return null;
};

const renderResult = (resp) => {
  const status = document.getElementById('status');
  const result = document.getElementById('result');

  if (!resp.success) {
    status.textContent = '读取失败：' + (resp.error || '未知错误');
    status.className = 'status err';
    result.textContent = resp.hint
      ? `${resp.hint}\n\n所有 cookie 涉及 domain：\n${(resp.allDomains || []).join('\n')}`
      : JSON.stringify(resp, null, 2);
    return;
  }

  status.textContent = `成功读取 ${resp.count} 条（总 ${resp.total} 条，httpOnly: ${resp.httpOnlyCount}，匹配 domain: ${
    (resp.matchedDomains || []).join(', ')
  }）`;
  status.className = 'status ok';
  result.textContent = resp.cookies || '(空)';
};

document.getElementById('test').addEventListener('click', () => {
  const status = document.getElementById('status');
  const result = document.getElementById('result');
  status.textContent = '正在读取...';
  status.className = 'status';
  result.textContent = '';

  const api = getBrowserApi();
  if (!api) {
    status.textContent = '失败：当前页面无法访问扩展 runtime API';
    status.className = 'status err';
    return;
  }

  api.runtime.sendMessage({ type: 'GET_COOKIES', includeHttpOnly: true }, (resp) => {
    const lastError = api.runtime.lastError;
    if (lastError || !resp) {
      status.textContent = '读取失败：' + (lastError?.message || '扩展异常');
      status.className = 'status err';
      return;
    }
    renderResult(resp);
  });
});