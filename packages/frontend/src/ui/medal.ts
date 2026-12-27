// 金银铜牌组件 (个人信息页 / 未来赛期奖牌展示共用)。
import type { ProfileMedal } from '@robofarm/shared';
import { el } from './ui';

const LABELS: Record<ProfileMedal, string> = {
  gold: '金牌',
  silver: '银牌',
  bronze: '铜牌',
};

export function medalBadge(medal: ProfileMedal, small = false): HTMLElement {
  const label = LABELS[medal];
  return el(
    'span',
    {
      class: `medal medal-${medal}${small ? ' medal-small' : ''}`,
      title: label,
      'aria-label': label,
    },
    [
      el('span', { class: 'medal-ribbon' }),
      el('span', { class: 'medal-disc' }, [el('span', { class: 'medal-star', text: '★' })]),
      el('span', { class: 'medal-label', text: label }),
    ],
  );
}
