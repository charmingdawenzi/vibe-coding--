/**
 * 可读的 Markdown 子集渲染器：段落、标题、列表、引用、代码、粗体和链接。
 * 所有文字通过 textContent / createTextNode 写入，不执行模型返回的 HTML。
 * 不声称实现完整 CommonMark；未来可在此统一替换成熟解析器 + HTML 消毒器。
 */
function inline(parent, text) {
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^\s)]+\))/g;
  let start = 0;
  for (const match of text.matchAll(pattern)) {
    parent.append(document.createTextNode(text.slice(start, match.index)));
    const token = match[0];
    if (token.startsWith('`')) {
      const node = document.createElement('code'); node.textContent = token.slice(1, -1); parent.append(node);
    } else if (token.startsWith('**')) {
      const node = document.createElement('strong'); node.textContent = token.slice(2, -2); parent.append(node);
    } else {
      const [, label, url] = token.match(/^\[(.*?)\]\((.*?)\)$/);
      // javascript:、data: 等协议不会生成可点击链接。
      if (/^https?:\/\//i.test(url)) {
        const node = document.createElement('a'); node.textContent = label;
        node.href = url; node.target = '_blank'; node.rel = 'noopener noreferrer'; parent.append(node);
      } else parent.append(document.createTextNode(label));
    }
    start = match.index + token.length;
  }
  parent.append(document.createTextNode(text.slice(start)));
}

export function renderMarkdown(text) {
  const fragment = document.createDocumentFragment();
  const lines = text.split('\n');
  let paragraph = [], list = null;
  const flush = () => {
    if (paragraph.length) {
      const p = document.createElement('p');
      paragraph.forEach((line, i) => { if (i) p.append(document.createElement('br')); inline(p, line); });
      fragment.append(p); paragraph = [];
    }
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('```')) {
      flush(); const language = line.slice(3).trim(); const codeLines = [];
      while (++i < lines.length && !lines[i].startsWith('```')) codeLines.push(lines[i]);
      const pre = document.createElement('pre'), code = document.createElement('code');
      code.textContent = codeLines.join('\n'); if (language) pre.setAttribute('aria-label', language + ' 代码');
      pre.append(code); fragment.append(pre); continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    const item = line.match(/^\s*([-*]|\d+\.)\s+(.+)$/);
    if (!line.trim()) { flush(); continue; }
    if (heading) {
      flush(); const node = document.createElement(`h${Math.min(heading[1].length + 1, 6)}`);
      inline(node, heading[2]); fragment.append(node);
    } else if (item) {
      if (paragraph.length) flush();
      const type = /^\d/.test(item[1]) ? 'ol' : 'ul';
      if (!list || list.tagName.toLowerCase() !== type) { list = document.createElement(type); fragment.append(list); }
      const li = document.createElement('li'); inline(li, item[2]); list.append(li);
    } else if (line.startsWith('> ')) {
      flush(); const node = document.createElement('blockquote'); inline(node, line.slice(2)); fragment.append(node);
    } else { list = null; paragraph.push(line); }
  }
  flush(); return fragment;
}
