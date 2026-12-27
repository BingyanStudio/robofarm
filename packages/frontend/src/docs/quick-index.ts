// 右侧“索引”: 通过 Tab 切换查看无人机操作与作物的简明概览, 点击条目进入完整手册。
import { el } from '../ui/ui';
import { icon } from '../ui/icon';
import { CROPS, DOC_OPERATIONS, cropDocEntries } from '@robofarm/shared';
import { loadSprites } from '../core/sprites';
import { pageHref } from './manual-catalog';
import { rememberManualOrigin } from '../core/nav-origin';

let openInSidebar: ((ref: string) => void) | null = null;

/** 教程等处的 API 链接: 操作/作物打开右侧索引并定位; 其它条目直接进入完整手册。 */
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
      onClick: () => rememberManualOrigin(),
    },
    children,
  ) as HTMLAnchorElement;
}

type QuickTab = 'ops' | 'crops';

/** 操作签名: Xxx(args) — 参数名来自文档条目的 params (如 Move(to) / Plant(crop)) */
function opSignature(op: (typeof DOC_OPERATIONS)[number]): string {
  const args = (op.params ?? []).map((p) => {
    const m = p.match(/^`([^`]+)`/);
    if (m) return m[1];
    return p.split(/[:：]/)[0].replace(/`/g, '').trim();
  });
  return `${op.name}(${args.join(', ')})`;
}

function buildQuickContent(): { el: HTMLElement; setTab: (tab: QuickTab) => void } {
  const wrap = el('div', { class: 'quick-index' });
  const scroll = el('div', { class: 'quick-index-scroll' });

  const opsPanel = el('div', { class: 'quick-panel', 'data-quick-panel': 'ops' }, [
    el(
      'div',
      { class: 'quick-op-list' },
      DOC_OPERATIONS.map((op) =>
        quickDocLink(op.id, 'quick-op', [
          el('span', { class: 'quick-op-name', text: opSignature(op) }),
          el('span', { class: 'quick-op-summary', text: op.summary ?? op.desc }),
        ]),
      ),
    ),
  ]);

  const crops = el('div', { class: 'quick-crop-list' });
  for (const entry of cropDocEntries()) {
    const cfg = Object.values(CROPS).find((c) => c.name === entry.name);
    const iconEl = el('img', {
      class: 'quick-crop-icon',
      alt: '',
      src: '/sprites/crop_placeholder.svg',
    });
    if (cfg) {
      void loadSprites().then((s) => {
        const stages = s.crops[cfg.type];
        if (stages && stages.length > 0) iconEl.src = stages[stages.length - 1].src;
      });
    }
    const codeName = entry.code ?? entry.def;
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
  const cropsPanel = el('div', { class: 'quick-panel', 'data-quick-panel': 'crops' }, [crops]);
  scroll.append(opsPanel, cropsPanel);

  const tabButtons: Record<QuickTab, HTMLButtonElement> = {
    ops: el('button', {
      class: 'quick-index-tab active',
      type: 'button',
      text: '无人机操作',
      onClick: () => setTab('ops'),
    }) as HTMLButtonElement,
    crops: el('button', {
      class: 'quick-index-tab',
      type: 'button',
      text: '作物',
      onClick: () => setTab('crops'),
    }) as HTMLButtonElement,
  };
  const tabs = el('div', { class: 'quick-index-tabs' }, [tabButtons.ops, tabButtons.crops]);

  function setTab(tab: QuickTab): void {
    tabButtons.ops.classList.toggle('active', tab === 'ops');
    tabButtons.crops.classList.toggle('active', tab === 'crops');
    opsPanel.style.display = tab === 'ops' ? '' : 'none';
    cropsPanel.style.display = tab === 'crops' ? '' : 'none';
    scroll.scrollTop = 0;
  }

  wrap.append(
    tabs,
    scroll,
    el('div', { class: 'quick-index-foot' }, [
      el('a', {
        class: 'quick-tool-link',
        href: pageHref('overview'),
        text: 'MCP 接入',
        onClick: () => rememberManualOrigin(),
      }),
    ]),
  );
  setTab('ops');
  return { el: wrap, setTab };
}

/** 挂载右侧索引 (折叠状态由右侧 edge 按钮控制) */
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
  const head = el('div', { class: 'api-sidebar-head' }, [el('h3', { text: '索引' }), closeBtn]);
  const content = buildQuickContent();
  const body = el('div', { class: 'api-sidebar-body quick-index-body' }, [content.el]);
  const toggle = el('button', { class: 'api-toggle', title: '索引' }, [icon('book', 26)]);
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
      // 索引不含函数/类型等条目时直接进入完整手册
      rememberManualOrigin();
      location.hash = pageHref(ref);
      return;
    }
    setOpen(true);
    const panel = target.closest<HTMLElement>('[data-quick-panel]')?.dataset.quickPanel;
    content.setTab(panel === 'crops' ? 'crops' : 'ops');
    requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      highlightTarget(target);
    });
  };

  // 返回「首次访问自动展开」控制句柄
  return () => setOpen(true);
}
