// 可拖拽进度条 (GameRunner 与回放页共用): 点击/拖拽按比例回调, 并维护填充与文案。
import { el } from '../ui/ui';

export interface ProgressScrubber {
  /** 挂载到控制栏的进度条根元素 */
  el: HTMLElement;
  setProgress(current: number, max: number): void;
}

export function createProgressScrubber(
  prefix: 'game' | 'replay',
  onSeek: (ratio: number) => void,
): ProgressScrubber {
  const fill = el('div', { class: `${prefix}-progress-fill` });
  const track = el('div', { class: `${prefix}-progress-track` }, [fill]);
  const label = el('span', { class: `${prefix}-progress-label`, text: '0 / 0' });
  const root = el('div', { class: `${prefix}-progress` }, [track, label]);

  const seekFromEvent = (clientX: number): void => {
    const rect = track.getBoundingClientRect();
    const ratio = rect.width ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0;
    onSeek(ratio);
  };
  track.addEventListener('click', (ev) => seekFromEvent(ev.clientX));
  track.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    seekFromEvent(ev.clientX);
    const move = (e: PointerEvent) => seekFromEvent(e.clientX);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  return {
    el: root,
    setProgress(current: number, max: number) {
      fill.style.width = `${(max ? Math.max(0, Math.min(1, current / max)) : 0) * 100}%`;
      label.textContent = `${current} / ${max}`;
    },
  };
}
