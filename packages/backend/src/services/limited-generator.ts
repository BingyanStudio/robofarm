// 每周挑战生成器: 由设备熵源种子确定性生成 7x7 地图与 500 回合平滑天气。
import { createHash, randomBytes } from 'node:crypto';
import { WEATHER_TYPES, type LimitedChallengeSnapshot, type WeatherType } from '@robofarm/shared';
import { DEFAULT_MAX_TURNS } from '@robofarm/shared';

export const LIMITED_PRESETS = ['草原', '沙漠', '湖泊'] as const;
export type LimitedPreset = (typeof LIMITED_PRESETS)[number];

/** 从设备熵源取得 32 字节随机种子 */
export function drawChallengeSeed(): Buffer {
  return randomBytes(32);
}

class SeededRng {
  private s0: number;
  private s1: number;
  private s2: number;
  private s3: number;

  constructor(seed: Buffer) {
    const h = createHash('sha256').update(seed).digest();
    this.s0 = h.readUInt32LE(0) || 1;
    this.s1 = h.readUInt32LE(4) || 2;
    this.s2 = h.readUInt32LE(8) || 3;
    this.s3 = h.readUInt32LE(12) || 4;
  }

  nextU32(): number {
    const t = this.s0 ^ (this.s0 << 11);
    this.s0 = this.s1;
    this.s1 = this.s2;
    this.s2 = this.s3;
    this.s3 = (this.s3 ^ (this.s3 >>> 19) ^ (t ^ (t >>> 8))) >>> 0;
    return this.s3;
  }

  next(): number {
    return this.nextU32() / 4294967296;
  }

  int(min: number, maxInclusive: number): number {
    return min + Math.floor(this.next() * (maxInclusive - min + 1));
  }

  pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)]!;
  }
}

function hash2(seed: Buffer, x: number, y: number): number {
  const h = createHash('sha256').update(seed).update(`${x},${y}`).digest().readUInt32LE(0);
  return h / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(seed: Buffer, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const n00 = hash2(seed, x0, y0);
  const n10 = hash2(seed, x0 + 1, y0);
  const n01 = hash2(seed, x0, y0 + 1);
  const n11 = hash2(seed, x0 + 1, y0 + 1);
  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

/** 平滑多倍频值噪声 [0,1] */
function fbm(seed: Buffer, x: number, y: number): number {
  return (
    valueNoise(seed, x / 2.4, y / 2.4) * 0.72 + valueNoise(seed, x / 1.15 + 9, y / 1.15 + 5) * 0.28
  );
}

function generateMap(seed: Buffer, preset: LimitedPreset): string[] {
  const rng = new SeededRng(Buffer.concat([seed, Buffer.from(`map:${preset}`)]));
  // 湖泊中心随机偏置 (避免总在正中)
  const lakeCx = rng.int(2, 4);
  const lakeCy = rng.int(2, 4);
  const grid: string[][] = [];
  for (let y = 0; y < 7; y++) {
    const chars: string[] = [];
    for (let x = 0; x < 7; x++) {
      const n = fbm(seed, x, y);
      let ch: string;
      if (preset === '草原') {
        if (n < 0.16) ch = '~';
        else if (n > 0.86) ch = 'a';
        else if (n > 0.74) ch = 's';
        else ch = '.';
      } else if (preset === '沙漠') {
        if (n < 0.08) ch = '~';
        else if (n < 0.22) ch = '.';
        else if (n > 0.62) ch = 'a';
        else ch = 's';
      } else {
        // 湖泊: 中间水域, 湖水外圈再铺一层沙地, 其他区域为土地/少量盐碱地
        const d = Math.hypot(x - lakeCx, y - lakeCy);
        const radius = 1.18 + (n - 0.5) * 0.12;
        if (x === 3 && y === 3) ch = '.';
        else if (d <= radius) ch = '~';
        else if (n > 0.9) ch = 'a';
        else ch = '.';
      }
      if (x === 3 && y === 3 && ch === '~') ch = '.';
      chars.push(ch);
    }
    grid.push(chars);
  }

  if (preset === '湖泊') {
    // 湖水周围一圈 (含斜向) 铺沙地, 不再把整张图外围设为沙地
    const isWater = (x: number, y: number): boolean => grid[y]?.[x] === '~';
    const ring: { x: number; y: number }[] = [];
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        if (grid[y][x] === '~') continue;
        let touchesWater = false;
        for (let dy = -1; dy <= 1 && !touchesWater; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (isWater(x + dx, y + dy)) {
              touchesWater = true;
              break;
            }
          }
        }
        if (touchesWater) ring.push({ x, y });
      }
    }
    for (const { x, y } of ring) grid[y][x] = 's';
  }

  // 每张图至少 4 格水: 不足时按噪声最低的非中心格补为水池 (保持水域成片)
  let waterCount = grid.flat().filter((c) => c === '~').length;
  if (waterCount < 4) {
    const candidates: { x: number; y: number; n: number }[] = [];
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        if ((x === 3 && y === 3) || grid[y][x] === '~') continue;
        candidates.push({ x, y, n: fbm(seed, x, y) });
      }
    }
    candidates.sort((a, b) => a.n - b.n || a.y - b.y || a.x - b.x);
    for (const cell of candidates) {
      if (waterCount >= 4) break;
      grid[cell.y][cell.x] = '~';
      waterCount += 1;
    }
  }
  return grid.map((row) => row.join(''));
}

