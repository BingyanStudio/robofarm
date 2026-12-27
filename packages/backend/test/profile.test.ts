import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  getDb,
  recordCombatResult,
  recordSingleSubmission,
  resetDbForTest,
  upsertCombatCode,
  upsertSingleChallengeRecord,
  upsertUserByLogin,
} from '../src/db';
import { getProfile } from '../src/services/profile';
import type { AuthUser } from '../src/auth';

const dbPath = join(tmpdir(), `robofarm-profile-${process.pid}-${Date.now()}.db`);
const savedDbPath = process.env.DB_PATH;

function auth(userId: number, name: string): AuthUser {
  return { id: userId, name, dev: false, avatar: null };
}

function submit(userId: number, score: number): void {
  recordSingleSubmission(
    userId,
    'code',
    score,
    null,
    JSON.stringify({ scores: [score], replays: [] }),
    'classic',
    'all-time',
  );
}

beforeAll(() => {
  process.env.DB_PATH = dbPath;
  resetDbForTest();
  getDb();
});

afterAll(() => {
  resetDbForTest();
  if (savedDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = savedDbPath;
  try {
    unlinkSync(dbPath);
  } catch {
    // 忽略清理失败
  }
});

describe('profile service', () => {
  it('最佳成绩、竞争排名与金银铜牌', () => {
    const alice = upsertUserByLogin('alice', 1);
    const bob = upsertUserByLogin('bob', 2);
    const carol = upsertUserByLogin('carol', 3);
    const dave = upsertUserByLogin('dave', 4);
    const eve = upsertUserByLogin('eve', 5);
    submit(alice.id, 100);
    submit(alice.id, 150); // 最佳 150
    submit(bob.id, 120);
    submit(carol.id, 100);
    submit(dave.id, 80);
    submit(eve.id, 100); // 与 carol 并列第 3

    const pa = getProfile(auth(alice.id, 'alice'));
    expect(pa.single.challenges[0]).toMatchObject({
      id: 'classic',
      title: '经典农场',
      kind: 'classic',
      current: {
        seasonId: 'all-time',
        bestScore: 150,
        rank: 1,
        medal: 'gold',
        submissions: 2,
      },
      history: [],
    });

    expect(getProfile(auth(bob.id, 'bob')).single.challenges[0].current).toMatchObject({
      bestScore: 120,
      rank: 2,
      medal: 'silver',
    });
    const pc = getProfile(auth(carol.id, 'carol')).single.challenges[0].current;
    const pe = getProfile(auth(eve.id, 'eve')).single.challenges[0].current;
    expect(pc).toMatchObject({ bestScore: 100, rank: 3, medal: 'bronze' });
    expect(pe).toMatchObject({ bestScore: 100, rank: 3, medal: 'bronze' });
    expect(getProfile(auth(dave.id, 'dave')).single.challenges[0].current).toMatchObject({
      bestScore: 80,
      rank: 5,
      medal: null,
    });
  });

  it('无成绩新用户返回空当前成绩', () => {
    const fresh = upsertUserByLogin('fresh', 99);
    const p = getProfile(auth(fresh.id, 'fresh'));
    expect(p.single.challenges[0].current).toBeNull();
  });

  it('多人战绩与胜率', () => {
    const alice = upsertUserByLogin('alice', 1);
    const bob = upsertUserByLogin('bob', 2);
    expect(getProfile(auth(alice.id, 'alice')).combat).toEqual({
      wins: 0,
      losses: 0,
      total: 0,
      winRate: null,
    });
    upsertCombatCode(alice.id, 'a');
    upsertCombatCode(bob.id, 'b');
    recordCombatResult(alice.id, bob.id);
    recordCombatResult(alice.id, bob.id);
    recordCombatResult(null, alice.id);
    expect(getProfile(auth(alice.id, 'alice')).combat).toEqual({
      wins: 2,
      losses: 1,
      total: 3,
      winRate: 2 / 3,
    });
  });

  it('历史赛期成绩与奖牌通过归档表返回', () => {
    const alice = upsertUserByLogin('alice', 1);
    upsertSingleChallengeRecord({
      userId: alice.id,
      challengeId: 'limited',
      seasonId: '2026-W01',
      title: '限时挑战',
      label: '2026 第 1 周',
      kind: 'weekly',
      periodStart: 1767225600000,
      periodEnd: 1767830400000,
      bestScore: 888,
      rank: 2,
      medal: 'silver',
      submissions: 3,
      finalizedAt: 1767830400000,
    });
    const p = getProfile(auth(alice.id, 'alice'));
    const weekly = p.single.challenges.find((c) => c.id === 'limited');
    expect(weekly).toMatchObject({
      id: 'limited',
      title: '限时挑战',
      kind: 'limited',
      current: null,
      history: [
        {
          seasonId: '2026-W01',
          label: '限时挑战 · 2026 第 1 周',
          bestScore: 888,
          rank: 2,
          medal: 'silver',
          submissions: 3,
        },
      ],
    });
  });
});
