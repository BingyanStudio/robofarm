// 文档渲染共用的小工具: 内联 Markdown 子集、列表、代码块与复制按钮。
import { el } from '../ui/ui';

/** 把文档中的 `code` / **bold** / *italic* / [text](#ref) 渲染为 DOM。
 *  内部链接统一指向完整手册页面 (#/manual?doc=ref)。 */
export function renderInline(text: string): HTMLElement {
  const tokens = text
    .split(/(`[^`]*`|\[[^\]]*\]\(#[^)]*\)|\*\*[^*]+\*\*|\*[^*]+\*)/g)
    .filter(Boolean);
  const out: (Node | string)[] = [];
  for (const tok of tokens) {
    if (tok.startsWith('`') && tok.endsWith('`')) {
      out.push(el('code', { text: tok.slice(1, -1) }));
    } else if (tok.startsWith('**') && tok.endsWith('**')) {
      out.push(el('strong', { text: tok.slice(2, -2) }));
    } else if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 1) {
      out.push(el('em', { text: tok.slice(1, -1) }));
    } else if (tok.startsWith('[')) {
      const m = tok.match(/^\[([^\]]*)\]\(#([^)]*)\)$/);
      if (m) {
        out.push(
          el('a', {
            class: 'doc-link',
            href: `#/manual?doc=${encodeURIComponent(m[2])}`,
            text: m[1],
          }),
        );
      } else {
        out.push(document.createTextNode(tok));
      }
    } else {
      out.push(document.createTextNode(tok));
    }
  }
  return el('span', {}, out);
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

export function ruleParagraph(text: string): HTMLElement {
  const m = text.match(/^([^:：]{1,12}?)\s*[:：]\s*(.+)$/s);
  const p = el('p', { class: 'rule-card-p' });
  if (m) {
    p.append(el('span', { class: 'rule-label', text: m[1].trim() }));
    p.append(renderInline(m[2]));
  } else {
    p.append(renderInline(text));
  }
  return p;
}

export function ruleSection(
  rs: { title: string; paragraphs: string[] },
  asPage = false,
): HTMLElement {
  return el('div', { class: 'rule-card' + (asPage ? ' rule-card-page' : '') }, [
    el('h3', { class: 'rule-card-title', text: rs.title }),
    ...rs.paragraphs.map(ruleParagraph),
  ]);
}
