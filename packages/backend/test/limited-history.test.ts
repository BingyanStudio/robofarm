import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDb, recordSingleSubmission, resetDbForTest, upsertUserByLogin } from '../src/db';
import { dispatchApi } from '../src/services/api';
import type { AuthUser } from '../src/auth';

const dbPath = join(tmpdir(), `robofarm-limited-history-${process.pid}-${Date.now()}.db`);
const savedDbPath = process.env.DB_PATH;
const savedGit = process.env.GITHUB_CLIENT_ID;
const savedHustapp = process.env.HUSTAPP_CLIENT_ID;

beforeAll(() => {
  process.env.DB_PATH = dbPath;
  process.env.GITHUB_CLIENT_ID = 'gh-client';
  delete process.env.HUSTAPP_CLIENT_ID;
  resetDbForTest();
});

afterAll(() => {
  resetDbForTest();
  if (savedDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = savedDbPath;
  if (savedGit === undefined) delete process.env.GITHUB_CLIENT_ID;
  else process.env.GITHUB_CLIENT_ID = savedGit;
  if (savedHustapp === undefined) delete process.env.HUSTAPP_CLIENT_ID;
  else process.env.HUSTAPP_CLIENT_ID = savedHustapp;
  try {
    unlinkSync(dbPath);
  } catch {
    // ignore
  }
});

function auth(user: { id: number; github_login: string }): AuthUser {
  return { id: user.id, name: user.github_login, dev: false, avatar: null };
}

describe('限时挑战历史与回放 API', () => {
  it('列出限时挑战历史、按 season 过滤并下载回放', async () => {
    const alice = upsertUserByLogin('alice', 1);
    const bob = upsertUserByLogin('bob', 2);
    const replayA = { mode: 'single', maxTurns: 5, players: ['玩家'], rounds: [] };
    const replayB = { mode: 'single', maxTurns: 5, players: ['玩家'], rounds: [{ round: 2 }] };
    recordSingleSubmission(
      alice.id,
      'limited-code',
      100,
      null,
      JSON.stringify({ scores: [100, 80], replays: [replayA, replayB] }),
      'limited',
      'weekly-2026-12-27',
    );
    recordSingleSubmission(
      alice.id,
      'limited-old',
      60,
      null,
      JSON.stringify({ scores: [60], replays: [replayA] }),
      'limited',
      'weekly-2026-12-20',
    );
    recordSingleSubmission(
      alice.id,
      'classic-code',
      90,
      null,
      JSON.stringify({ scores: [90], replays: [replayA] }),
      'classic',
      'all-time',
    );
    const classicId = (
      getDb().prepare('SELECT id FROM single_submissions WHERE code = ?').get('classic-code') as {
        id: number;
      }
    ).id;
    recordSingleSubmission(
      bob.id,
      'bob-code',
      70,
      null,
      JSON.stringify({ scores: [70], replays: [replayA] }),
      'limited',
      'weekly-2026-12-27',
    );

    const user = auth(alice);
    const all = await dispatchApi('GET', '/limited/history', user);
    expect(all.status).toBe(200);
    const entries = (all.data as { entries: { seasonId: string; has_replay: boolean }[] }).entries;
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.seasonId)).toEqual(['weekly-2026-12-20', 'weekly-2026-12-27']);
    expect(entries.every((e) => e.has_replay)).toBe(true);

    const filtered = await dispatchApi('GET', '/limited/history?season=weekly-2026-12-27', user);
    const filteredEntries = (
      filtered.data as { entries: { id: number; seasonId: string; runs: number[] }[] }
    ).entries;
    expect(filteredEntries).toHaveLength(1);
    expect(filteredEntries[0]).toMatchObject({
      seasonId: 'weekly-2026-12-27',
      runs: [100, 80],
    });

    const replay = await dispatchApi('GET', `/limited/replay/${filteredEntries[0].id}?run=1`, user);
    expect(replay.status).toBe(200);
    expect(replay.data).toEqual(replayB);

    const wrongRun = await dispatchApi(
      'GET',
      `/limited/replay/${filteredEntries[0].id}?run=99`,
      user,
    );
    expect(wrongRun.data).toEqual(replayA);

    const otherUser = await dispatchApi(
      'GET',
      `/limited/replay/${filteredEntries[0].id}`,
      auth(bob),
    );
    expect(otherUser.status).toBe(404);

    const bobHistory = await dispatchApi('GET', '/limited/history', auth(bob));
    expect((bobHistory.data as { entries: unknown[] }).entries).toHaveLength(1);

    const classicReplay = await dispatchApi('GET', `/limited/replay/${classicId}`, user);
    expect(classicReplay.status).toBe(404);
  });

  it('未登录返回 401, 非限时挑战记录不能通过限时回放接口下载', async () => {
    const alice = upsertUserByLogin('alice', 1);
    const classic = await dispatchApi('GET', '/limited/history', null);
    expect(classic.status).toBe(401);

    const replay = await dispatchApi('GET', '/limited/replay/99999', auth(alice));
    expect(replay.status).toBe(404);
  });

  it('/auth/providers 可通过统一调度读取', async () => {
    const res = await dispatchApi('GET', '/auth/providers', null);
    expect(res.status).toBe(200);
    const data = res.data as { providers: { github: { configured: boolean } } };
    expect(data.providers.github.configured).toBe(true);
  });
});
