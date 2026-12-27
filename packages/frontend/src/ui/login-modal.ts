// 登录方式选择弹窗: GitHub / HUSTAPP, 并根据后端探测状态禁用不可用方式。
import { button, el, modal } from './ui';
import {
  fetchAuthProviders,
  loginUrls,
  type AuthProviderState,
  type AuthProvidersResponse,
} from '../core/net';

type ProviderKey = keyof typeof loginUrls;

interface ProviderRow {
  key: ProviderKey;
  btn: HTMLButtonElement;
  hint: HTMLElement;
  row: HTMLElement;
}

function hintText(key: ProviderKey, state: AuthProviderState | undefined): string {
  if (!state) return '正在获取状态...';
  if (!state.configured) return '未配置该登录方式';
  if (!state.available) {
    if (state.checking) return '正在检测可用性...';
    if (key === 'github') return 'GitHub 暂时不可用，请稍后重试或使用 HUSTAPP 登录';
    return '暂时不可用，请稍后重试';
  }
  return '';
}

export function openLoginModal(): void {
  const rows: ProviderRow[] = [];
  const status = el('p', { class: 'login-status hint', text: '正在获取登录方式...' });

  function makeRow(key: ProviderKey, title: string, desc: string): HTMLElement {
    const btn = button(
      '登录',
      () => {
        if (!btn.disabled) location.href = loginUrls[key];
      },
      { class: 'btn btn-small login-provider-btn' },
    );
    btn.disabled = true;
    const hint = el('span', { class: 'login-provider-hint' });
    const row = el('div', { class: 'login-provider-row' }, [
      el('div', { class: 'login-provider-info' }, [
        el('div', { class: 'login-provider-title', text: title }),
        el('div', { class: 'login-provider-desc', text: desc }),
        hint,
      ]),
      btn,
    ]);
    rows.push({ key, btn, hint, row });
    return row;
  }

  const githubLabel = makeRow(
    'github',
    'GitHub',
    '使用 GitHub 账号登录；若后端无法连接 GitHub 将暂时禁用。',
  );
  const hustappLabel = makeRow('hustapp', 'HUSTAPP', '使用 HUSTAPP 统一身份认证登录。');

  const body = el('div', { class: 'login-modal' }, [
    el('p', { class: 'hint', text: '请选择登录方式:' }),
    githubLabel,
    hustappLabel,
    status,
  ]);

  function apply(data: AuthProvidersResponse | null): void {
    if (!data) {
      status.textContent = '无法获取登录方式状态，正在重试...';
      for (const row of rows) {
        row.btn.disabled = true;
        row.hint.textContent = '状态未知';
        row.row.classList.add('is-disabled');
      }
      return;
    }
    let enabledCount = 0;
    for (const row of rows) {
      const state = data.providers[row.key];
      const enabled = Boolean(state?.configured && state.available);
      if (enabled) enabledCount += 1;
      row.btn.disabled = !enabled;
      row.hint.textContent = hintText(row.key, state);
      row.row.classList.toggle('is-disabled', !enabled);
      row.btn.title = enabled ? '' : row.hint.textContent;
    }
    status.textContent = enabledCount > 0 ? '' : '当前没有可用的登录方式，请检查服务器配置。';
  }

  let disposed = false;
  let loading = false;
  async function refresh(): Promise<void> {
    if (disposed || loading) return;
    loading = true;
    const data = await fetchAuthProviders();
    loading = false;
    if (!disposed) apply(data);
  }

  const onFocus = (): void => {
    void refresh();
  };
  window.addEventListener('focus', onFocus);
  const timer = setInterval(() => void refresh(), 10_000);

  function cleanup(): void {
    disposed = true;
    clearInterval(timer);
    window.removeEventListener('focus', onFocus);
  }

  modal('选择登录方式', body, {
    modalClass: 'login-modal-dialog',
    onClose: cleanup,
  });
  void refresh();
}
