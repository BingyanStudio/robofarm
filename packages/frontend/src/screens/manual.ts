// 完整文档前端 (#/manual): 左侧目录 + 搜索 (游戏 / 服务两个分区), 右侧渲染文档,
// 操作文档页内嵌可循环播放的小场景。
// 同一路由下切换文档时通过句柄 update() 只刷新右侧内容, 侧边栏 DOM 与滚动位置保持不变。
import { el, button, setTopbarBack } from '../ui/ui';
import { icon } from '../ui/icon';
import {
  API_DOC_CONVENTIONS,
  API_DOC_GROUPS,
  CROPS,
  DOC_OVERVIEW,
  TILES,
  TileType,
  type ApiDocEndpoint,
  type DocParagraphSection,
} from '@robofarm/shared';
import {
  MANUAL_NAV_GROUPS,
  MANUAL_SECTIONS,
  MANUAL_PAGES,
  adjacentPages,
  defaultManualPageId,
  manualPageById,
  pageHref,
  type ManualPage,
} from '../docs/manual-catalog';
import {
  codeBlock,
  renderInline,
  renderList,
  renderMarkdown,
  renderMarkdownParagraphs,
} from '../docs/doc-format';
import { mcpGuide } from '../docs/mcp-guide';
import { mountScenePlayer } from '../docs/scene-player';
import { renderDocFacts } from '../docs/doc-facts';
import { takePendingManualBack } from '../core/nav-origin';
import { loadSprites } from '../core/sprites';
import { methodColor } from '../core/theme';
import gsap from 'gsap';

export interface ManualScreenHandle {
  update(params: URLSearchParams): boolean;
  dispose(): void;
}

function resolvePage(params: URLSearchParams): ManualPage {
  return (
    manualPageById(params.get('doc')) ??
    manualPageById(defaultManualPageId(params.get('section'))) ??
    manualPageById('overview')!
  );
}

