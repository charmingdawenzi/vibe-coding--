/** 浏览器本地存储层。这里没有数据库；清理浏览器数据也会删除对话。 */
const KEY = 'dawenzi.conversations.v1';
export function loadChats() {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) || '[]');
    if (!Array.isArray(data)) return [];
    // 本地数据也需要校验：旧版本或手动修改都可能造成格式错误。
    return data.filter(c => typeof c.id === 'string' && typeof c.title === 'string' &&
      Array.isArray(c.messages) && c.messages.every(m =>
        ['user', 'assistant'].includes(m.role) && typeof m.content === 'string'))
      .map(c => ({ ...c, messages: c.messages.map(m => m.status === 'streaming'
        ? { ...m, status: 'stopped', error: '页面已刷新，生成已中断。' } : m) }));
  } catch { return []; }
}

export function saveChats(chats) {
  // 把存储失败交给 UI 显示，不能让用户误以为记录已经保存。
  try { localStorage.setItem(KEY, JSON.stringify(chats)); return true; }
  catch { return false; }
}

export function createChat() {
  return { id: crypto.randomUUID(), title: '新的对话', createdAt: Date.now(), messages: [] };
}

/** 只传成功完成的问答和本次问题，失败/停止的片段不污染后续上下文。 */
export function buildContext(messages) {
  const result = [];
  for (let i = 0; i < messages.length - 1; i++) {
    const current = messages[i];
    const next = messages[i + 1];
    if (current.role === 'user' && next?.role === 'assistant' && next.status === 'complete') {
      result.push({ role: 'user', content: current.content }, { role: 'assistant', content: next.content });
    }
  }
  const last = messages.at(-1);
  if (last?.role === 'user') result.push({ role: 'user', content: last.content });
  return result;
}
