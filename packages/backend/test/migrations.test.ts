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
  it('v3.0.0 仅清除 2.x 多人对战提交, 保留经典单人成绩且只执行一次', () => {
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
    expect(
      db.prepare("SELECT 1 FROM meta WHERE key = 'v3.0.0.clear-combat-codes'").get(),
    ).toBeDefined();

    // 模拟从 3.0 之前数据库升级: v3 迁移尚未执行
    db.prepare("DELETE FROM meta WHERE key = 'v3.0.0.clear-combat-codes'").run();
    resetDbForTest();

    const reopened = getDb();
    expect(
      reopened.prepare("SELECT 1 FROM meta WHERE key = 'v3.0.0.clear-combat-codes'").get(),
    ).toBeDefined();
    expect(getCombatCode(user.id)).toBeNull();
    const submissions = reopened
      .prepare('SELECT COUNT(*) AS cnt FROM single_submissions WHERE user_id = ?')
      .get(user.id) as { cnt: number };
    expect(submissions.cnt).toBe(1);

    // 迁移幂等: 3.x 期间的新提交不会被再次清除
    upsertCombatCode(user.id, 'new-combat-code');
    resetDbForTest();
    getDb();
    expect(getCombatCode(user.id)?.code).toBe('new-combat-code');
  });
});
