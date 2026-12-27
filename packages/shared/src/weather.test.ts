import { describe, expect, it } from 'bun:test';
import { stepTurn } from './engine';
import { buildPlayerView } from './view';
import { createSingleWorldFromMap } from './maps';
import { CropState, CropType, TileType } from './types';
import type { WeatherType } from './weather';

const rows = ['.......', '.......', '.......', '.......', '.......', '.......', '.......'];

function world(weather: WeatherType[]) {
  return createSingleWorldFromMap(rows, 100, weather);
}

describe('engine: 天气效果', () => {
  it('下雨: 种植周期变为 75% 向上取整', () => {
    const w = world(Array<WeatherType>(100).fill('rain'));
    w.players[0].money = 1000;
    stepTurn(w, { 0: { op: { type: 'plant', crop: CropType.Wheat } } });
    const crop = w.map[3][3].crop!;
    // 小麦 30 -> ceil(22.5)=23, 种植当回合已推进 1
    expect(crop.growthRemaining).toBe(22);
  });

  it('烈日: 种植最终缺水次数 +1', () => {
    const w = world(Array<WeatherType>(100).fill('heat'));
    w.players[0].money = 1000;
    stepTurn(w, { 0: { op: { type: 'plant', crop: CropType.Wheat } } });
    expect(w.map[3][3].crop!.thirstAt).toHaveLength(3);
  });

  it('下雨持续时缺水作物被自动浇水且继续生长', () => {
    const w = world(Array<WeatherType>(100).fill('rain'));
    w.map[3][3].crop = {
      type: CropType.Wheat,
      state: CropState.Thirsty,
      growthRemaining: 5,
      thirstAt: [5],
      thirstsDone: 0,
    };
    const events = stepTurn(w, { 0: { op: null } });
    const crop = w.map[3][3].crop!;
    expect(crop.state).toBe(CropState.Growing);
    expect(crop.growthRemaining).toBe(4);
    expect(events.some((e) => e.type === 'water' && e.source === 'rain')).toBe(true);
  });

  it('沙尘: 土地上收获作物直接变沙地', () => {
    const w = world(Array<WeatherType>(100).fill('dust'));
    w.map[3][3].crop = {
      type: CropType.Strawberry,
      state: CropState.Grown,
      growthRemaining: 0,
      thirstAt: [],
      thirstsDone: 0,
    };
    const events = stepTurn(w, { 0: { op: { type: 'harvest' } } });
    expect(events.some((e) => e.type === 'harvest')).toBe(true);
    expect(w.map[3][3].type).toBe(TileType.Sand);
    expect(w.map[3][3].fertility).toBeUndefined();
  });

  it('玩家视图暴露当前天气与完整预报', () => {
    const w = world(Array<WeatherType>(100).fill('rain'));
    const view = buildPlayerView(w, 0, 0, 'normal');
    expect(view.weather.current).toBe('rain');
    expect(view.weather.forecast).toHaveLength(100);
    expect(view.weather.forecast[99]).toBe('rain');
  });

  it('晴朗/经典模式不受天气规则影响', () => {
    const w = createSingleWorldFromMap(rows, 100, []);
    w.players[0].money = 1000;
    stepTurn(w, { 0: { op: { type: 'plant', crop: CropType.Wheat } } });
    expect(w.map[3][3].crop!.growthRemaining).toBe(29);
    expect(w.map[3][3].crop!.thirstAt).toHaveLength(2);
  });
});
