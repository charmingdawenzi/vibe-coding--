/**
 * 页面控制器：组织状态和交互。阅读入口是最下方的事件绑定及 initialize()。
 * 数据流：输入 → send() → api.js → FastAPI → DeepSeek → 增量更新消息 → 本地保存。
 * 一次只生成一条回复；生成时锁定切换/删除，避免异步结果写进另一段对话。
 */
import { getConfig, streamChat } from './api.js';
import { loadChats, saveChats, createChat, buildContext } from './storage.js';
import { renderMarkdown } from './markdown.js';

const $ = id => document.getElementById(id);
const state = { chats: loadChats(), currentId: null, busy: false, thinking: false, controller: null };
let toastTimer, storageWarned = false;
const currentChat = () => state.chats.find(c => c.id === state.currentId);
function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 3500);
}
function persist() {
  if (!saveChats(state.chats) && !storageWarned) {
    storageWarned = true; toast('浏览器存储不可用或已满，请导出重要对话。');
  }
}
function notice(text = '') { $('notice').textContent = text; $('notice').hidden = !text; }
function setSidebar(open) {
  $('sidebar').classList.toggle('open', open); $('backdrop').hidden = !open;
  $('menu-button').setAttribute('aria-expanded', String(open));
}
function updateControls() {
  const button = $('send-button');
  button.disabled = !state.busy && !$('prompt').value.trim();
  button.classList.toggle('stop', state.busy);
  button.setAttribute('aria-label', state.busy ? '停止生成' : '发送消息');
  button.title = state.busy ? '停止生成' : '发送消息';
  if (state.busy) button.textContent = '■';
  else button.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 12 12 5l7 7M12 5v15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  $('thinking-button').disabled = state.busy;
}

function renderHistory() {
  const root = $('history'); root.replaceChildren();
  const query = $('search').value.trim().toLowerCase();
  const chats = state.chats.filter(c => c.messages.length && c.title.toLowerCase().includes(query));
  $('history-count').textContent = state.chats.filter(c => c.messages.length).length;
  if (!chats.length) {
    const p = document.createElement('p'); p.className = 'history-empty';
    p.textContent = query ? '没有找到相关对话' : '还没有对话记录。\n从一个好问题开始吧。'; root.append(p);
  }
  for (const chat of chats) {
    const row = document.createElement('div'); row.className = 'history-item' + (chat.id === state.currentId ? ' active' : '');
    const button = document.createElement('button'); button.className = 'history-link'; button.textContent = '◌  ' + chat.title;
    button.title = chat.title; button.setAttribute('aria-current', String(chat.id === state.currentId));
    button.onclick = () => {
      if (state.busy) return toast('请先停止当前回复。');
      state.currentId = chat.id; render(); setSidebar(false);
    };
    const remove = document.createElement('button'); remove.className = 'delete-chat'; remove.textContent = '×';
    remove.setAttribute('aria-label', '删除对话：' + chat.title);
    remove.onclick = () => {
      if (state.busy) return toast('请先停止当前回复。');
      if (!confirm('确定删除这段对话？此操作无法撤销。')) return;
      state.chats = state.chats.filter(c => c.id !== chat.id);
      if (state.currentId === chat.id) state.currentId = null;
      persist(); render();
    };
    row.append(button, remove); root.append(row);
  }
}

/** 每条消息保留自己的 DOM 引用，流式更新时不重绘整个页面。 */
function createMessageView(message) {
  const article = document.createElement('article'); article.className = 'message ' + message.role;
  const content = document.createElement('div'); content.className = 'message-content';
  let reasoning, reasoningText, tools, error;
  if (message.role === 'assistant') {
    const heading = document.createElement('div'); heading.className = 'assistant-heading';
    heading.innerHTML = '<img src="/static/logo.svg" alt="">大蚊子学agent';
    reasoning = document.createElement('details'); reasoning.className = 'reasoning';
    const summary = document.createElement('summary'); summary.textContent = '思考过程';
    reasoningText = document.createElement('pre'); reasoning.append(summary, reasoningText);
    tools = document.createElement('div'); tools.className = 'message-tools';
    const copy = document.createElement('button'); copy.textContent = '复制回答';
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(message.content); toast('回答已复制'); }
      catch { toast('复制失败，请手动选择文字复制。'); }
    };
    tools.append(copy);
    error = document.createElement('div'); error.className = 'message-error'; error.setAttribute('role', 'status');
    article.append(heading, reasoning, content, error, tools);
  } else article.append(content);
  const update = () => {
    if (message.role === 'user') { content.textContent = message.content; return; }
    reasoning.hidden = !message.reasoning;
    reasoningText.textContent = message.reasoning || '';
    if (message.content) content.replaceChildren(renderMarkdown(message.content));
    else { content.textContent = message.status === 'streaming' ? '正在想一想…' : ''; }
    content.classList.toggle('pending', !message.content && message.status === 'streaming');
    error.textContent = message.error || '';
    tools.hidden = message.status === 'streaming';
    // 只有最后一条失败/停止的回复提供重试，重试会替换它，而不是追加重复问题。
    tools.querySelector('.retry')?.remove();
    if (['error', 'stopped'].includes(message.status) && currentChat()?.messages.at(-1) === message) {
      const retry = document.createElement('button'); retry.className = 'retry'; retry.textContent = '重新生成';
      retry.onclick = () => send(true); tools.append(retry);
    }
  };
  update(); return { article, update };
}
function render() {
  renderHistory(); const messages = currentChat()?.messages || [];
  $('welcome').hidden = !!messages.length; $('messages').hidden = !messages.length;
  $('messages').replaceChildren(...messages.map(m => createMessageView(m).article));
  updateControls(); scrollToBottom();
}
function scrollToBottom() { $('scroll-area').scrollTop = $('scroll-area').scrollHeight; }
function newChat() {
  if (state.busy) return toast('请先停止当前回复。');
  state.currentId = null; $('prompt').value = ''; notice(); render(); setSidebar(false); $('prompt').focus();
}

