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
  let startTurn = 1;
  for (const seg of segments) {
    const endTurn = startTurn + seg.turns - 1;
    const width = (seg.turns / maxTurns) * 100;
    track.append(
      el('div', {
        class: `weather-seg weather-${seg.weather}`,
        style: `width:${width}%`,
        title: `${WEATHER_LABELS[seg.weather]} · 第 ${startTurn}-${endTurn} 回合`,
      }),
    );
    startTurn = endTurn + 1;
  }
  track.append(cursor);
  const wrap = el('div', { class: 'weather-bar' }, [
    el('div', { class: 'weather-bar-head' }, [currentLabel, turnLabel]),
    track,
  ]);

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
