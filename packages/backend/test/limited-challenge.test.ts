import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  findActiveLimitedChallenge,
  getLimitedChallengeById,
  listSingleChallengeRecords,
  recordSingleSubmission,
  resetDbForTest,
  upsertUserByLogin,
} from '../src/db';
import { scanLimitedEvents } from '../src/services/limited-events';
import {
  LIMITED_PRESETS,
  drawWeeklyPreset,
  generateWeeklySnapshot,
  generateWeatherSchedule,
} from '../src/services/limited-generator';
import { tickLimitedChallenges } from '../src/services/limited-challenges';
import {
  WEEK_MS,
  nextWeeklyBoundary,
  weeklyChallengeId,
  weeklySlotFor,
  zonedTimeToUtc,
} from '../src/services/limited-time';

const dir = join(tmpdir(), `robofarm-events-${process.pid}-${Date.now()}`);
const dbPath = join(tmpdir(), `robofarm-limited-${process.pid}-${Date.now()}.db`);
const saved = {
  db: process.env.DB_PATH,
  events: process.env.EVENTS_DIR,
  tz: process.env.WEEKLY_TIMEZONE,
};

function setEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function writeEvent(name: string, data: unknown): void {
  writeFileSync(join(dir, name), JSON.stringify(data), 'utf8');
}

const validEvent = (startAt: number, overrides: Record<string, unknown> = {}) => ({
  id: 'christmas-test',
  title: '圣诞活动',
  description: '测试活动',
  startAt: new Date(startAt).toISOString(),
  weeks: 1,
  map: ['..s....', '.~..s..', '..~....', '.......', '...s...', '..~..~.', '....s..'],
  weather: [
    { weather: 'clear', turns: 100 },
    { weather: 'rain', turns: 100 },
    { weather: 'clear', turns: 100 },
    { weather: 'heat', turns: 100 },
    { weather: 'clear', turns: 100 },
  ],
  ...overrides,
});

beforeAll(() => {
  mkdirSync(dir, { recursive: true });
  process.env.DB_PATH = dbPath;
  process.env.EVENTS_DIR = dir;
  process.env.WEEKLY_TIMEZONE = 'Asia/Shanghai';
  resetDbForTest();
});

afterAll(() => {
  resetDbForTest();
  setEnv('DB_PATH', saved.db);
  setEnv('EVENTS_DIR', saved.events);
  setEnv('WEEKLY_TIMEZONE', saved.tz);
  try {
    unlinkSync(dbPath);
  } catch {
    // ignore
  }
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore
  }
});