export function manualScreen(root: HTMLElement, params: URLSearchParams): ManualScreenHandle {
  root.replaceChildren();
  const backTarget = takePendingManualBack();
  if (backTarget && backTarget !== '#/menu') {
    setTopbarBack(backTarget, '返回上一页');
  } else {
    setTopbarBack('#/menu', '返回菜单');
  }

  let currentPage = resolvePage(params);
  let activeSection = currentPage.section;
  let pageCleanups: (() => void)[] = [];

  function cleanupPage(): void {
    for (const fn of pageCleanups) {
      try {
        fn();
      } catch {
        // ignore cleanup errors
      }
    }
    pageCleanups = [];
  }

  const sidebar = el('aside', { class: 'manual-sidebar' });
  const main = el('main', { class: 'manual-main' });
  const content = el('article', { class: 'manual-content' });
  const layout = el('div', { class: 'manual-page' }, [sidebar, main]);
  root.append(layout);

  // ---- Sidebar (built once; never rebuilt on internal navigation) ----
  const searchInput = el('input', {
    class: 'manual-search',
    type: 'search',
    placeholder: '搜索文档…',
    'aria-label': '搜索文档',
  }) as HTMLInputElement;

  function switchSection(sectionId: ManualPage['section']): void {
    const entry = MANUAL_SECTIONS.find((s) => s.id === sectionId);
    if (!entry) return;
    activeSection = sectionId;
    for (const [sid, btn] of sectionTabEls) btn.classList.toggle('active', sid === sectionId);
    applyNavFilter();
    if (currentPage.section !== sectionId) {
      location.hash = pageHref(entry.entryPageId);
    }
  }

  const sectionTabEls = new Map<string, HTMLButtonElement>();
  const sectionTabs = el(
    'div',
    { class: 'manual-section-tabs' },
    MANUAL_SECTIONS.map((s) => {
      const btn = el('button', {
        class: 'manual-section-tab' + (currentPage.section === s.id ? ' active' : ''),
        type: 'button',
        text: s.title,
        onClick: () => switchSection(s.id),
      }) as HTMLButtonElement;
      sectionTabEls.set(s.id, btn);
      return btn;
    }),
  );

  const navEl = el('nav', { class: 'manual-nav', 'aria-label': '文档目录' });
  const pageEls = new Map<string, HTMLAnchorElement>();
  const collapsedGroups = new Set<string>();
  const groupEls: {
    id: string;
    group: HTMLElement;
    body: HTMLElement;
    toggle: HTMLButtonElement;
    pageIds: string[];
    section: ManualPage['section'];
  }[] = [];
  for (const g of MANUAL_NAV_GROUPS) {
    const group = el('section', { class: 'manual-nav-group' });
    const toggle = el('button', {
      class: 'manual-nav-title',
      type: 'button',
      text: g.title,
      'aria-expanded': 'true',
      onClick: () => {
        if (collapsedGroups.has(g.id)) collapsedGroups.delete(g.id);
        else collapsedGroups.add(g.id);
        applyNavFilter();
      },
    }) as HTMLButtonElement;
    const list = el('div', { class: 'manual-nav-items' });
    for (const p of g.pages) {
      let cnLabel: string | null = null;
      let codeId: string | null = null;
      if (g.id === 'operations' && p.entry) {
        cnLabel = p.entry.label ?? p.entry.name;
        codeId = p.entry.name;
      } else if ((g.id === 'crops' || g.id === 'tiles') && p.entry?.code) {
        cnLabel = p.entry.name;
        codeId = p.entry.code;
      }
      const isCoded = cnLabel !== null && codeId !== null;
      const children: (Node | string)[] = isCoded
        ? [
            el('span', { class: 'manual-nav-cn', text: cnLabel! }),
            el('code', { class: 'manual-nav-code', text: codeId! }),
          ]
        : [p.title];
      const a = el(
        'a',
        {
          class:
            'manual-nav-item' +
            (isCoded ? ' manual-nav-item--coded' : '') +
            (p.id === currentPage.id ? ' active' : ''),
          href: pageHref(p.id),
          'data-page-id': p.id,
        },
        children,
      ) as HTMLAnchorElement;
      pageEls.set(p.id, a);
      list.append(a);
    }
    group.append(toggle, list);
    navEl.append(group);
    groupEls.push({
      id: g.id,
      group,
      body: list,
      toggle,
      pageIds: g.pages.map((p) => p.id),
      section: g.section,
    });
  }

  function applyNavFilter(): void {
    const q = searchInput.value.trim().toLowerCase();
    for (const { id, group, body, toggle, pageIds, section } of groupEls) {
      let visibleCount = 0;
      for (const pageId of pageIds) {
        const p = MANUAL_PAGES.find((x) => x.id === pageId);
        const show = !q || (p?.searchText.includes(q) ?? false);
        const a = pageEls.get(pageId);
        if (a) a.style.display = show ? '' : 'none';
        if (show) visibleCount++;
      }
      const inSection = section === activeSection && visibleCount > 0;
      const expanded = inSection && (q ? true : !collapsedGroups.has(id));
      group.style.display = inSection ? '' : 'none';
      body.style.display = expanded ? '' : 'none';
      group.classList.toggle('collapsed', !expanded);
      toggle.setAttribute('aria-expanded', String(expanded));
    }
  }

  searchInput.addEventListener('input', () => applyNavFilter());

  // 顶部 Tab + 搜索框固定在导航滚动区上方; 仅下方章节列表滚动。
  const sidebarTop = el('div', { class: 'manual-sidebar-top' }, [
    sectionTabs,
    el('div', { class: 'manual-search-wrap' }, [searchInput]),
  ]);
  sidebar.append(sidebarTop, navEl);

  // ---- Main content (rebuilt per page) ----
  const mobileToggle = button('目录', () => sidebar.classList.toggle('open'), {
    class: 'btn btn-small manual-mobile-toggle',
  });
  main.append(el('div', { class: 'manual-main-top' }, [mobileToggle]), content);

  function scrollActiveNavIntoView(): void {
    const active = navEl.querySelector<HTMLElement>('.manual-nav-item.active');
    if (!active) return;
    const navRect = navEl.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    if (itemRect.width === 0 && itemRect.height === 0) return;
    const margin = 8;
    if (itemRect.top < navRect.top + margin) {
      navEl.scrollTop -= navRect.top + margin - itemRect.top;
    } else if (itemRect.bottom > navRect.bottom - margin) {
      navEl.scrollTop += itemRect.bottom - (navRect.bottom - margin);
    }
  }

  function updateActiveNav(page: ManualPage): void {
    activeSection = page.section;
    // 跳转后展开包含当前条目的分组, 保证选中项可见
    const activeGroup = groupEls.find((g) => g.pageIds.includes(page.id));
    if (activeGroup) collapsedGroups.delete(activeGroup.id);
    for (const [id, a] of pageEls) a.classList.toggle('active', id === page.id);
    for (const [sid, btn] of sectionTabEls) btn.classList.toggle('active', sid === page.section);
    applyNavFilter();
    // 等布局更新后让左侧导航滚动到选中条目 (只滚导航区, 不影响固定头部)
    requestAnimationFrame(scrollActiveNavIntoView);
  }

  function ruleSectionContent(rs: DocParagraphSection, withTitle = true): HTMLElement[] {
    const nodes: HTMLElement[] = [];
    if (withTitle) nodes.push(el('h2', { class: 'manual-h2', text: rs.title }));
    nodes.push(renderMarkdownParagraphs(rs.paragraphs));
    if (rs.sceneId) {
      const player = mountScenePlayer(rs.sceneId, undefined, { showCode: false });
      pageCleanups.push(player.dispose);
      nodes.push(player.el);
    }
    return nodes;
  }

  function renderPage(page: ManualPage): void {
    cleanupPage();
    content.replaceChildren();

    const pageHeader = el('header', { class: 'manual-page-header' });
    const sectionTitle = MANUAL_SECTIONS.find((s) => s.id === page.section)?.title ?? '';
    pageHeader.append(
      el('div', { class: 'manual-breadcrumb', text: `${sectionTitle} / ${page.groupTitle}` }),
      el('div', { class: 'manual-title-row' }, [
        el('h1', { class: 'manual-h1', text: page.title }),
        page.kind === 'endpoint' && page.endpoint
          ? el('span', {
              class: 'api-method',
              text: page.endpoint.method,
              style: `background: ${methodColor(page.endpoint.method)}`,
            })
          : el('span'),
      ]),
    );
    content.append(pageHeader);

    if (page.kind === 'overview') content.append(...renderOverview());
    else if (page.kind === 'entry' && page.entry) content.append(...renderEntry(page, page.entry));
    else if (page.kind === 'rules' && page.rules) {
      content.append(
        el(
          'div',
          { class: 'manual-rules' },
          page.rules.map((rs) =>
            el('section', { class: 'manual-rule-section' }, ruleSectionContent(rs)),
          ),
        ),
      );
    } else if (page.kind === 'rule' && page.rule) {
      content.append(
        el('div', { class: 'manual-rule-page' }, ruleSectionContent(page.rule, false)),
      );
    } else if (page.kind === 'api-conventions') content.append(...renderApiConventions());
    else if (page.kind === 'endpoint' && page.endpoint)
      content.append(...renderEndpoint(page, page.endpoint));

    const { prev, next } = adjacentPages(page.id);
    if (prev || next) {
      content.append(
        el('nav', { class: 'manual-pager', 'aria-label': '上一篇/下一篇' }, [
          prev
            ? el('a', { class: 'manual-pager-link prev', href: pageHref(prev.id) }, [
                el('span', { class: 'manual-pager-dir', text: '← 上一篇' }),
                el('span', { class: 'manual-pager-title', text: prev.title }),
              ])
            : el('span'),
          next
            ? el('a', { class: 'manual-pager-link next', href: pageHref(next.id) }, [
                el('span', { class: 'manual-pager-dir', text: '下一篇 →' }),
                el('span', { class: 'manual-pager-title', text: next.title }),
              ])
            : el('span'),
        ]),
      );
    }
    updateActiveNav(page);
    main.scrollTop = 0;
    gsap.fromTo(
      content,
      { opacity: 0, y: 8 },
      { opacity: 1, y: 0, duration: 0.18, ease: 'power2.out' },
    );
  }

  function renderEntry(page: ManualPage, entry: NonNullable<ManualPage['entry']>): HTMLElement[] {
    const nodes: HTMLElement[] = [];
    if (page.groupId === 'crops') {
      const cfg = Object.values(CROPS).find((c) => c.name === entry.name);
      const img = el('img', {
        class: 'manual-crop-icon',
        alt: '',
        src: '/sprites/crop_placeholder.svg',
      });
      if (cfg) {
        void loadSprites().then((s) => {
          const stages = s.crops[cfg.type];
          if (stages && stages.length > 0) img.src = stages[stages.length - 1].src;
        });
      }
      nodes.push(el('div', { class: 'manual-crop-head' }, [img, renderMarkdown(entry.desc)]));
    } else if (page.groupId === 'tiles') {
      const type = entry.id.replace(/^tile-/, '') as TileType;
      const cfg = TILES[type];
      const img = el('img', { class: 'manual-crop-icon', alt: '' });
      if (cfg) {
        void loadSprites().then((s) => {
          const tile = s.tiles[cfg.sprite];
          if (tile) img.src = tile.src;
        });
      }
      nodes.push(el('div', { class: 'manual-crop-head' }, [img, renderMarkdown(entry.desc)]));
    } else {
      nodes.push(renderMarkdown(entry.desc));
    }

    nodes.push(
      el('div', { class: 'manual-def' }, [
        el('span', { class: 'manual-label', text: '签名' }),
        el('code', { text: entry.def }),
      ]),
    );

    if ((page.groupId === 'crops' || page.groupId === 'tiles') && entry.facts?.length) {
      nodes.push(
        el('section', { class: 'manual-block' }, [
          el('h2', { class: 'manual-h2', text: '属性' }),
          renderDocFacts(entry.facts),
        ]),
      );
    } else if (entry.params && entry.params.length > 0) {
      nodes.push(
        el('section', { class: 'manual-block' }, [
          el('h2', { class: 'manual-h2', text: '参数' }),
          renderList(entry.params),
        ]),
      );
    }
    if (entry.returns) {
      nodes.push(
        el('section', { class: 'manual-block' }, [
          el('h2', { class: 'manual-h2', text: '返回值' }),
          el('p', {}, [renderInline(entry.returns)]),
        ]),
      );
    }
    // 示例统一为一个区块: 有场景时以场景 (含右侧代码) 为示例, 不再重复展示 entry.example
    if (entry.sceneId) {
      const player = mountScenePlayer(entry.sceneId, entry.id);
      pageCleanups.push(player.dispose);
      nodes.push(
        el('section', { class: 'manual-block' }, [
          el('h2', { class: 'manual-h2', text: '示例' }),
          player.el,
        ]),
      );
    } else if (entry.example) {
      nodes.push(
        el('section', { class: 'manual-block' }, [
          el('h2', { class: 'manual-h2', text: '示例' }),
          codeBlock(entry.example, { copy: true }),
        ]),
      );
    }
    return nodes;
  }

  // Initial page render (updateActiveNav schedules scrolling the selected item into view).
  renderPage(currentPage);

  return {
    update(nextParams: URLSearchParams): boolean {
      const next = resolvePage(nextParams);
      if (next.id === currentPage.id) return true;
      currentPage = next;
      renderPage(next);
      return true;
    },
    dispose(): void {
      cleanupPage();
    },
  };
}

