// 文档渲染共用工具: 基于 marked 的完整 GFM Markdown 渲染 (标题/列表/表格/引用/代码块/
// 行内强调/链接/图片等), 以及代码块与剪贴板辅助。
import { marked } from 'marked';
import { el } from '../ui/ui';

const LIST_ITEM_RE = /^\s*(?:[-*+]|\d+[.)])\s+/;

/** 改写 Markdown 产出的链接与代码块, 使其融入手册样式与 hash 路由。 */
function decorateMarkdown(root: HTMLElement): void {
  root.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('#')) {
      // 文档内锚点链接 (#ref) 统一映射到手册页面 deep link
      a.setAttribute('href', `#/manual?doc=${encodeURIComponent(href.slice(1))}`);
      a.classList.add('doc-link');
    } else if (/^(?:https?:)?\/\//i.test(href)) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
  });
  root.querySelectorAll('pre').forEach((pre) => pre.classList.add('manual-code'));
}

/** 渲染完整 Markdown 块级语法 (支持 GFM: 列表/表格/删除线/任务列表/围栏代码块等)。 */
export function renderMarkdown(markdown: string): HTMLElement {
  const root = el('div', { class: 'markdown-body' });
  const html = marked.parse(markdown, { gfm: true, breaks: false, async: false }) as string;
  root.innerHTML = html;
  decorateMarkdown(root);
  return root;
}

/** 把文档中的段落数组拼成 Markdown: 连续列表项之间用单换行合为一个列表,
 *  其余段落之间用空行分隔。 */
export function paragraphsToMarkdown(paragraphs: string[]): string {
  let out = '';
  paragraphs.forEach((p, i) => {
    if (i === 0) {
      out = p;
      return;
    }
    const prev = paragraphs[i - 1];
    const bothListItems = LIST_ITEM_RE.test(prev) && LIST_ITEM_RE.test(p);
    out += bothListItems ? '\n' : '\n\n';
    out += p;
  });
  return out;
}

/** 渲染多段正文 (按 Markdown 块级语义解析, 支持列表等块级语法)。 */
export function renderMarkdownParagraphs(paragraphs: string[]): HTMLElement {
  return renderMarkdown(paragraphsToMarkdown(paragraphs));
}

/** 行内 Markdown 渲染 (`code` / **bold** / *italic* / ~~del~~ / 链接等)。 */
export function renderInline(text: string): HTMLElement {
  const root = el('span', { class: 'md-inline' });
  const html = marked.parseInline(text, { gfm: true, breaks: false, async: false }) as string;
  root.innerHTML = html;
  decorateMarkdown(root);
  return root;
}

export function renderList(items: string[]): HTMLElement {
  const ul = el('ul', { class: 'doc-list' });
  for (const item of items) ul.append(el('li', {}, [renderInline(item)]));
  return ul;
}

/** Copy text to clipboard with a transient visual confirmation. */
export function copyToClipboard(text: string, btn: HTMLElement): void {
  void navigator.clipboard?.writeText(text).then(() => {
    const prev = btn.textContent ?? '';
    btn.textContent = '已复制';
    window.setTimeout(() => {
      btn.textContent = prev;
    }, 1200);
  });
}

export function codeBlock(code: string, opts: { copy?: boolean } = {}): HTMLElement {
  const pre = el('pre', { class: 'manual-code', text: code });
  if (!opts.copy) return pre;
  const btn = el('button', { class: 'btn btn-small code-copy-btn', text: '复制', type: 'button' });
  btn.addEventListener('click', () => copyToClipboard(code, btn));
  return el('div', { class: 'code-block' }, [pre, btn]);
}
