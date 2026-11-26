/** 网络层只负责 HTTP 和 SSE，不操作界面，便于单独理解和替换。 */
export async function getConfig() {
  const response = await fetch('/api/config');
  if (!response.ok) throw new Error('无法读取后端配置');
  return response.json();
}

/**
 * fetch 可发送 POST 消息及取消请求，原生 EventSource 只支持 GET，故这里手动解析。
 * 一个网络 chunk 不等于一条事件：既可能拆开汉字，也可能包含多条事件。
 * TextDecoder 的 stream 模式保留未完成的 UTF-8 字节；buffer 保留未完成的行。
 */
export async function streamChat(messages, thinking, signal, onEvent) {
  const response = await fetch('/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, thinking }), signal,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === 'string' ? body.detail :
      response.status === 422 ? '消息或历史记录过长，请缩短内容或新建对话。' : `请求失败（${response.status}）`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline).trimEnd();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith('data:')) continue;
        const event = JSON.parse(line.slice(5));
        if (event.type === 'error') throw new Error(event.message);
        onEvent(event);
        if (event.type === 'done') finished = true;
      }
      if (done) break;
    }
    if (!finished) throw new Error('连接中断，回答可能不完整，请重试。');
  } finally {
    // 发生解析异常时也取消读取，避免遗留的模型调用继续消耗资源。
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