function renderOverview(): HTMLElement[] {
  const nodes: HTMLElement[] = [renderMarkdownParagraphs(DOC_OVERVIEW.paragraphs)];
  const cards = el('div', { class: 'manual-card-grid' });
  const sections = [
    {
      id: 'doc-Move',
      title: '无人机操作',
      desc: 'Move / Teleport / Plant / Harvest 等全部操作与示例场景',
    },
    {
      id: 'doc-getSelf',
      title: 'API 函数',
      desc: 'getSelf / getTile / getCrop / getDrone 等读取接口',
    },
    { id: 'crop-strawberry', title: '作物图鉴', desc: '成本、收益、生长周期、需水与可种地块' },
  ];
  for (const s of sections) {
    cards.append(
      el('a', { class: 'manual-entry-card', href: pageHref(s.id) }, [
        el('span', { class: 'manual-entry-card-title', text: s.title }),
        el('span', { class: 'manual-entry-card-desc', text: s.desc }),
      ]),
    );
  }
  nodes.push(cards);
  nodes.push(
    el('section', { class: 'manual-block' }, [
      el('h2', { class: 'manual-h2', text: 'AI / Agent 接入' }),
      ...renderIntegration(),
    ]),
  );
  return nodes;
}

function renderApiConventions(): HTMLElement[] {
  const nodes: HTMLElement[] = [];
  nodes.push(
    el('div', { class: 'manual-def' }, [
      el('span', { class: 'manual-label', text: 'Base URL' }),
      el('code', { text: location.origin }),
    ]),
  );
  nodes.push(
    el('section', { class: 'manual-block' }, [
      el('h2', { class: 'manual-h2', text: '通用约定' }),
      renderMarkdownParagraphs(API_DOC_CONVENTIONS.map((c) => `- ${c}`)),
    ]),
  );

  const cards = el('div', { class: 'manual-card-grid' });
  for (const g of API_DOC_GROUPS) {
    const first = MANUAL_PAGES.find((p) => p.groupId === `api-${g.id}`);
    if (!first) continue;
    cards.append(
      el('a', { class: 'manual-entry-card', href: pageHref(first.id) }, [
        el('span', { class: 'manual-entry-card-title', text: g.title }),
        el('span', {
          class: 'manual-entry-card-desc',
          text: g.description ?? `${g.endpoints.length} 个接口`,
        }),
      ]),
    );
  }
  nodes.push(
    el('section', { class: 'manual-block' }, [
      el('h2', { class: 'manual-h2', text: '接口分组' }),
      cards,
    ]),
  );
  return nodes;
}