async function send(retry = false) {
  if (state.busy) return;
  const text = $('prompt').value.trim();
  if (!retry && !text) return;
  let chat = currentChat();
  if (!chat) { chat = createChat(); state.chats.unshift(chat); state.currentId = chat.id; }
  if (retry) {
    const last = chat.messages.at(-1);
    if (last?.role !== 'assistant' || !['error', 'stopped'].includes(last.status)) return;
    chat.messages.pop();
  } else {
    chat.messages.push({ role: 'user', content: text });
    if (chat.messages.length === 1) chat.title = text.slice(0, 24);
    $('prompt').value = ''; $('prompt').style.height = 'auto';
  }
  const context = buildContext(chat.messages);
  const answer = { role: 'assistant', content: '', reasoning: '', status: 'streaming' };
  chat.messages.push(answer);
  state.busy = true; state.controller = new AbortController(); notice(); persist(); render();
  // render() 已经创建消息；用独立 view 替换最后一条，便于后续增量刷新。
  const view = createMessageView(answer); $('messages').lastElementChild.replaceWith(view.article);
  try {
    await streamChat(context, state.thinking, state.controller.signal, event => {
      const area = $('scroll-area');
      const nearBottom = area.scrollHeight - area.scrollTop - area.clientHeight < 120;
      if (event.type === 'content') answer.content += event.text;
      if (event.type === 'reasoning') answer.reasoning += event.text;
      view.update(); if (nearBottom) scrollToBottom();
    });
    if (!answer.content.trim()) throw new Error('模型没有返回回答，请重新生成。');
    answer.status = 'complete';
  } catch (error) {
    const stopped = error.name === 'AbortError';
    answer.status = stopped ? 'stopped' : 'error';
    answer.error = stopped ? '已停止生成，当前内容可能不完整。' : error.message;
  } finally {
    state.busy = false; state.controller = null; persist(); view.update(); updateControls();
  }
}

// 事件绑定集中在一起，阅读时可以从用户动作追踪到上面的处理函数。
$('chat-form').addEventListener('submit', event => {
  event.preventDefault(); if (state.busy) state.controller.abort(); else send();
});
$('prompt').addEventListener('input', () => {
  $('prompt').style.height = 'auto'; $('prompt').style.height = Math.min($('prompt').scrollHeight, 180) + 'px'; updateControls();
});
$('prompt').addEventListener('keydown', event => {
  // isComposing 避免中文输入法按回车选词时误发消息。
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault(); if (!state.busy) send();
  }
});
$('new-chat').onclick = newChat;
$('search').oninput = renderHistory;
$('menu-button').onclick = () => setSidebar(true);
$('backdrop').onclick = () => setSidebar(false);
$('thinking-button').onclick = () => {
  state.thinking = !state.thinking; $('thinking-button').setAttribute('aria-pressed', String(state.thinking));
};
document.querySelectorAll('.suggestion').forEach(button => button.onclick = () => {
  $('prompt').value = button.dataset.prompt; $('prompt').dispatchEvent(new Event('input')); $('prompt').focus();
});
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); newChat(); }
  if (event.key === 'Escape') setSidebar(false);
});
$('settings-button').onclick = () => $('settings-dialog').showModal();
$('close-settings').onclick = () => $('settings-dialog').close();
$('clear-history').onclick = () => {
  if (state.busy) return toast('请先停止当前回复。');
  if (!confirm('确定清空全部本地对话？此操作无法撤销。')) return;
  state.chats = []; state.currentId = null; persist(); render(); toast('本地对话已清空');
};
$('theme-button').onclick = () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('dawenzi.theme', theme); } catch { /* 主题仍可在当前页面使用。 */ }
};
$('export-button').onclick = () => {
  const chat = currentChat(); if (!chat?.messages.length) return toast('还没有可导出的对话。');
  const markdown = '# ' + chat.title + '\n\n' + chat.messages.map(m =>
    `## ${m.role === 'user' ? '我' : '大蚊子学agent'}\n\n${m.content}${m.error ? '\n\n> ' + m.error : ''}`).join('\n\n');
  const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url;
  a.download = chat.title.replace(/[\\/:*?"<>|]/g, '_') + '.md'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

async function initialize() {
  try { document.documentElement.dataset.theme = localStorage.getItem('dawenzi.theme') || 'light'; } catch { /* 可用内存状态继续。 */ }
  state.currentId = state.chats.find(c => c.messages.length)?.id || null; render();
  try {
    const config = await getConfig();
    $('model-name').textContent = config.model;
    $('connection').textContent = config.configured ? '服务已就绪' : '等待配置密钥';
    $('connection').classList.toggle('ready', config.configured);
    $('config-description').textContent = `${config.model} · ${config.configured ? '已配置密钥' : '尚未配置密钥'}`;
    if (!config.configured) notice('开始前，请在项目 .env 文件中填写 DEEPSEEK_API_KEY，然后重启后端。');
  } catch {
    $('connection').textContent = '后端未连接';
    notice('暂时无法连接后端，请确认 FastAPI 服务已经启动，并从服务地址打开网页。');
  }
}
initialize();
