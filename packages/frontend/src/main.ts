// App entry + minimal hash router with lazy-loaded screens.
// Each screen is a dynamic import, so its code becomes a separate chunk that is
// only fetched when that route is first visited — keeping the initial bundle lean.
//
// Layout: a persistent top bar (logo + back button + user card + per-screen
// action slot) lives in #app permanently; only the #content area swaps per
// route, so the top bar never rebuilds on navigation (Astro-style shell).
import { setWasmUrl, prewarmCompiler } from '@robofarm/shared';
import { el, topBar, toast, setTopbarBack } from './ui/ui';
import { userCard } from './ui/user-card';
import { topActionsEl, setTopActions } from './ui/topbar-state';
import { menuScreen } from './screens/menu';
import { mountQuickIndex } from './docs/quick-index';
import { checkVersionOnLoad } from './docs/version';

const app = document.getElementById('app')!;

// Persistent top bar — rendered once, never rebuilt on route change.
// User card is global (always on the right); per-screen actions sit before it.
const bar = topBar([topActionsEl(), userCard()]);
app.append(bar);

// Content area — swapped per route.
const content = el('div', { class: 'content' });
app.append(content);

// Global right-hand quick index sidebar (operations & crops overview; collapsed by default)
const openQuickIndex = mountQuickIndex();

// Runtime config: esbuild.wasm may be deployed elsewhere (ESBUILD_WASM_URL from backend .env).
// When set, browser compilation loads from that URL; otherwise keep same-origin /esbuild.wasm.
// 进入页面即后台预热编译器 (下载 esbuild.wasm), 首次编译直接 await 该下载, 不再临时等待。
void (async () => {
  try {
    const res = await fetch('/config');
    const cfg = (await res.json()) as { esbuildWasmUrl?: string | null };
    if (cfg?.esbuildWasmUrl) setWasmUrl(cfg.esbuildWasmUrl);
  } catch {
    // Keep default same-origin loading
  }
  prewarmCompiler();
})();

/** Lazy screen loaders — keyed by route name. `menu` is eager (landing screen).
 *  Loader 先异步加载模块并返回 mount 函数; 路由在确认没有切换后才调用 mount,
 *  避免慢 chunk 返回时覆盖已切换的新页面。
 *  screen 可返回 cleanup 函数, 或 { update, dispose } 句柄:
 *  同一路由仅 query 变化时优先调用 update (不销毁/重建页面), dispose 在离开路由时调用。 */
type ScreenCleanup = () => void;
export interface ScreenHandle {
  update?: (params: URLSearchParams) => boolean;
  dispose: () => void;
}
type ScreenResult = void | ScreenCleanup | ScreenHandle;
type ScreenMount = (root: HTMLElement) => ScreenResult | Promise<ScreenResult>;
type ScreenLoader = (params: URLSearchParams) => ScreenMount | Promise<ScreenMount>;
const NAVIGATE: Record<string, ScreenLoader> = {
  menu: () => (root) => menuScreen(root),
  single: async () => (await import('./screens/single-menu')).singleMenuScreen,
  'single/challenge': async () => (await import('./screens/single')).singleScreen,
  'single/learn': async (p) => {
    if (p.get('level')) {
      const { tutorialScreen } = await import('./screens/tutorial');
      return (root) => tutorialScreen(root, p);
    }
    const { learnScreen } = await import('./screens/learn');
    return (root) => learnScreen(root);
  },
  simulate: async () => (await import('./screens/simulate')).simulateScreen,
  match: async () => (await import('./screens/match')).matchScreen,
  battle: async (p) => {
    const { battleScreen } = await import('./screens/battle');
    return (root) => battleScreen(root, p);
  },
  profile: async () => (await import('./screens/profile')).profileScreen,
  'single/limited': async () => (await import('./screens/limited')).limitedScreen,
  replay: async (p) => {
    const { replayScreen } = await import('./screens/replay');
    return (root) => replayScreen(root, p);
  },
  spectate: async () => (await import('./screens/spectate')).spectateScreen,
  manual: async (p) => {
    const { manualScreen } = await import('./screens/manual');
    return (root) => manualScreen(root, p);
  },
  // 旧 #/api-docs 链接重定向到新手册的后端 API 分区
  'api-docs': async () => () => {
    location.replace('#/manual?doc=api-conventions');
  },
};

