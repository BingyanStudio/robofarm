// 限时挑战 (每周挑战 / 特殊活动) 的统一快照与展示状态。
import type { TileType } from './types';
import type { WeatherType } from './weather';

export type LimitedChallengeKind = 'weekly' | 'special';

export interface LimitedChallengeSnapshot {
  id: string;
  kind: LimitedChallengeKind;
  title: string;
  description?: string;
  startAt: number;
  endAt: number;
  maxTurns: number;
  /** 生成的预设名 (草原 / 沙漠 / 湖泊); 导入活动可省略 */
  preset?: string;
  /** 7x7 ASCII 地图: . 土地 ~ 水池 s 沙地 a 盐碱地 */
  map: string[];
  /** 长度 = maxTurns 的天气计划 (下标 0 = 第 1 回合) */
  weather: WeatherType[];
  source: 'generated' | 'imported';
}

/** 当前限时挑战入口状态 (GET /limited/current) */
export interface LimitedChallengeCurrent {
  /** active/closing 时存在; waiting 时可能为 null */
  challenge: LimitedChallengeSnapshot | null;
  status: 'active' | 'closing' | 'waiting';
  /** 下一个挑战预计开始时间 (ms); 不知道时为 null */
  nextStartAt: number | null;
  serverNow: number;
}

export const LIMITED_MAP_CHARS: Record<string, TileType> = {
  '.': 'soil',
  '~': 'water',
  s: 'sand',
  a: 'salt',
} as Record<string, TileType>;

export function tileTypeFromChar(ch: string): TileType | null {
  return LIMITED_MAP_CHARS[ch] ?? null;
}
