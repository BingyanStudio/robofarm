// 单人模式二级菜单: 农业入门 / 经典农场 / 每周挑战。
import { el } from '../ui/ui';
import { setTopActions } from '../ui/topbar-state';
import { api } from '../core/net';
import {
  MAIN_TUTORIAL_LEVELS,
  SINGLE_CHALLENGE,
  type LimitedChallengeCurrent,
  type ProfileResponse,
} from '@robofarm/shared';
import { loadTutorialProgress } from '../core/tutorial-progress';

export function singleMenuScreen(root: HTMLElement): void {
  root.replaceChildren();
  setTopActions([]);

  const completed = loadTutorialProgress();
  const done = MAIN_TUTORIAL_LEVELS.filter((level) => completed.has(level.id)).length;
  const total = MAIN_TUTORIAL_LEVELS.length;
  const percent = total ? Math.round((done / total) * 100) : 0;

  const learnCard = el(
    'button',
    {
      class: 'single-card single-card-learn' + (done === 0 ? ' single-card-attention' : ''),
      onClick: () => (location.hash = '#/single/learn'),
    },
    [
      el('img', { class: 'single-card-art', src: '/sprites/crop/strawberry_4.avif', alt: '' }),
      el('div', { class: 'single-card-body' }, [
        el('span', { class: 'single-card-kicker', text: '新手教程' }),
        el('span', { class: 'single-card-title', text: '农业入门' }),
        el('span', {
          class: 'single-card-desc',
          text: '移动、种植、浇水、收获\n农场经营从这里起步',
        }),
        el('div', { class: 'single-card-progress' }, [
          el('div', { class: 'single-card-progress-track' }, [
            el('div', { class: 'single-card-progress-fill', style: `width:${percent}%` }),
          ]),
          el('span', { class: 'single-card-progress-text', text: `主线 ${done} / ${total}` }),
        ]),
        el('span', { class: 'single-card-cta', text: done > 0 ? '继续学习 →' : '开始学习 →' }),
      ]),
    ],
  ) as HTMLButtonElement;

  const scoreEls = new Map<string, HTMLElement>();
  const scoreLine = (key: string): HTMLElement => {
    const node = el('span', { class: 'single-card-score', hidden: true });
    scoreEls.set(key, node);
    return node;
  };

  const classicDesc = el('span', {
    class: 'single-card-desc',
    text: '在固定地图上大赚一笔!',
  });
  const classicScore = scoreLine('classic');
  const challengeCard = el(
    'button',
    {
      class: 'single-card single-card-challenge',
      onClick: () => (location.hash = '#/single/challenge'),
    },
    [
      el('img', { class: 'single-card-art', src: '/sprites/crop/pumpkin_5.avif', alt: '' }),
      el('div', { class: 'single-card-body' }, [
        el('span', { class: 'single-card-kicker', text: '排行榜模式' }),
        el('span', { class: 'single-card-title', text: SINGLE_CHALLENGE.name }),
        el('div', { class: 'single-card-text' }, [classicDesc, classicScore]),
        el('span', { class: 'single-card-cta', text: '进入挑战 →' }),
      ]),
    ],
  ) as HTMLButtonElement;

  const weeklyDesc = el('span', {
    class: 'single-card-desc',
    text: '挑战独特的地图与环境!',
  });
  const weeklyTitle = el('span', { class: 'single-card-title', text: '每周挑战' });
  const weeklyScore = scoreLine('limited');
  const weeklyCard = el(
    'button',
    {
      class: 'single-card single-card-weekly',
      onClick: () => (location.hash = '#/single/limited'),
    },
    [
      el('img', { class: 'single-card-art', src: '/sprites/crop/grape_4.avif', alt: '' }),
      el('div', { class: 'single-card-body' }, [
        el('span', { class: 'single-card-kicker', text: '限时模式' }),
        weeklyTitle,
        el('div', { class: 'single-card-text' }, [weeklyDesc, weeklyScore]),
        el('span', { class: 'single-card-cta', text: '进入挑战 →' }),
      ]),
    ],
  ) as HTMLButtonElement;

  root.append(
    el('div', { class: 'single-hub' }, [
      el('div', { class: 'single-hub-head' }, [
        el('h1', { class: 'single-hub-title', text: '单人模式' }),
        el('p', { class: 'single-hub-sub', text: '经营时间到！' }),
      ]),
      el('div', { class: 'single-hub-cards' }, [learnCard, challengeCard, weeklyCard]),
    ]),
  );

  const applyScore = (key: string, score: number | null): void => {
    const node = scoreEls.get(key);
    if (!node) return;
    node.hidden = false;
    node.textContent = `最高成绩: ${score == null ? '暂无成绩' : `¥${score}`}`;
  };
  void api
    .get('/profile')
    .then(({ status, data }) => {
      // 未登录时不显示成绩行
      if (status !== 200) return;
      const profile = data as ProfileResponse;
      const bestOf = (id: string): number | null => {
        const current = profile.single.challenges.find((c) => c.id === id)?.current;
        return current ? current.bestScore : null;
      };
      applyScore('classic', bestOf('classic'));
      applyScore('limited', bestOf('limited'));
    })
    .catch(() => {
      // 网络异常时不显示成绩
    });
  void api
    .get('/limited/current')
    .then(({ status, data }) => {
      if (status !== 200) return;
      const cur = data as LimitedChallengeCurrent;
      if (cur.challenge && cur.status !== 'waiting') {
        weeklyTitle.textContent = cur.challenge.title;
        if (cur.challenge.description) weeklyDesc.textContent = cur.challenge.description;
      }
    })
    .catch(() => undefined);
}
