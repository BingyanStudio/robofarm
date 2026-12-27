// 右侧“快速索引”: 只提供无人机操作与作物的简明概览, 点击条目进入完整手册。
import { el } from '../ui/ui';
import { icon } from '../ui/icon';
import { CROPS, DOC_OPERATIONS, cropDocEntries } from '@robofarm/shared';
import { loadSprites } from '../core/sprites';
import { pageHref } from './manual-catalog';

let openInSidebar: ((ref: string) => void) | null = null;

/** 教程等处的 API 链接: 操作/作物打开右侧快速索引并定位; 其它条目直接进入完整手册。 */
export function openApiDoc(ref: string): void {
  openInSidebar?.(ref);
}

function quickDocLink(
  id: string,
  className: string,
  children: (Node | string)[],
): HTMLAnchorElement {
  return el(
    'a',
    {
      class: className,
      href: pageHref(id),
      'data-doc-id': id,
      'data-ref': id,
    },
    children,
  ) as HTMLAnchorElement;
}

function buildQuickContent(): HTMLElement {
  const wrap = el('div', { class: 'quick-index' });
  const scroll = el('div', { class: 'quick-index-scroll' });

  const opsSection = el('section', { class: 'quick-section' }, [
    el('h4', { class: 'quick-section-title', text: '无人机操作' }),
    el(
      'div',
      { class: 'quick-op-list' },
      DOC_OPERATIONS.map((op) =>
        quickDocLink(op.id, 'quick-op', [
          el('span', { class: 'quick-op-name', text: op.name }),
          el('span', { class: 'quick-op-summary', text: op.summary ?? op.desc }),
        ]),
      ),
    ),
  ]);
  scroll.append(opsSection);

  const crops = el('div', { class: 'quick-crop-list' });
  for (const entry of cropDocEntries()) {
    const cfg = Object.values(CROPS).find((c) => c.name === entry.name);
    const iconEl = el('img', { class: 'quick-crop-icon', alt: '' });
    if (cfg) {
      void loadSprites().then((s) => {
        const stages = s.crops[cfg.type];
        if (stages && stages.length > 0) iconEl.src = stages[stages.length - 1].src;
      });
    }
    const codeName = entry.def.replace(/^代码名: `|`$/g, '');
    const tags = (entry.params ?? []).map((p) => el('span', { class: 'quick-crop-tag', text: p }));
    crops.append(
      quickDocLink(entry.id, 'quick-crop', [
        iconEl,
        el('span', { class: 'quick-crop-body' }, [
          el('span', { class: 'quick-crop-head' }, [
            el('span', { class: 'quick-crop-name', text: entry.name }),
            el('code', { class: 'quick-crop-code', text: codeName }),
          ]),
          el('span', { class: 'quick-crop-tags' }, tags),
          el('span', { class: 'quick-crop-desc', text: entry.summary ?? entry.desc }),
        ]),
      ]),
    );
  }
  scroll.append(
    el('section', { class: 'quick-section' }, [
      el('h4', { class: 'quick-section-title', text: '作物' }),
      crops,
    ]),
  );

  wrap.append(
    scroll,
    el('div', { class: 'quick-index-foot' }, [
      el('a', { class: 'btn btn-small quick-full-link', href: '#/manual', text: '打开完整手册' }),
      el('a', { class: 'quick-tool-link', href: pageHref('integration'), text: 'MCP 接入' }),
    ]),
  );
  return wrap;
}

/** 挂载右侧快速索引 (折叠状态由右侧 edge 按钮控制) */
export function mountQuickIndex(): () => void {
  const sidebar = el('div', { class: 'api-sidebar quick-sidebar' });
  const closeBtn = el(
    'button',
    {
      class: 'btn btn-small',
      title: '关闭',
      onClick: () => setOpen(false),
    },
    [icon('close', 14)],
  );
  const head = el('div', { class: 'api-sidebar-head' }, [el('h3', { text: '快速索引' }), closeBtn]);
  const body = el('div', { class: 'api-sidebar-body quick-index-body' }, [buildQuickContent()]);
  const toggle = el('button', { class: 'api-toggle', title: '快速索引' }, [icon('book', 26)]);
  sidebar.append(toggle, head, body);
  document.body.append(sidebar);

  let open = false;
  function setOpen(v: boolean): void {
    open = v;
    sidebar.classList.toggle('open', v);
    toggle.classList.toggle('active', v);
  }
  toggle.addEventListener('click', () => setOpen(!open));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) setOpen(false);
  });

  let jumpTimer: number | null = null;
  function highlightTarget(target: HTMLElement): void {
    if (jumpTimer !== null) window.clearTimeout(jumpTimer);
    target.classList.remove('doc-jump-highlight');
    void target.offsetWidth;
    target.classList.add('doc-jump-highlight');
    jumpTimer = window.setTimeout(() => {
      target.classList.remove('doc-jump-highlight');
      jumpTimer = null;
    }, 1200);
  }

  openInSidebar = (ref: string) => {
    const candidates = [...body.querySelectorAll<HTMLElement>('[data-doc-id]')];
    const target = candidates.find((node) => node.getAttribute('data-doc-id') === ref);
    if (!target) {
      // 快速索引不含函数/类型等条目时直接进入完整手册
      location.hash = pageHref(ref);
      return;
    }
    setOpen(true);
    requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      highlightTarget(target);
    });
  };

  // 返回「首次访问自动展开」控制句柄
  return () => setOpen(true);
}
