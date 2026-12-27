// 从 shared 的文档数据构建完整手册的导航树与页面索引。
// 内容正文仍来自 shared/src/docs.ts 与 shared/src/api-docs.ts, 这里只组织页面。
import {
  API_DOC_CONVENTIONS,
  API_DOC_GROUPS,
  DOC_FUNCTIONS,
  DOC_OPERATIONS,
  DOC_OVERVIEW,
  DOC_RULES,
  DOC_TYPES,
  cropDocEntries,
  tileDocEntries,
  type ApiDocEndpoint,
  type DocEntry,
  type DocParagraphSection,
} from '@robofarm/shared';

export type ManualSection = 'game' | 'service';
export type ManualPageKind =
  'overview' | 'entry' | 'rules' | 'rule' | 'api-conventions' | 'endpoint' | 'integration';

export interface ManualPage {
  id: string;
  section: ManualSection;
  groupId: string;
  groupTitle: string;
  kind: ManualPageKind;
  title: string;
  summary: string;
  searchText: string;
  entry?: DocEntry;
  rule?: DocParagraphSection;
  rules?: DocParagraphSection[];
  endpoint?: ApiDocEndpoint;
  endpointGroup?: { title: string; description?: string };
}

export interface ManualNavGroup {
  id: string;
  section: ManualSection;
  title: string;
  pages: ManualPage[];
}

export const MANUAL_SECTIONS: { id: ManualSection; title: string; entryPageId: string }[] = [
  { id: 'game', title: '游戏', entryPageId: 'overview' },
  { id: 'service', title: '服务', entryPageId: 'api-conventions' },
];

function entrySearchText(e: DocEntry): string {
  return [
    e.name,
    e.summary ?? '',
    e.desc,
    e.def,
    ...(e.params ?? []),
    e.returns ?? '',
    e.example ?? '',
  ]
    .join(' ')
    .toLowerCase();
}

function makeEntryPage(
  e: DocEntry,
  groupId: string,
  groupTitle: string,
  section: ManualSection = 'game',
): ManualPage {
  return {
    id: e.id,
    section,
    groupId,
    groupTitle,
    kind: 'entry',
    title: e.name,
    summary: e.summary ?? e.desc,
    searchText: entrySearchText(e),
    entry: e,
  };
}

export function endpointPageId(groupId: string, endpoint: ApiDocEndpoint): string {
  const slug = endpoint.path.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'root';
  return `api-${groupId}-${endpoint.method.toLowerCase()}-${slug}`;
}