/** 登录回调错误 → 用户可读提示 (后端跳转 /#/menu?login_error=<code>) */
const LOGIN_ERROR_MSG: Record<string, string> = {
  redirect_uri_mismatch:
    'GitHub 登录失败: 回调地址不匹配。请检查服务器 .env 的 GITHUB_REDIRECT_URI / BACKEND_ORIGIN 与 GitHub OAuth 应用的回调 URL 是否一致 (https)',
  access_denied: '已取消 GitHub 授权',
  state: '登录状态已失效, 请重新登录',
  exchange: 'GitHub 登录失败, 请重试',
  github_unavailable: 'GitHub 暂时不可用，请稍后重试或使用 HUSTAPP 登录',
  github_unconfigured: '服务器未配置 GitHub 登录',
  hustapp_unavailable: 'HUSTAPP 登录服务暂时不可用，请稍后重试',
  hustapp_unconfigured: '服务器未配置 HUSTAPP 登录',
  hustapp_access_denied: '已取消 HUSTAPP 授权',
  hustapp_state: 'HUSTAPP 登录状态已失效, 请重新登录',
  hustapp_exchange: 'HUSTAPP 登录失败, 请重试',
  hustapp_error: 'HUSTAPP 登录失败, 请重试',
};

let currentCleanup: ScreenCleanup | null = null;
let currentHandle: ScreenHandle | null = null;
let currentRouteKey: string | null = null;
let routeSeq = 0;

async function route(): Promise<void> {
  const seq = ++routeSeq;
  const hash = location.hash.replace(/^#\/?/, '');
  const [path, queryStr] = hash.split('?');
  const params = new URLSearchParams(queryStr ?? '');
  const rawKey = path === '' ? 'menu' : path;
  const key = NAVIGATE[rawKey] ? rawKey : 'menu';
  // 路由内部的 query 变化 (如手册切换章节): 交给当前 screen.update 就地更新,
  // 不销毁/重建页面 (保留侧边栏 DOM、滚动位置、搜索框等状态)。
  if (key === currentRouteKey && currentHandle?.update) {
    try {
      if (currentHandle.update(params)) return;
    } catch {
      // 更新失败时回退为完整重建页面
    }
  }
  const loginError = params.get('login_error');
  if (loginError) {
    toast(LOGIN_ERROR_MSG[loginError] ?? `登录失败 (${loginError})`);
    // 清除错误标记, 避免刷新/返回时重复弹出
    history.replaceState(null, '', location.hash.replace(/[?&]login_error=[^&]*/, '') || '#/menu');
  }
  // Keep the persistent navigation shell mounted and animate its menu state.
  bar.classList.toggle('menu-route', key === 'menu');
  // Release previous screen resources (workers / timers / websocket) before swapping content.
  if (currentCleanup) {
    try {
      currentCleanup();
    } catch {
      // ignore cleanup errors
    }
    currentCleanup = null;
  }
  currentHandle = null;
  currentRouteKey = null;
  const loader = NAVIGATE[key];
  let mount: ScreenMount;
  try {
    mount = await loader(params);
  } catch (err) {
    if (seq !== routeSeq) return;
    setTopActions([]);
    setTopbarBack('#/menu', '返回菜单');
    document.querySelectorAll('.modal-overlay').forEach((node) => node.remove());
    content.replaceChildren(
      el('p', {
        class: 'hint',
        text: `页面加载失败: ${err instanceof Error ? err.message : String(err)}`,
      }),
    );
    return;
  }
  if (seq !== routeSeq) return; // 加载期间已切换到其他路由
  // Clear the previous screen's top-bar actions before mounting the next screen.
  setTopActions([]);
  setTopbarBack('#/menu', '返回菜单');
  // 移除上一屏幕遗留的弹窗 (例如在弹窗内点击跳转, route 不会自动关闭它)
  document.querySelectorAll('.modal-overlay').forEach((node) => node.remove());
  content.replaceChildren();
  const result = await mount(content);
  if (seq !== routeSeq) {
    if (typeof result === 'function') result();
    else if (result) result.dispose?.();
    return;
  }
  if (typeof result === 'function') {
    currentCleanup = result;
  } else if (result) {
    currentHandle = result;
    currentCleanup = result.dispose;
  } else {
    currentCleanup = null;
  }
  currentRouteKey = key;
}

// Version check: auto-expand quick index on first visit, show update log on upgrade/unrecognized version.
// Must wait for the initial route() to finish, because route() sweeps leftover modals while mounting.
async function bootstrap(): Promise<void> {
  await route();
  checkVersionOnLoad(openQuickIndex);
}

window.addEventListener('hashchange', () => void route());
void bootstrap();
