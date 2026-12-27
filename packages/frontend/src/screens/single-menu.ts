// 单人模式二级菜单: 农业入门 / 种植挑战。
import { el } from '../ui/ui';
import { setTopActions } from '../ui/topbar-state';
import { MAIN_TUTORIAL_LEVELS } from '@robofarm/shared';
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
        el('span', { class: 'single-card-title', text: '种植挑战' }),
        el('span', {
          class: 'single-card-desc',
          text: '在同一地图与其他玩家比拼种植效率！\n限定回合获取最多金钱',
        }),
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
      el('div', { class: 'single-hub-cards' }, [learnCard, challengeCard]),
    ]),
  );
}
