import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  getDb,
  getCombatCode,
  recordSingleSubmission,
  resetDbForTest,
  upsertCombatCode,
  upsertUserByLogin,
} from '../src/db';

const dbPath = join(tmpdir(), `robofarm-migrations-${process.pid}-${Date.now()}.db`);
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

describe('大版本迁移', () => {
  it('v3.0.0 冻结 v2.x 排行榜, 清空经典单人提交与 2.x 多人对战提交, 并只执行一次', () => {
    resetDbForTest();
    const db = getDb();
    const user = upsertUserByLogin('alice', 1);
    upsertCombatCode(user.id, 'old-combat-code');
    recordSingleSubmission(
      user.id,
      'single-code',
      42,
      null,
      JSON.stringify({ scores: [42], replays: [] }),
      'classic',
      'all-time',
    );

    // 模拟从 2.x 数据库升级: v3 迁移尚未执行
    db.prepare(
      "DELETE FROM meta WHERE key IN ('v3.0.0.clear-combat-codes', 'v3.0.0.leaderboard-snapshot', 'v3.0.0.clear-single-submissions')",
    ).run();
    db.prepare("DELETE FROM leaderboard_snapshots WHERE version = 'v2.x'").run();
    resetDbForTest();

    const reopened = getDb();
    for (const step of [
      'v3.0.0.clear-combat-codes',
      'v3.0.0.leaderboard-snapshot',
      'v3.0.0.clear-single-submissions',
    ]) {
      expect(reopened.prepare('SELECT 1 FROM meta WHERE key = ?').get(step)).toBeDefined();
    }
    // 2.x 多人提交被清空
    expect(getCombatCode(user.id)).toBeNull();
    // v2.x 单人成绩被冻结进快照并从新榜中清空
    const submissions = reopened
      .prepare('SELECT COUNT(*) AS cnt FROM single_submissions WHERE user_id = ?')
      .get(user.id) as { cnt: number };
    expect(submissions.cnt).toBe(0);
    const snapshot = reopened
      .prepare("SELECT payload FROM leaderboard_snapshots WHERE version = 'v2.x'")
      .get() as { payload: string } | undefined;
    expect(snapshot).toBeDefined();
    expect(JSON.parse(snapshot!.payload)).toEqual([
      { name: 'alice', score: 42, avatar: 'https://avatars.githubusercontent.com/u/1?v=4' },
    ]);

    // 迁移幂等: 3.x 期间的新提交不会被再次清除, v2.x 快照也不会被覆盖
    upsertCombatCode(user.id, 'new-combat-code');
    recordSingleSubmission(
      user.id,
      'v3-code',
      99,
      null,
      JSON.stringify({ scores: [99], replays: [] }),
      'classic',
      'all-time',
    );
    resetDbForTest();
    const reopened2 = getDb();
    expect(getCombatCode(user.id)?.code).toBe('new-combat-code');
    const v3Submissions = reopened2
      .prepare('SELECT COUNT(*) AS cnt FROM single_submissions WHERE user_id = ?')
      .get(user.id) as { cnt: number };
    expect(v3Submissions.cnt).toBe(1);
    const snapshot2 = reopened2
      .prepare("SELECT payload FROM leaderboard_snapshots WHERE version = 'v2.x'")
      .get() as { payload: string };
    expect(JSON.parse(snapshot2.payload)).toEqual([
      { name: 'alice', score: 42, avatar: 'https://avatars.githubusercontent.com/u/1?v=4' },
    ]);
  });
});