function methodBadge(method: string): HTMLElement {
  return el('span', {
    class: 'api-method',
    text: method,
    style: `background: ${methodColor(method)}`,
  });
}

function renderEndpoint(page: ManualPage, e: ApiDocEndpoint): HTMLElement[] {
  const nodes: HTMLElement[] = [];
  if (page.endpointGroup?.description) {
    nodes.push(renderMarkdown(page.endpointGroup.description));
  }
  nodes.push(
    el('div', { class: 'manual-endpoint-head' }, [
      el('div', { class: 'manual-endpoint-path' }, [
        methodBadge(e.method),
        el('code', { class: 'api-path', text: e.path }),
      ]),
      e.auth
        ? el('span', { class: 'api-auth' }, [icon('lock', 12), document.createTextNode(' 需登录')])
        : el('span', { class: 'api-auth api-auth-public', text: '公开接口' }),
    ]),
  );
  nodes.push(renderMarkdown(e.description));

  if (e.headers?.length) {
    nodes.push(
      el('section', { class: 'manual-block' }, [
        el('h2', { class: 'manual-h2', text: 'Headers' }),
        renderList(e.headers),
      ]),
    );
  }
  if (e.request) {
    nodes.push(
      el('section', { class: 'manual-block' }, [
        el('h2', { class: 'manual-h2', text: 'Request Schema' }),
        codeBlock(e.request, { copy: true }),
      ]),
    );
  }
  nodes.push(
    el('section', { class: 'manual-block' }, [
      el('h2', { class: 'manual-h2', text: 'Responses' }),
      el(
        'div',
        { class: 'manual-responses' },
        e.responses.map((r) =>
          el('div', { class: 'manual-response' }, [
            el('div', { class: 'manual-response-head' }, [
              el('code', { class: 'manual-response-code', text: r.code }),
              r.note ? el('span', { class: 'hint', text: r.note }) : el('span'),
            ]),
            codeBlock(r.body),
          ]),
        ),
      ),
    ]),
  );
  return nodes;
}

function renderIntegration(): HTMLElement[] {
  return [
    renderMarkdown(
      'RoboFarm 提供 llms.txt 与 MCP 两种方式，让 AI / Agent 读取完整文档、查询地图并直接提交代码。',
    ),
    mcpGuide(),
    el('div', { class: 'manual-card-grid' }, [
      el(
        'a',
        {
          class: 'manual-entry-card',
          href: '/llms.txt',
          target: '_blank',
          rel: 'noopener noreferrer',
        },
        [
          el('span', { class: 'manual-entry-card-title', text: '/llms.txt' }),
          el('span', {
            class: 'manual-entry-card-desc',
            text: '全部游戏文档与后端 API 文档的 Markdown 汇总',
          }),
        ],
      ),
      el(
        'a',
        {
          class: 'manual-entry-card',
          href: '/api-docs',
          target: '_blank',
          rel: 'noopener noreferrer',
        },
        [
          el('span', { class: 'manual-entry-card-title', text: '/api-docs' }),
          el('span', {
            class: 'manual-entry-card-desc',
            text: '后端 HTTP / WebSocket API 的纯 Markdown 文档',
          }),
        ],
      ),
    ]),
  ];
}
