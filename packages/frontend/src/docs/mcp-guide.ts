// MCP / Agent 接入卡片，展示在完整手册的“接入”页。
import { el, button } from '../ui/ui';
import { copyToClipboard, codeBlock } from './doc-format';

export function mcpGuide(): HTMLElement {
  const envBase = (import.meta.env.VITE_MCP_BASE as string | undefined)?.trim();
  const origin = envBase ? new URL(envBase).origin : location.origin;
  const llmUrl = new URL('/llms.txt', origin).href;
  const httpUrl = new URL('/mcp', origin).href;

  const item = (title: string, desc: string, url: string, copyLabel: string): HTMLElement => {
    const btn = button(copyLabel, () => undefined, { class: 'btn btn-small' });
    btn.addEventListener('click', () => copyToClipboard(url, btn));
    return el('div', { class: 'mcp-method' }, [
      el('div', { class: 'mcp-method-head' }, [
        el('span', { class: 'mcp-method-title', text: title }),
        btn,
      ]),
      el('p', { class: 'mcp-method-desc', text: desc }),
      codeBlock(url),
    ]);
  };

  return el('div', { class: 'manual mcp-guide' }, [
    el('p', { class: 'mcp-guide-lead', text: '不想亲自 Coding? 让 Agent 帮你!' }),
    item('llms.txt · 最简单', '把链接交给 AI, 它可直接获取游戏文档', llmUrl, '复制链接'),
    item('MCP · HTTP', '使用 MCP 接入, 获取文档并直接提交代码', httpUrl, '复制地址'),
    el('p', { class: 'hint' }, [
      'MCP 工具与资源说明见 ',
      el('a', {
        class: 'doc-link',
        href: '/llms.txt',
        target: '_blank',
        rel: 'noopener noreferrer',
        text: '/llms.txt',
      }),
      '；纯 Markdown 版后端 API 文档见 ',
      el('a', {
        class: 'doc-link',
        href: '/api-docs',
        target: '_blank',
        rel: 'noopener noreferrer',
        text: '/api-docs',
      }),
      '。',
    ]),
  ]);
}
