// 数据库行 ↔ 限时挑战快照转换。
import type { LimitedChallengeKind, LimitedChallengeSnapshot, WeatherType } from '@robofarm/shared';
import type { LimitedChallengeRow } from '../db';

export function limitedRowToSnapshot(row: LimitedChallengeRow): LimitedChallengeSnapshot {
  let map: string[];
  let weather: WeatherType[];
  try {
    map = JSON.parse(row.map) as string[];
  } catch {
    map = [];
  }
  try {
    weather = JSON.parse(row.weather) as WeatherType[];
  } catch {
    weather = [];
  }
  return {
    id: row.id,
    kind: row.kind as LimitedChallengeKind,
    title: row.title,
    ...(row.description ? { description: row.description } : {}),
    startAt: row.start_at,
    endAt: row.end_at,
    maxTurns: row.max_turns,
    ...(row.preset ? { preset: row.preset } : {}),
    map,
    weather,
    source: row.source === 'imported' ? 'imported' : 'generated',
  };
}
