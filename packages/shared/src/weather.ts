// 限时挑战天气: 类型、显示名与按回合查询。
export type WeatherType = 'clear' | 'rain' | 'heat' | 'dust';

export interface WeatherInfo {
  /** 当前回合天气 */
  current: WeatherType;
  /** 完整预报 (下标 0 对应第 1 回合) */
  forecast: WeatherType[];
}

export const WEATHER_TYPES: WeatherType[] = ['clear', 'rain', 'heat', 'dust'];

export const WEATHER_LABELS: Record<WeatherType, string> = {
  clear: '晴朗',
  rain: '下雨',
  heat: '烈日',
  dust: '沙尘',
};

export function isWeatherType(value: unknown): value is WeatherType {
  return value === 'clear' || value === 'rain' || value === 'heat' || value === 'dust';
}

/** 取得指定回合 (1-based) 的天气; 无天气计划或越界按晴朗/边界处理 */
export function weatherAt(schedule: readonly WeatherType[] | undefined, turn: number): WeatherType {
  if (!schedule || schedule.length === 0) return 'clear';
  const idx = Math.max(0, Math.min(schedule.length - 1, turn - 1));
  return schedule[idx] ?? 'clear';
}

export function normalizeWeatherForecast(
  schedule: readonly WeatherType[] | undefined,
  maxTurns: number,
): WeatherType[] {
  if (!schedule || schedule.length === 0) return Array<WeatherType>(maxTurns).fill('clear');
  const out: WeatherType[] = [];
  for (let i = 0; i < maxTurns; i++) out.push(schedule[i] ?? 'clear');
  return out;
}
