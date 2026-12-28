import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GAME_VERSION } from '@robofarm/shared';
import {
  getDb,
  recordSingleSubmission,
  resetDbForTest,
  upsertHustappUser,
  upsertUserByLogin,
} from '../src/db';
import { limitedLeaderboardData } from '../src/services/limited-challenges';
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
    expect(top.viewer).toEqual({
      name: 'player10',
      score: 110,
      rank: 45,
      avatar: 'https://avatars.githubusercontent.com/u/11?v=4',
    });

    const below50 = singleLeaderboard(players[2].user.id);
    expect(below50.viewer).toEqual({
      name: 'player2',
      score: 30,
      rank: 53,
      avatar: 'https://avatars.githubusercontent.com/u/3?v=4',
    });
    expect(below50.tabs[below50.tabs.length - 1].entries.some((e: { me?: boolean }) => e.me)).toBe(
      false,
    );
    expect(singleLeaderboard(null).viewer).toBeNull();
    const fresh = upsertUserByLogin('fresh', 999);
    expect(singleLeaderboard(fresh.id).viewer).toBeNull();
  });

  it('HUSTAPP 用户排行榜返回保存的头像 URL (含无头像时为 null)', () => {
    const withAvatar = upsertHustappUser('hust-sub-1', 'HUST 用户', 'https://example.com/a.png');
    recordSingleSubmission(
      withAvatar.id,
      'x',
      900,
      null,
      JSON.stringify({ scores: [900], replays: [] }),
      'classic',
      'all-time',
    );
    recordSingleSubmission(
      withAvatar.id,
      'x',
      800,
      null,
      JSON.stringify({ scores: [800], replays: [] }),
      'limited',
      'weekly-avatar-test',
    );
    const data = singleLeaderboard(withAvatar.id);
    const live = data.tabs[data.tabs.length - 1].entries;
    expect(live.find((e: { name: string }) => e.name === 'HUST 用户')).toMatchObject({
      avatar: 'https://example.com/a.png',
      score: 900,
    });
    expect(data.viewer).toMatchObject({
      name: 'HUST 用户',
      score: 900,
      rank: 1,
      avatar: 'https://example.com/a.png',
    });
    const limited = limitedLeaderboardData(withAvatar.id, 'weekly-avatar-test');
    expect(limited.entries.find((e) => e.name === 'HUST 用户')).toMatchObject({
      avatar: 'https://example.com/a.png',
      score: 800,
    });

    const noAvatar = upsertHustappUser('hust-sub-2', '无头像用户', null);
    recordSingleSubmission(
      noAvatar.id,
      'x',
      700,
      null,
      JSON.stringify({ scores: [700], replays: [] }),
      'classic',
      'all-time',
    );
    const noAvatarData = singleLeaderboard(noAvatar.id);
    const noAvatarLive = noAvatarData.tabs[noAvatarData.tabs.length - 1].entries;
    expect(noAvatarLive.find((e: { name: string }) => e.name === '无头像用户')).toMatchObject({
      avatar: null,
    });

    // 旧快照缺少 avatar 字段时按当前 HUSTAPP 用户头像补齐
    getDb()
      .prepare(
        'INSERT OR REPLACE INTO leaderboard_snapshots (version, payload, created_at) VALUES (?, ?, ?)',
      )
      .run('v0.x', JSON.stringify([{ name: 'HUST 用户', score: 500 }]), 1);
    const snapshotData = singleLeaderboard(withAvatar.id);
    const snapshotTab = snapshotData.tabs.find((t) => t.version === 'v0.x')!;
    expect(snapshotTab.entries[0]).toMatchObject({
      name: 'HUST 用户',
      score: 500,
      avatar: 'https://example.com/a.png',
    });
  });
});