describe('限时挑战生成器与调度', () => {
  it('地图/天气生成确定、7x7、中心非水且天气平滑', () => {
    const seed = Buffer.alloc(32, 7);
    const startAt = zonedTimeToUtc(2026, 12, 20, 23, 55);
    const a = generateWeeklySnapshot({ seed, id: 'w1', startAt, endAt: startAt + WEEK_MS });
    const b = generateWeeklySnapshot({ seed, id: 'w1', startAt, endAt: startAt + WEEK_MS });
    expect(a).toEqual(b);
    expect(a.map).toHaveLength(7);
    for (const row of a.map) expect(row).toHaveLength(7);
    expect(a.map[3][3]).not.toBe('~');
    expect(a.map.join('').split('~').length - 1).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < 30; i++) {
      const snap = generateWeeklySnapshot({
        seed: Buffer.from([i, 11, i + 3]),
        id: 'w-check',
        startAt,
        endAt: startAt + WEEK_MS,
      });
      expect(snap.map.join('').split('~').length - 1).toBeGreaterThanOrEqual(4);
      expect(snap.map[3][3]).not.toBe('~');
    }
    expect(a.weather).toHaveLength(500);
    for (let i = 1; i < a.weather.length; i++) {
      const prev = a.weather[i - 1];
      const cur = a.weather[i];
      if (prev !== 'clear' && cur !== 'clear') expect(cur).toBe(prev);
    }
    expect(generateWeatherSchedule(seed)).toEqual(a.weather);
    // 一局 2-4 次恶劣天气
    const eventCounts: number[] = [];
    for (let i = 0; i < 40; i++) {
      const sched = generateWeatherSchedule(Buffer.from([i, i + 1, i + 2]));
      let events = 0;
      for (let j = 0; j < sched.length; j++) {
        if (sched[j] !== 'clear' && (j === 0 || sched[j - 1] === 'clear')) events += 1;
      }
      expect(events).toBeGreaterThanOrEqual(2);
      expect(events).toBeLessThanOrEqual(4);
      eventCounts.push(events);
    }
    expect(eventCounts.some((c) => c === 2)).toBe(true);
    // 湖泊预设: 湖水周围一圈沙地, 而不是整张地图外围一圈沙地
    const lake = generateWeeklySnapshot({
      seed,
      id: 'lake',
      startAt,
      endAt: startAt + WEEK_MS,
      preset: '湖泊',
    });
    const lakeGrid = lake.map.map((row) => [...row]);
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        if (lakeGrid[y][x] !== '~') continue;
        let hasSandNeighbor = false;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (lakeGrid[y + dy]?.[x + dx] === 's') hasSandNeighbor = true;
          }
        }
        expect(hasSandNeighbor).toBe(true);
      }
    }
    // 四个角不再是强制沙地 (外圈只保留湖水周围的沙地)
    expect(
      lakeGrid[0][0] === 's' &&
        lakeGrid[0][6] === 's' &&
        lakeGrid[6][0] === 's' &&
        lakeGrid[6][6] === 's',
    ).toBe(false);
  });

  it('预设洗牌袋: 相邻不同且每轮不重复遍历所有预设', () => {
    let state = { remaining: [], last: null } as {
      remaining: (typeof LIMITED_PRESETS)[number][];
      last: string | null;
    };
    const seq: string[] = [];
    for (let i = 0; i < 9; i++) {
      const r = drawWeeklyPreset(Buffer.from([i, 7, i + 1]), state);
      expect(r.preset).not.toBe(state.last);
      state = r.state;
      seq.push(r.preset);
    }
    for (let i = 0; i + 2 < seq.length; i += 3) {
      expect(new Set(seq.slice(i, i + 3)).size).toBe(3);
    }
  });

  it('周日 23:55 边界计算正确 (Asia/Shanghai)', () => {
    const sun = zonedTimeToUtc(2026, 12, 20, 23, 55);
    expect(weeklySlotFor(sun).startAt).toBe(sun);
    expect(weeklySlotFor(sun - 1).startAt).toBe(sun - WEEK_MS);
    expect(weeklySlotFor(sun + 1).startAt).toBe(sun);
    expect(nextWeeklyBoundary(sun + 1)).toBe(sun + WEEK_MS);
  });

  it('每周生成、特殊活动整周替换、结算与归档', async () => {
    const now = zonedTimeToUtc(2026, 12, 16, 12, 0); // 周三
    await tickLimitedChallenges(now, { seed: Buffer.alloc(32, 1) });
    const slot = weeklySlotFor(now);
    const weekly = findActiveLimitedChallenge(now);
    expect(weekly?.id).toBe(weeklyChallengeId(slot.startAt));
    expect(weekly?.kind).toBe('weekly');

    const user = upsertUserByLogin('weekly-user', 1);
    recordSingleSubmission(
      user.id,
      'x',
      100,
      null,
      JSON.stringify({ scores: [100], replays: [] }),
      'limited',
      weekly!.id,
    );

    // 周日 23:00 预生成下一周
    const boundary = nextWeeklyBoundary(now);
    await tickLimitedChallenges(boundary - 55 * 60 * 1000, { seed: Buffer.alloc(32, 2) });
    const nextWeeklyId = weeklyChallengeId(boundary);
    expect(getLimitedChallengeById(nextWeeklyId)?.status).toBe('scheduled');
    expect(getLimitedChallengeById(nextWeeklyId)?.preset).not.toBe(weekly?.preset);

    // 导入整周特殊活动，取消已预生成的下一周挑战
    writeEvent('christmas.json', validEvent(boundary));
    expect(scanLimitedEvents(boundary - 50 * 60 * 1000)).toBe(true);
    expect(getLimitedChallengeById(nextWeeklyId)?.status).toBe('cancelled');
    expect(getLimitedChallengeById('christmas-test')?.status).toBe('scheduled');

    // 23:55 结算周挑战并激活特殊活动
    await tickLimitedChallenges(boundary + 60 * 1000);
    expect(getLimitedChallengeById(weekly!.id)?.status).toBe('settled');
    const archivedWeekly = listSingleChallengeRecords(user.id);
    expect(archivedWeekly).toHaveLength(1);
    expect(archivedWeekly[0]).toMatchObject({
      challenge_id: 'limited',
      season_id: weekly!.id,
      best_score: 100,
      rank: 1,
      medal: 'gold',
    });
    const activeSpecial = findActiveLimitedChallenge(boundary + 60 * 1000);
    expect(activeSpecial?.id).toBe('christmas-test');

    // 特殊活动期间提交，结束后结算
    recordSingleSubmission(
      user.id,
      'x',
      500,
      null,
      JSON.stringify({ scores: [500], replays: [] }),
      'limited',
      'christmas-test',
    );
    await tickLimitedChallenges(boundary + WEEK_MS + 60 * 1000);
    expect(getLimitedChallengeById('christmas-test')?.status).toBe('settled');
    const records = listSingleChallengeRecords(user.id);
    expect(records.find((r) => r.season_id === 'christmas-test')).toMatchObject({
      title: '圣诞活动',
      best_score: 500,
      medal: 'gold',
    });
    // 活动结束后激活下一周普通挑战
    const after = findActiveLimitedChallenge(boundary + WEEK_MS + 60 * 1000);
    expect(after?.kind).toBe('weekly');
  });

  it('拒绝非法活动文件 (中心水/非周边界/天气不平滑)', () => {
    const boundary = zonedTimeToUtc(2027, 1, 10, 23, 55);
    writeEvent(
      'bad-center.json',
      validEvent(boundary, {
        id: 'bad-center',
        map: ['.......', '.......', '.......', '...~...', '.......', '.......', '.......'],
      }),
    );
    writeEvent('bad-time.json', validEvent(boundary + 1000, { id: 'bad-time' }));
    writeEvent(
      'bad-weather.json',
      validEvent(boundary + WEEK_MS, {
        id: 'bad-weather',
        weather: [
          { weather: 'rain', turns: 250 },
          { weather: 'heat', turns: 250 },
        ],
      }),
    );
    scanLimitedEvents(boundary - 60 * 60 * 1000);
    expect(getLimitedChallengeById('bad-center')).toBeNull();
    expect(getLimitedChallengeById('bad-time')).toBeNull();
    expect(getLimitedChallengeById('bad-weather')).toBeNull();
  });
});
