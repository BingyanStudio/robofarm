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
  const rows: string[] = [];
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
        // 湖泊: 外围沙地、中间水域、其余土地及少量盐碱地
        const border = x === 0 || x === 6 || y === 0 || y === 6;
        const d = Math.hypot(x - lakeCx, y - lakeCy);
        const radius = 2.15 + (n - 0.5) * 0.9;
        if (border) ch = 's';
        else if (d <= radius) ch = '~';
        else if (n > 0.88) ch = 'a';
        else ch = '.';
      }
      if (x === 3 && y === 3 && ch === '~') ch = '.';
      chars.push(ch);
    }
    rows.push(chars.join(''));
  }
  return rows;
}

/** 生成平滑天气: 晴朗开场, 恶劣天气片段之间至少隔一段晴朗, 不会直接雨→烈日 */
export function generateWeatherSchedule(seed: Buffer, maxTurns = DEFAULT_MAX_TURNS): WeatherType[] {
  const rng = new SeededRng(Buffer.concat([seed, Buffer.from('weather')]));
  const out: WeatherType[] = [];
  const push = (weather: WeatherType, turns: number): void => {
    for (let i = 0; i < turns && out.length < maxTurns; i++) out.push(weather);
  };
  push('clear', rng.int(8, 18));
  const adverse = WEATHER_TYPES.filter((w) => w !== 'clear');
  while (out.length < maxTurns) {
    push(rng.pick(adverse), rng.int(20, 50));
    push('clear', rng.int(6, 16));
  }
  return out.slice(0, maxTurns);
}

export function generateWeeklySnapshot(params: {
  seed: Buffer;
  id: string;
  startAt: number;
  endAt: number;
  maxTurns?: number;
  title?: string;
}): LimitedChallengeSnapshot {
  const rng = new SeededRng(Buffer.concat([params.seed, Buffer.from('preset')]));
  const preset = rng.pick(LIMITED_PRESETS);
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