/**
 * 生成平滑天气: 最多 4 次非晴朗天气事件 (可为 0 次), 每次事件之间保留晴朗缓冲,
 * 不会直接雨→烈日。
 */
export function generateWeatherSchedule(seed: Buffer, maxTurns = DEFAULT_MAX_TURNS): WeatherType[] {
  const rng = new SeededRng(Buffer.concat([seed, Buffer.from('weather')]));
  const eventCount = rng.int(0, 4);
  if (eventCount === 0) return Array<WeatherType>(maxTurns).fill('clear');
  const adverse = WEATHER_TYPES.filter((w) => w !== 'clear');
  const events = Array.from({ length: eventCount }, () => ({
    weather: rng.pick(adverse),
    turns: rng.int(20, 55),
  }));
  let remainingClear = maxTurns - events.reduce((sum, e) => sum + e.turns, 0);
  // 事件之间至少 6 回合晴朗; 剩余晴朗回合随机分配到首尾与各间隔
  const gaps = Array<number>(eventCount + 1).fill(0);
  for (let i = 1; i < eventCount; i++) gaps[i] = 6;
  remainingClear -= 6 * Math.max(0, eventCount - 1);
  const weights = gaps.map(() => rng.next() + 0.15);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  let assigned = 0;
  for (let i = 0; i < gaps.length; i++) {
    const add = Math.floor((remainingClear * weights[i]) / weightSum);
    gaps[i] += add;
    assigned += add;
  }
  gaps[gaps.length - 1] += remainingClear - assigned;

  const out: WeatherType[] = [];
  const push = (weather: WeatherType, turns: number): void => {
    for (let i = 0; i < turns && out.length < maxTurns; i++) out.push(weather);
  };
  push('clear', gaps[0]);
  for (let i = 0; i < events.length; i++) {
    push(events[i].weather, events[i].turns);
    push('clear', gaps[i + 1]);
  }
  while (out.length < maxTurns) out.push('clear');
  return out.slice(0, maxTurns);
}

export interface PresetBagState {
  remaining: LimitedPreset[];
  last: string | null;
}

function isLimitedPreset(value: unknown): value is LimitedPreset {
  return typeof value === 'string' && (LIMITED_PRESETS as readonly string[]).includes(value);
}

function shufflePresets(seed: Buffer): LimitedPreset[] {
  const rng = new SeededRng(Buffer.concat([seed, Buffer.from('preset-bag')]));
  const bag = [...LIMITED_PRESETS];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

/** 洗牌袋选预设: 一轮内不重复随机遍历, 且保证与上一次预设不同 */
export function drawWeeklyPreset(
  seed: Buffer,
  state: PresetBagState,
): { preset: LimitedPreset; state: PresetBagState } {
  let bag = state.remaining.filter(isLimitedPreset);
  bag = [...new Set(bag)];
  if (bag.length === 0) bag = shufflePresets(seed);
  if (bag[0] === state.last) {
    if (bag.length > 1) {
      [bag[0], bag[1]] = [bag[1], bag[0]];
    } else {
      bag = shufflePresets(seed);
      if (bag[0] === state.last) [bag[0], bag[1]] = [bag[1], bag[0]];
    }
  }
  const preset = bag.shift()!;
  return { preset, state: { remaining: bag, last: preset } };
}

export function generateWeeklySnapshot(params: {
  seed: Buffer;
  id: string;
  startAt: number;
  endAt: number;
  maxTurns?: number;
  title?: string;
  /** 指定预设 (调度器按洗牌袋传入); 缺省按种子随机 */
  preset?: LimitedPreset;
}): LimitedChallengeSnapshot {
  const rng = new SeededRng(Buffer.concat([params.seed, Buffer.from('preset')]));
  const preset = params.preset ?? rng.pick(LIMITED_PRESETS);
  const maxTurns = params.maxTurns ?? DEFAULT_MAX_TURNS;
  return {
    id: params.id,
    kind: 'weekly',
    title: params.title ?? '每周挑战',
    description: '挑战独特的地图与环境!',
    startAt: params.startAt,
    endAt: params.endAt,
    maxTurns,
    preset,
    map: generateMap(params.seed, preset),
    weather: generateWeatherSchedule(params.seed, maxTurns),
    source: 'generated',
  };
}