function buildPages(): { pages: ManualPage[]; nav: ManualNavGroup[] } {
  const pages: ManualPage[] = [];
  const nav: ManualNavGroup[] = [];
  const addGroup = (
    id: string,
    section: ManualSection,
    title: string,
    groupPages: ManualPage[],
  ): void => {
    pages.push(...groupPages);
    nav.push({ id, section, title, pages: groupPages });
  };

  // ---- 游戏 ----
  // "回合制" ~ "肥力" 合并为单个「规则」页面; 模式相关章节保留独立页面。
  const mergedRuleEnd = DOC_RULES.findIndex((rs) => rs.title === '肥力');
  const mergedRules = mergedRuleEnd >= 0 ? DOC_RULES.slice(0, mergedRuleEnd + 1) : DOC_RULES;
  const remainingRules = DOC_RULES.slice(mergedRules.length);
  addGroup('overview', 'game', '概览', [
    {
      id: 'overview',
      section: 'game',
      groupId: 'overview',
      groupTitle: '概览',
      kind: 'overview',
      title: DOC_OVERVIEW.title,
      summary: DOC_OVERVIEW.paragraphs[0] ?? '',
      searchText: [DOC_OVERVIEW.title, ...DOC_OVERVIEW.paragraphs].join(' ').toLowerCase(),
    },
    {
      id: 'rules',
      section: 'game',
      groupId: 'overview',
      groupTitle: '概览',
      kind: 'rules',
      title: '规则',
      summary: '回合制、无人机、灌溉、能量与肥力。',
      searchText: ['规则', ...mergedRules.flatMap((rs) => [rs.title, ...rs.paragraphs])]
        .join(' ')
        .toLowerCase(),
      rules: mergedRules,
    },
    ...remainingRules.map((rs, i) => ({
      id: `rule-${mergedRules.length + i}`,
      section: 'game' as const,
      groupId: 'overview',
      groupTitle: '概览',
      kind: 'rule' as const,
      title: rs.title,
      summary: rs.paragraphs[0] ?? '',
      searchText: [rs.title, ...rs.paragraphs].join(' ').toLowerCase(),
      rule: rs,
    })),
  ]);
  addGroup(
    'operations',
    'game',
    '无人机操作',
    DOC_OPERATIONS.map((e) => makeEntryPage(e, 'operations', '无人机操作')),
  );
  addGroup(
    'crops',
    'game',
    '作物',
    cropDocEntries().map((e) => makeEntryPage(e, 'crops', '作物')),
  );
  addGroup(
    'tiles',
    'game',
    '土地',
    tileDocEntries().map((e) => makeEntryPage(e, 'tiles', '土地')),
  );
  addGroup(
    'functions',
    'game',
    'API 函数',
    DOC_FUNCTIONS.map((e) => makeEntryPage(e, 'functions', 'API 函数')),
  );
  addGroup(
    'types',
    'game',
    '数据类型',
    DOC_TYPES.map((e) => makeEntryPage(e, 'types', '数据类型')),
  );

  // ---- 服务 (后端 API) ----
  addGroup('api-conventions', 'service', '接口约定', [
    {
      id: 'api-conventions',
      section: 'service',
      groupId: 'api-conventions',
      groupTitle: '接口约定',
      kind: 'api-conventions',
      title: '后端 API 约定',
      summary: 'RoboFarm 服务器 HTTP / WebSocket / MCP 接口通用约定。',
      searchText: ['后端 API', '约定', ...API_DOC_CONVENTIONS].join(' ').toLowerCase(),
    },
  ]);
  for (const g of API_DOC_GROUPS) {
    const groupPages = g.endpoints.map((e) => {
      const id = endpointPageId(g.id, e);
      return {
        id,
        section: 'service' as const,
        groupId: `api-${g.id}`,
        groupTitle: g.title,
        kind: 'endpoint' as const,
        title: e.title,
        summary: e.description,
        searchText: [
          e.title,
          e.method,
          e.path,
          e.description,
          g.title,
          ...(e.headers ?? []),
          e.request ?? '',
        ]
          .join(' ')
          .toLowerCase(),
        endpoint: e,
        endpointGroup: { title: g.title, description: g.description },
      };
    });
    addGroup(`api-${g.id}`, 'service', g.title, groupPages);
  }

  // ---- 接入与工具 (归入服务) ----
  addGroup('integration', 'service', '接入与工具', [
    {
      id: 'integration',
      section: 'service',
      groupId: 'integration',
      groupTitle: '接入与工具',
      kind: 'integration',
      title: 'AI / Agent 接入',
      summary: '通过 llms.txt 或 MCP 让 AI 读取文档并直接提交代码。',
      searchText: 'mcp llms.txt agent 接入 api-docs 工具',
    },
  ]);

  return { pages, nav };
}

const BUILT = buildPages();
export const MANUAL_PAGES = BUILT.pages;
export const MANUAL_NAV_GROUPS = BUILT.nav;
const PAGE_MAP = new Map(MANUAL_PAGES.map((p) => [p.id, p]));

export function manualPageById(id: string | null | undefined): ManualPage | null {
  return id ? (PAGE_MAP.get(id) ?? null) : null;
}

export function defaultManualPageId(section: string | null): string {
  if (section === 'api' || section === 'backend' || section === 'service') return 'api-conventions';
  if (section === 'tools' || section === 'integration') return 'integration';
  return 'overview';
}

export function adjacentPages(id: string): { prev: ManualPage | null; next: ManualPage | null } {
  const idx = MANUAL_PAGES.findIndex((p) => p.id === id);
  if (idx < 0) return { prev: null, next: null };
  return {
    prev: idx > 0 ? MANUAL_PAGES[idx - 1] : null,
    next: idx < MANUAL_PAGES.length - 1 ? MANUAL_PAGES[idx + 1] : null,
  };
}

export function pageHref(id: string): string {
  return `#/manual?doc=${encodeURIComponent(id)}`;
}
