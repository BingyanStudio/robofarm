// 限时挑战天气进度条: 展示 500 回合天气分布与当前回合游标。
import { WEATHER_LABELS, weatherAt, type WeatherType } from '@robofarm/shared';
import { el } from './ui';

export interface WeatherBarHandle {
  el: HTMLElement;
  setTurn: (turn: number) => void;
}

export function createWeatherBar(schedule: WeatherType[], maxTurns: number): WeatherBarHandle {
  const currentLabel = el('span', { class: 'weather-current-label' });
  const turnLabel = el('span', { class: 'weather-turn-label' });
  const track = el('div', { class: 'weather-bar-track' });
  const cursor = el('div', { class: 'weather-bar-cursor' });

  const segments: { weather: WeatherType; turns: number }[] = [];
  for (const w of schedule) {
    const last = segments[segments.length - 1];
    if (last && last.weather === w) last.turns += 1;
    else segments.push({ weather: w, turns: 1 });
  }
  const segEls: { el: HTMLElement; start: number; end: number }[] = [];
  let startTurn = 1;
  for (const seg of segments) {
    const endTurn = startTurn + seg.turns - 1;
    const width = (seg.turns / maxTurns) * 100;
    const segEl = el('div', {
      class: `weather-seg weather-${seg.weather}`,
      style: `width:${width}%`,
      'aria-label': `${WEATHER_LABELS[seg.weather]} · 第 ${startTurn}-${endTurn} 回合`,
    });
    segEls.push({ el: segEl, start: startTurn, end: endTurn });
    track.append(segEl);
    startTurn = endTurn + 1;
  }
  track.append(cursor);
  const tooltip = el('div', { class: 'weather-tooltip' });
  const wrap = el('div', { class: 'weather-bar' }, [
    el('div', { class: 'weather-bar-head' }, [currentLabel, turnLabel]),
    track,
    tooltip,
  ]);

  function clearHover(): void {
    for (const s of segEls) s.el.classList.remove('is-hovered');
    tooltip.classList.remove('show');
  }

  track.addEventListener('mousemove', (e) => {
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(0.999999, (e.clientX - rect.left) / rect.width));
    const turn = Math.min(maxTurns, Math.floor(ratio * maxTurns) + 1);
    const weather = weatherAt(schedule, turn);
    for (const s of segEls) s.el.classList.toggle('is-hovered', turn >= s.start && turn <= s.end);
    tooltip.textContent = `第 ${turn} 回合 · ${WEATHER_LABELS[weather]}`;
    const wrapRect = wrap.getBoundingClientRect();
    const half = 78;
    const left = Math.max(half, Math.min(wrapRect.width - half, e.clientX - wrapRect.left));
    tooltip.style.left = `${left}px`;
    tooltip.classList.add('show');
  });
  track.addEventListener('mouseleave', clearHover);

  function setTurn(turn: number): void {
    const clamped = Math.max(0, Math.min(maxTurns, turn));
    const shownTurn = clamped === 0 ? 1 : clamped;
    const weather = weatherAt(schedule, shownTurn);
    currentLabel.textContent = `天气: ${WEATHER_LABELS[weather]}`;
    currentLabel.className = `weather-current-label weather-text-${weather}`;
    turnLabel.textContent =
      clamped === 0 ? `预报 · 共 ${maxTurns} 回合` : `第 ${clamped} / ${maxTurns} 回合`;
    cursor.style.left = `${(clamped / maxTurns) * 100}%`;
  }

  setTurn(0);
  return { el: wrap, setTurn };
}
