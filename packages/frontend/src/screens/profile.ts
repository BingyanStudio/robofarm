// 个人信息页: 用户头像昵称、单人挑战成绩/奖牌与历史、多人战绩。
import {
  type ProfileChallengeEntry,
  type ProfileChallengeHistoryEntry,
  type ProfileChallengeResult,
  type ProfileResponse,
} from '@robofarm/shared';
import { api } from '../core/net';
import { button, el, toast } from '../ui/ui';
import { setTopActions } from '../ui/topbar-state';
import { avatarNode } from '../ui/avatar';
import { medalBadge } from '../ui/medal';
import { openLoginModal } from '../ui/login-modal';

function compact(...nodes: (Node | null | undefined)[]): Node[] {
  return nodes.filter((n): n is Node => n != null);
}

function formatTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function scoreBlock(result: ProfileChallengeResult): HTMLElement {
  const medal = result.medal ? medalBadge(result.medal) : null;
  const rankText = result.rank != null ? `排行榜第 ${result.rank} 名` : '暂未进入排行榜';
  return el('div', { class: 'profile-score-row' }, [
    el('div', { class: 'profile-score-main' }, [
      el('div', { class: 'profile-score-label', text: '当前最佳成绩' }),
      el('div', { class: 'profile-score-value' }, [
        el('span', { class: 'profile-score-unit', text: '¥' }),
        el('span', { text: String(result.bestScore) }),
      ]),
      el('div', { class: 'profile-score-meta' }, [
        el('span', { text: rankText }),
        el('span', { text: `提交 ${result.submissions} 次` }),
        el('span', { text: `更新于 ${formatTime(result.updatedAt)}` }),
      ]),
    ]),
    ...compact(medal),
  ]);
}

function historyRow(entry: ProfileChallengeHistoryEntry): HTMLElement {
  return el('div', { class: 'profile-history-row' }, [
    el('div', { class: 'profile-history-main' }, [
      el('span', { class: 'profile-history-label', text: entry.label }),
      ...compact(
        entry.period
          ? el('span', {
              class: 'profile-history-period',
              text: `${formatTime(entry.period.start)} ~ ${formatTime(entry.period.end)}`,
            })
          : null,
      ),
    ]),
    entry.medal ? medalBadge(entry.medal, true) : el('span'),
    el('span', { class: 'profile-history-score', text: `¥${entry.bestScore}` }),
    el('span', {
      class: 'profile-history-rank',
      text: entry.rank != null ? `第 ${entry.rank} 名` : '—',
    }),
  ]);
}

function renderChallenge(entry: ProfileChallengeEntry): HTMLElement {
  const children: HTMLElement[] = [
    el('div', { class: 'profile-card-head' }, [
      el('div', {}, [
        el('h2', { class: 'profile-card-title', text: entry.title }),
        el('span', {
          class: 'profile-card-kind',
          text: entry.kind === 'classic' ? '常驻挑战' : '挑战',
        }),
      ]),
    ]),
  ];

  if (entry.current) {
    children.push(scoreBlock(entry.current));
  } else {
    children.push(
      el('div', { class: 'profile-empty' }, [
        el('p', { text: '尚未提交成绩，快去挑战排行榜吧！' }),
        ...compact(
          entry.id === 'classic'
            ? button('前往种植挑战', () => (location.hash = '#/single/challenge'), {
                class: 'btn btn-small btn-gold',
              })
            : null,
        ),
      ]),
    );
  }

  if (entry.history.length > 0) {
    children.push(
      el('div', { class: 'profile-history' }, [
        el('div', { class: 'profile-history-title', text: '过往成绩与奖牌' }),
        ...entry.history.map(historyRow),
      ]),
    );
  }

  return el('div', { class: 'profile-card' }, children);
}

function renderSingle(profile: ProfileResponse): HTMLElement {
  return el('section', { class: 'profile-section' }, [
    el('div', { class: 'profile-section-head' }, [
      el('h1', { class: 'profile-section-title', text: '单人模式' }),
      el('span', { class: 'profile-section-sub', text: '种植挑战成绩与奖牌' }),
    ]),
    el('div', { class: 'profile-cards' }, profile.single.challenges.map(renderChallenge)),
  ]);
}

