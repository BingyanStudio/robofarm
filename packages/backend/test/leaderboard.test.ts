import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GAME_VERSION } from '@robofarm/shared';
import { recordSingleSubmission, resetDbForTest, upsertUserByLogin } from '../src/db';
import { singleLeaderboard } from '../src/services/single';

const dbPath = join(tmpdir(), `robofarm-leaderboard-${process.pid}-${Date.now()}.db`);
const savedDbPath = process.env.DB_PATH;

beforeAll(() => {
  process.env.DB_PATH = dbPath;
  resetDbForTest();
});

afterAll(() => {
  resetDbForTest();
  if (savedDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = savedDbPath;
  try {
    unlinkSync(dbPath);
  } catch {
    // ignore
  }
});

describe('single leaderboard viewer metadata', () => {
  it('返回当前版本标记、排名与登录者排名 (含 50 名之外)', () => {
    const players = [];
    for (let i = 0; i < 55; i++) {
      const user = upsertUserByLogin(`player${i}`, i + 1);
      const score = (i + 1) * 10;
      recordSingleSubmission(
        user.id,
        'x',
        score,
        null,
        JSON.stringify({ scores: [score], replays: [] }),
        'classic',
        'all-time',
      );
      players.push({ user, score });
    }
    const top = singleLeaderboard(players[10].user.id);
    expect(top.tabs[top.tabs.length - 1]).toMatchObject({
      current: true,
      version: `v${GAME_VERSION.split('.')[0]}.x`,
    });
    const live = top.tabs[top.tabs.length - 1].entries;
    expect(live).toHaveLength(50);
    expect(live[0]).toMatchObject({ name: 'player54', score: 550, rank: 1 });
    expect(top.viewer).toEqual({ name: 'player10', score: 110, rank: 45 });

    const below50 = singleLeaderboard(players[2].user.id);
    expect(below50.viewer).toEqual({ name: 'player2', score: 30, rank: 53 });
    expect(below50.tabs[below50.tabs.length - 1].entries.some((e: { me?: boolean }) => e.me)).toBe(
      false,
    );
    expect(singleLeaderboard(null).viewer).toBeNull();
    const fresh = upsertUserByLogin('fresh', 999);
    expect(singleLeaderboard(fresh.id).viewer).toBeNull();
  });
});