function statBox(label: string, value: string, className = ''): HTMLElement {
  return el('div', { class: `profile-stat ${className}`.trim() }, [
    el('span', { class: 'profile-stat-label', text: label }),
    el('span', { class: 'profile-stat-value', text: value }),
  ]);
}

function renderCombat(profile: ProfileResponse): HTMLElement {
  const { wins, losses, total, winRate } = profile.combat;
  const percent = winRate == null ? '—' : `${Math.round(winRate * 1000) / 10}%`;
  return el('section', { class: 'profile-section' }, [
    el('div', { class: 'profile-section-head' }, [
      el('h1', { class: 'profile-section-title', text: '多人模式' }),
      el('span', {
        class: 'profile-section-sub',
        text: total > 0 ? `共 ${total} 场对战` : '暂无对战记录',
      }),
    ]),
    el('div', { class: 'profile-card profile-combat-card' }, [
      el('div', { class: 'profile-combat-stats' }, [
        statBox('胜场', String(wins), 'profile-stat-win'),
        statBox('败场', String(losses), 'profile-stat-loss'),
        statBox('胜率', percent, 'profile-stat-rate'),
      ]),
      ...compact(
        total > 0
          ? el('div', { class: 'profile-winrate-bar' }, [
              el('div', {
                class: 'profile-winrate-fill',
                style: `width:${Math.round((winRate ?? 0) * 100)}%`,
              }),
            ])
          : null,
      ),
      ...compact(
        total === 0
          ? el('div', { class: 'profile-empty profile-empty-inline' }, [
              el('p', { text: '还没有多人对战记录。' }),
              button('前往多人竞技', () => (location.hash = '#/match'), {
                class: 'btn btn-small',
              }),
            ])
          : null,
      ),
    ]),
  ]);
}

function renderProfile(root: HTMLElement, profile: ProfileResponse): void {
  const user = profile.user;
  const header = el('section', { class: 'profile-header-card' }, [
    avatarNode(user.name, user.avatar, 'profile-avatar'),
    el('div', { class: 'profile-identity' }, [
      el('h1', { class: 'profile-name', text: user.name }),
      el('div', { class: 'profile-badges' }, [
        ...compact(user.dev ? el('span', { class: 'profile-badge', text: '本地账号' }) : null),
      ]),
    ]),
  ]);
  root.replaceChildren(
    el('div', { class: 'profile-page' }, [header, renderSingle(profile), renderCombat(profile)]),
  );
}

function renderLoggedOut(root: HTMLElement): void {
  root.replaceChildren(
    el('div', { class: 'profile-page' }, [
      el('div', { class: 'profile-card profile-login-prompt' }, [
        el('h1', { class: 'profile-section-title', text: '登录后查看个人信息' }),
        el('p', { class: 'hint', text: '登录后可查看你的种植挑战成绩、奖牌与多人对战战绩。' }),
        button('选择登录方式', () => openLoginModal(), { class: 'btn btn-gold' }),
      ]),
    ]),
  );
}

function renderLoadError(root: HTMLElement): void {
  root.replaceChildren(
    el('div', { class: 'profile-page' }, [
      el('div', { class: 'profile-card profile-login-prompt' }, [
        el('p', { class: 'hint', text: '加载个人信息失败，请稍后重试。' }),
        button('重新加载', () => location.reload(), { class: 'btn btn-small' }),
      ]),
    ]),
  );
}

export function profileScreen(root: HTMLElement): () => void {
  root.replaceChildren();
  setTopActions([]);
  let disposed = false;
  root.append(el('div', { class: 'profile-loading hint', text: '正在加载个人信息...' }));

  void (async () => {
    try {
      const { status, data } = await api.get('/profile');
      if (disposed) return;
      if (status === 200) {
        renderProfile(root, data as ProfileResponse);
      } else if (status === 401) {
        renderLoggedOut(root);
      } else {
        renderLoadError(root);
      }
    } catch {
      if (disposed) return;
      renderLoadError(root);
      toast('无法连接服务器，请稍后重试');
    }
  })();

  return () => {
    disposed = true;
  };
}
