// 数据库层。使用 Node 内置的 node:sqlite (DatabaseSync), 无需原生编译。
import { DatabaseSync } from 'node:sqlite';
import { GAME_VERSION } from '@robofarm/shared';
import { mkdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export interface UserRow {
  id: number;
  /** 内部唯一登录名; GitHub 用户为 GitHub login, HUSTAPP 用户为 hustapp:<sub> */
  github_login: string;
  github_id: number | null;
  provider: string;
  hustapp_sub: string | null;
  display_name: string | null;
  avatar_url: string | null;
  created_at: number;
}

/** 对外展示的用户名: 优先 Provider 提供的显示名, 否则回退内部登录名 */
export function userDisplayName(row: Pick<UserRow, 'display_name' | 'github_login'>): string {
  return row.display_name || row.github_login;
}

/** 用户头像 URL: 优先 Provider 保存的头像 (如 HUSTAPP picture), GitHub 用户按 id/login 推导 */
export function userAvatarUrl(
  row: Pick<UserRow, 'provider' | 'avatar_url' | 'github_id' | 'github_login'>,
): string | null {
  if (row.avatar_url) return row.avatar_url;
  if (row.provider !== 'github') return null;
  return row.github_id != null
    ? `https://avatars.githubusercontent.com/u/${row.github_id}?v=4`
    : `https://github.com/${encodeURIComponent(row.github_login)}.png`;
}

export interface SessionRow {
  token: string;
  user_id: number;
  created_at: number;
}

export interface SingleSubmissionRow {
  id: number;
  user_id: number;
  code: string;
  score: number | null;
  error: string | null;
  replay: string | null;
  challenge_id: string;
  season_id: string;
  created_at: number;
}

export interface SingleChallengeRecordRow {
  id: number;
  user_id: number;
  challenge_id: string;
  season_id: string;
  title: string;
  label: string;
  kind: string;
  period_start: number | null;
  period_end: number | null;
  best_score: number;
  rank: number | null;
  medal: string | null;
  submissions: number;
  finalized_at: number;
  created_at: number;
}

export interface LimitedChallengeRow {
  id: string;
  kind: string;
  title: string;
  description: string | null;
  start_at: number;
  end_at: number;
  max_turns: number;
  preset: string | null;
  map: string;
  weather: string;
  source: string;
  source_file: string | null;
  config_hash: string | null;
  status: string;
  created_at: number;
  settled_at: number | null;
}

export interface CombatCodeRow {
  user_id: number;
  code: string;
  wins: number;
  losses: number;
  updated_at: number;
}

export interface MatchRow {
  id: number;
  room_id: string;
  player1_id: number;
  player2_id: number;
  winner_id: number | null;
  result: string | null;
  replay: string;
  created_at: number;
}

export interface LeaderboardSnapshotRow {
  version: string;
  payload: string;
  created_at: number;
}

/** 当前大版本的排行榜版本号 (跟随 GAME_VERSION 主版本; 每版冻结一次旧排行榜; 如 v3.x) */
export const LEADERBOARD_VERSION = `v${GAME_VERSION.replace(/^v/i, '').split('.')[0]}.x`;
/** 上一个大版本的排行榜标签 (V2.0.0 发布时冻结整个 V1.x 时代) */
export const PREV_LEADERBOARD_VERSION = 'v1.x';

let db: DatabaseSync | null = null;

/** 进程启动时的工作目录: start.sh 不再 cd 到脚本目录, .env 与相对路径都基于它 */
const startCwd = process.cwd();

/** 数据库文件路径: 优先 DB_PATH, 默认 data.db; 均相对启动目录 (pwd) 解析 */
export function getDbPath(): string {
  return process.env.DB_PATH
    ? resolve(startCwd, process.env.DB_PATH)
    : resolve(startCwd, 'data.db');
}

/** 稳定工作目录: 作为 cwd 兜底, 避免启动目录被删除导致 worker/子进程 "uv_cwd ENOENT" 崩溃 */
export function workDir(): string {
  return join(tmpdir(), 'robofarm-work');
}

/**
 * 确保进程 cwd 有效。注意: 目录被删除后 process.cwd() 仍返回缓存不抛错,
 * 必须用 statSync 实际校验; 无效时切到 (并创建) 稳定工作目录。
 */
export function ensureCwd(): void {
  try {
    statSync(process.cwd());
  } catch {
    const dir = workDir();
    mkdirSync(dir, { recursive: true });
    process.chdir(dir);
  }
}

/** 测试用: 关闭并清空数据库单例, 以便切换临时 DB_PATH */
export function resetDbForTest(): void {
  if (db) {
    db.close();
    db = null;
  }
}

export function getDb(): DatabaseSync {
  if (db) return db;
  const file = getDbPath();
  console.log(`[db][debug] 首次 getDb(), 数据库路径: ${file}`);
  mkdirSync(dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  migrate(db);
  return db;
}

function migrate(d: DatabaseSync): void {
  console.log('[db][debug] migrate() 开始执行');
  d.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      github_login TEXT NOT NULL UNIQUE,
      github_id INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS login_tokens (
      state TEXT PRIMARY KEY,
      token TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS hustapp_login_transactions (
      state TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS single_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      code TEXT NOT NULL,
      score INTEGER,
      error TEXT,
      replay TEXT,
      challenge_id TEXT NOT NULL DEFAULT 'classic',
      season_id TEXT NOT NULL DEFAULT 'all-time',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS combat_codes (
      user_id INTEGER PRIMARY KEY REFERENCES users(id),
      code TEXT NOT NULL,
      wins INTEGER NOT NULL DEFAULT 0,
      losses INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id TEXT NOT NULL UNIQUE,
      player1_id INTEGER NOT NULL,
      player2_id INTEGER NOT NULL,
      winner_id INTEGER,
      result TEXT,
      replay TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
      version TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS limited_challenges (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      start_at INTEGER NOT NULL,
      end_at INTEGER NOT NULL,
      max_turns INTEGER NOT NULL,
      preset TEXT,
      map TEXT NOT NULL,
      weather TEXT NOT NULL,
      source TEXT NOT NULL,
      source_file TEXT,
      config_hash TEXT,
      status TEXT NOT NULL DEFAULT 'scheduled',
      created_at INTEGER NOT NULL,
      settled_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_limited_challenges_time ON limited_challenges(status, start_at, end_at);
    CREATE TABLE IF NOT EXISTS single_challenge_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      challenge_id TEXT NOT NULL,
      season_id TEXT NOT NULL,
      title TEXT NOT NULL,
      label TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'classic',
      period_start INTEGER,
      period_end INTEGER,
      best_score INTEGER NOT NULL,
      rank INTEGER,
      medal TEXT,
      submissions INTEGER NOT NULL DEFAULT 1,
      finalized_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(user_id, challenge_id, season_id)
    );
  `);
  // 老库迁移: single_submissions 增加回放列 (已存在则忽略)
  try {
    d.exec('ALTER TABLE single_submissions ADD COLUMN replay TEXT');
  } catch {
    // 列已存在
  }
  // 老库迁移: single_submissions 增加挑战/赛期维度 (旧提交归入经典挑战 all-time)
  const submissionCols = d.prepare("PRAGMA table_info('single_submissions')").all() as unknown as {
    name: string;
  }[];
  const addSubmissionColumn = (name: string, sql: string): void => {
    if (submissionCols.some((c) => c.name === name)) return;
    d.exec(`ALTER TABLE single_submissions ADD COLUMN ${sql}`);
  };
  addSubmissionColumn('challenge_id', "challenge_id TEXT NOT NULL DEFAULT 'classic'");
  addSubmissionColumn('season_id', "season_id TEXT NOT NULL DEFAULT 'all-time'");
  d.exec(
    'CREATE INDEX IF NOT EXISTS idx_single_submissions_challenge ON single_submissions(challenge_id, season_id, user_id, score)',
  );
  // 老库迁移: users 增加 GitHub/HUSTAPP 身份与资料列 (先检查列是否存在)
  const cols = d.prepare("PRAGMA table_info('users')").all() as unknown as { name: string }[];
  const addUserColumn = (name: string, sql: string): void => {
    if (cols.some((c) => c.name === name)) return;
    d.exec(`ALTER TABLE users ADD COLUMN ${sql}`);
  };
  addUserColumn('github_id', 'github_id INTEGER');
  addUserColumn('provider', "provider TEXT NOT NULL DEFAULT 'github'");
  addUserColumn('hustapp_sub', 'hustapp_sub TEXT');
  addUserColumn('display_name', 'display_name TEXT');
  addUserColumn('avatar_url', 'avatar_url TEXT');
  d.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_hustapp_sub ON users(hustapp_sub) WHERE hustapp_sub IS NOT NULL',
  );
  applyVersionMigrations(d);
}

/**
 * 大版本迁移步骤: 每个版本执行一次 (meta 表记录, 幂等):
 * - clearCombatCodes: 清空多人代码匹配池 (所有玩家恢复"未上传代码"状态)
 * - snapshotLabel: 冻结旧版本排行榜为快照 Tab (必须先于清空单人提交)
 * - clearSingleSubmissions: 清空单人提交 (旧成绩已冻结进快照, 新版本榜单从空开始)
 * v1/v2 执行全部步骤; v3 冻结 v2.x 排行榜并清空单人提交/多人对战提交, 开启全新 v3.x 榜。
 */
interface VersionMigration {
  version: string;
  clearCombatCodes?: boolean;
  snapshotLabel?: string;
  clearSingleSubmissions?: boolean;
}

const VERSION_MIGRATIONS: VersionMigration[] = [
  {
    version: 'v1.0.0',
    clearCombatCodes: true,
    snapshotLabel: PREV_LEADERBOARD_VERSION,
    clearSingleSubmissions: true,
  },
  {
    version: 'v2.0.0',
    clearCombatCodes: true,
    snapshotLabel: PREV_LEADERBOARD_VERSION,
    clearSingleSubmissions: true,
  },
  {
    version: 'v3.0.0',
    clearCombatCodes: true,
    snapshotLabel: 'v2.x',
    clearSingleSubmissions: true,
  },
];

function applyVersionMigrations(d: DatabaseSync): void {
  for (const migration of VERSION_MIGRATIONS) {
    const { version, clearCombatCodes, snapshotLabel, clearSingleSubmissions } = migration;
    const applied = (key: string): boolean =>
      d.prepare('SELECT 1 FROM meta WHERE key = ?').get(key) !== undefined;
    const mark = (key: string): void => {
      d.prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)').run(
        key,
        String(Date.now()),
      );
    };
    const prefix = `${version}.`;
    if (clearCombatCodes && !applied(`${prefix}clear-combat-codes`)) {
      d.exec('DELETE FROM combat_codes');
      mark(`${prefix}clear-combat-codes`);
    }
    if (snapshotLabel && !applied(`${prefix}leaderboard-snapshot`)) {
      takeLeaderboardSnapshot(d, snapshotLabel);
      mark(`${prefix}leaderboard-snapshot`);
    }
    if (clearSingleSubmissions && !applied(`${prefix}clear-single-submissions`)) {
      d.exec('DELETE FROM single_submissions');
      mark(`${prefix}clear-single-submissions`);
    }
  }
}

/** 冻结当前排行榜为指定版本快照 (V0.x → 固定 Tab) */
export function takeLeaderboardSnapshot(d: DatabaseSync, version: string): void {
  const rows = d
    .prepare(
      `SELECT COALESCE(u.display_name, u.github_login) AS name, MAX(s.score) AS score,
              u.avatar_url, u.provider, u.github_id, u.github_login
       FROM single_submissions s JOIN users u ON u.id = s.user_id
       WHERE s.score IS NOT NULL AND s.challenge_id = 'classic' AND s.season_id = 'all-time'
       GROUP BY s.user_id
       ORDER BY score DESC LIMIT 50`,
    )
    .all() as unknown as {
    name: string;
    score: number;
    avatar_url: string | null;
    provider: string;
    github_id: number | null;
    github_login: string;
  }[];
  const payload = rows.map((r) => ({
    name: r.name,
    score: r.score,
    avatar: userAvatarUrl(r),
  }));
  d.prepare(
    'INSERT OR REPLACE INTO leaderboard_snapshots (version, payload, created_at) VALUES (?, ?, ?)',
  ).run(version, JSON.stringify(payload), Date.now());
}

export function listLeaderboardSnapshots(): LeaderboardSnapshotRow[] {
  return getDb()
    .prepare('SELECT * FROM leaderboard_snapshots ORDER BY version')
    .all() as unknown as LeaderboardSnapshotRow[];
}

/** 按显示名索引当前用户头像 (供无 avatar 字段的旧排行榜快照补齐; 同名账号头像不同则返回 null) */
export function avatarsByDisplayName(): Map<string, string | null> {
  const rows = getDb()
    .prepare(
      `SELECT COALESCE(display_name, github_login) AS name,
              avatar_url, provider, github_id, github_login
       FROM users`,
    )
    .all() as unknown as {
    name: string;
    avatar_url: string | null;
    provider: string;
    github_id: number | null;
    github_login: string;
  }[];
  const map = new Map<string, string | null>();
  for (const r of rows) {
    const avatar = userAvatarUrl(r);
    if (!map.has(r.name)) map.set(r.name, avatar);
    else if (map.get(r.name) !== avatar) map.set(r.name, null);
  }
  return map;
}

/** 指定用户的最高分及其在整个榜单上的名次 (1-based), 无成绩返回 null */
export function userRank(
  login: string,
  challengeId = 'classic',
  seasonId = 'all-time',
): { name: string; score: number; rank: number; avatar: string | null } | null {
  const d = getDb();
  const row = d
    .prepare(
      `SELECT COALESCE(u.display_name, u.github_login) AS name, MAX(s.score) AS score,
              u.avatar_url, u.provider, u.github_id, u.github_login
       FROM single_submissions s JOIN users u ON u.id = s.user_id
       WHERE COALESCE(u.display_name, u.github_login) = ? AND s.score IS NOT NULL${NEW_VALIDATION_FILTER}
         AND s.challenge_id = ? AND s.season_id = ?
       GROUP BY s.user_id`,
    )
    .get(login, challengeId, seasonId) as unknown as
    | {
        name: string;
        score: number;
        avatar_url: string | null;
        provider: string;
        github_id: number | null;
        github_login: string;
      }
    | undefined;
  if (!row) return null;
  const rank = singleRankForScore(row.score, challengeId, seasonId);
  return { name: row.name, score: row.score, rank, avatar: userAvatarUrl(row) };
}

/** 按用户 id 查询其最佳成绩与竞争排名 (当前登录者排行榜粘性行使用) */
export function userRankById(
  userId: number,
  challengeId = 'classic',
  seasonId = 'all-time',
): { name: string; score: number; rank: number; avatar: string | null } | null {
  const best = getSingleBest(userId, challengeId, seasonId);
  if (!best) return null;
  const user = getUserById(userId);
  if (!user) return null;
  return {
    name: userDisplayName(user),
    score: best.bestScore,
    rank: singleRankForScore(best.bestScore, challengeId, seasonId),
    avatar: userAvatarUrl(user),
  };
}

export function upsertUserByLogin(login: string, githubId: number | null = null): UserRow {
  const d = getDb();
  const existing = d.prepare('SELECT * FROM users WHERE github_login = ?').get(login) as unknown as
    UserRow | undefined;
  if (existing) {
    // 老用户首次带 github_id 登录时补全
    if (existing.github_id == null && githubId != null) {
      d.prepare('UPDATE users SET github_id = ? WHERE id = ?').run(githubId, existing.id);
      return { ...existing, github_id: githubId };
    }
    return existing;
  }
  const now = Date.now();
  const info = d
    .prepare('INSERT INTO users (github_login, github_id, created_at) VALUES (?, ?, ?)')
    .run(login, githubId, now);
  return {
    id: Number(info.lastInsertRowid),
    github_login: login,
    github_id: githubId,
    provider: 'github',
    hustapp_sub: null,
    display_name: null,
    avatar_url: null,
    created_at: now,
  };
}

/** 按 HUSTAPP subject 创建/更新独立账号 (不与 GitHub 账号合并) */
export function upsertHustappUser(
  subject: string,
  displayName: string,
  avatarUrl: string | null,
): UserRow {
  const d = getDb();
  const existing = d
    .prepare('SELECT * FROM users WHERE hustapp_sub = ?')
    .get(subject) as unknown as UserRow | undefined;
  if (existing) {
    d.prepare('UPDATE users SET display_name = ?, avatar_url = ?, provider = ? WHERE id = ?').run(
      displayName,
      avatarUrl,
      'hustapp',
      existing.id,
    );
    return { ...existing, display_name: displayName, avatar_url: avatarUrl, provider: 'hustapp' };
  }
  const now = Date.now();
  const login = `hustapp:${subject}`;
  const info = d
    .prepare(
      'INSERT INTO users (github_login, provider, hustapp_sub, display_name, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(login, 'hustapp', subject, displayName, avatarUrl, now);
  return {
    id: Number(info.lastInsertRowid),
    github_login: login,
    github_id: null,
    provider: 'hustapp',
    hustapp_sub: subject,
    display_name: displayName,
    avatar_url: avatarUrl,
    created_at: now,
  };
}

export function getUserById(id: number): UserRow | null {
  return (
    (getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as
      UserRow | undefined) ?? null
  );
}

export function createSession(userId: number): string {
  const d = getDb();
  const token = randomToken();
  d.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    Date.now(),
  );
  return token;
}

export function getUserBySession(token: string | null): UserRow | null {
  if (!token) return null;
  const row = getDb().prepare('SELECT * FROM sessions WHERE token = ?').get(token) as unknown as
    SessionRow | undefined;
  if (!row) return null;
  return getUserById(row.user_id);
}

export function deleteSession(token: string): void {
  getDb().prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

/** 暂存 MCP 登录凭证 (按 OAuth state), 供无状态 MCP 客户端在 login_finish 领取 */
export function setLoginToken(state: string, token: string): void {
  getDb()
    .prepare(
      'INSERT INTO login_tokens (state, token, created_at) VALUES (?, ?, ?) ON CONFLICT(state) DO UPDATE SET token = excluded.token, created_at = excluded.created_at',
    )
    .run(state, token, Date.now());
}

/** 领取 (并删除) 登录凭证; 过期或不存在返回 null */
export function takeLoginToken(state: string, ttlMs: number): string | null {
  const d = getDb();
  const row = d.prepare('SELECT token, created_at FROM login_tokens WHERE state = ?').get(state) as
    { token: string; created_at: number } | undefined;
  if (!row || Date.now() - row.created_at > ttlMs) {
    d.prepare('DELETE FROM login_tokens WHERE state = ?').run(state);
    return null;
  }
  d.prepare('DELETE FROM login_tokens WHERE state = ?').run(state);
  return row.token;
}

/** 暂存 MCP HUSTAPP 登录事务 (按 state), 供无 Cookie 回调时取回 PKCE verifier/nonce */
export function setHustappLoginTransaction(state: string, payload: string): void {
  getDb()
    .prepare(
      'INSERT INTO hustapp_login_transactions (state, payload, created_at) VALUES (?, ?, ?) ON CONFLICT(state) DO UPDATE SET payload = excluded.payload, created_at = excluded.created_at',
    )
    .run(state, payload, Date.now());
}

/** 领取 (并删除) MCP HUSTAPP 登录事务; 过期或不存在返回 null */
export function takeHustappLoginTransaction(state: string, ttlMs: number): string | null {
  const d = getDb();
  const row = d
    .prepare('SELECT payload, created_at FROM hustapp_login_transactions WHERE state = ?')
    .get(state) as { payload: string; created_at: number } | undefined;
  if (!row || Date.now() - row.created_at > ttlMs) {
    d.prepare('DELETE FROM hustapp_login_transactions WHERE state = ?').run(state);
    return null;
  }
  d.prepare('DELETE FROM hustapp_login_transactions WHERE state = ?').run(state);
  return row.payload;
}

/**
 * 排行榜只统计新式验证载荷 (scores/replays 数组; 新提交单局, 历史提交多局) 的提交: 此类提交的 replay 列为
 * `{"scores": [...], "replays": [...]}` 载荷; 旧式单局验证的 replay 为单个
 * ReplayFile (以 `{"mode":` 开头), 不计入 v2.1.0 之后的排行榜。
 */
const NEW_VALIDATION_FILTER = ` AND s.replay LIKE '{"scores":%'`;

export function recordSingleSubmission(
  userId: number,
  code: string,
  score: number | null,
  error: string | null,
  replay: string | null = null,
  challengeId = 'classic',
  seasonId = 'all-time',
): void {
  getDb()
    .prepare(
      `INSERT INTO single_submissions
        (user_id, code, score, error, replay, challenge_id, season_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(userId, code, score, error, replay, challengeId, seasonId, Date.now());
}

/** 取某条单人提交记录 (仅本人可见) */
export function getSingleSubmission(id: number, userId: number): SingleSubmissionRow | null {
  const row = getDb()
    .prepare('SELECT * FROM single_submissions WHERE id = ? AND user_id = ?')
    .get(id, userId) as unknown as SingleSubmissionRow | undefined;
  return row ?? null;
}

export function listSingleHistory(
  userId: number,
  limit = 50,
  challengeId = 'classic',
  seasonId = 'all-time',
): SingleSubmissionRow[] {
  return getDb()
    .prepare(
      `SELECT * FROM single_submissions
       WHERE user_id = ? AND challenge_id = ? AND season_id = ?
       ORDER BY id DESC LIMIT ?`,
    )
    .all(userId, challengeId, seasonId, limit) as unknown as SingleSubmissionRow[];
}

/** 限时挑战提交历史 (可按 season 过滤; 不传则返回该用户全部限时挑战提交) */
export function listLimitedHistory(
  userId: number,
  seasonId?: string | null,
  limit = 50,
): SingleSubmissionRow[] {
  if (seasonId) {
    return getDb()
      .prepare(
        `SELECT * FROM single_submissions
         WHERE user_id = ? AND challenge_id = 'limited' AND season_id = ?
         ORDER BY id DESC LIMIT ?`,
      )
      .all(userId, seasonId, limit) as unknown as SingleSubmissionRow[];
  }
  return getDb()
    .prepare(
      `SELECT * FROM single_submissions
       WHERE user_id = ? AND challenge_id = 'limited'
       ORDER BY id DESC LIMIT ?`,
    )
    .all(userId, limit) as unknown as SingleSubmissionRow[];
}

export function leaderboard(
  limit = 50,
  challengeId = 'classic',
  seasonId = 'all-time',
): { user_id: number; name: string; score: number; avatar: string | null }[] {
  const rows = getDb()
    .prepare(
      `SELECT u.id AS user_id, COALESCE(u.display_name, u.github_login) AS name, MAX(s.score) AS score,
              u.avatar_url, u.provider, u.github_id, u.github_login
       FROM single_submissions s JOIN users u ON u.id = s.user_id
       WHERE s.score IS NOT NULL${NEW_VALIDATION_FILTER}
         AND s.challenge_id = ? AND s.season_id = ?
       GROUP BY s.user_id
       ORDER BY score DESC LIMIT ?`,
    )
    .all(challengeId, seasonId, limit) as unknown as {
    user_id: number;
    name: string;
    score: number;
    avatar_url: string | null;
    provider: string;
    github_id: number | null;
    github_login: string;
  }[];
  return rows.map((r) => ({
    user_id: r.user_id,
    name: r.name,
    score: r.score,
    avatar: userAvatarUrl(r),
  }));
}

/** 指定挑战/赛期内, 某用户的最佳成绩与提交次数 */
export function getSingleBest(
  userId: number,
  challengeId = 'classic',
  seasonId = 'all-time',
): { bestScore: number; submissions: number; updatedAt: number } | null {
  const row = getDb()
    .prepare(
      `SELECT MAX(score) AS bestScore, COUNT(*) AS submissions, MAX(created_at) AS updatedAt
       FROM single_submissions s
       WHERE s.user_id = ? AND s.score IS NOT NULL${NEW_VALIDATION_FILTER}
         AND s.challenge_id = ? AND s.season_id = ?`,
    )
    .get(userId, challengeId, seasonId) as unknown as
    { bestScore: number | null; submissions: number; updatedAt: number | null } | undefined;
  if (!row || row.bestScore == null || row.updatedAt == null) return null;
  return { bestScore: row.bestScore, submissions: row.submissions, updatedAt: row.updatedAt };
}

/** 给定最佳成绩在指定挑战/赛期内的名次 (竞争排名: 更高成绩人数 + 1, 同分并列) */
export function singleRankForScore(
  score: number,
  challengeId = 'classic',
  seasonId = 'all-time',
): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS cnt FROM (
         SELECT s.user_id
         FROM single_submissions s
         WHERE s.score IS NOT NULL${NEW_VALIDATION_FILTER}
           AND s.challenge_id = ? AND s.season_id = ?
         GROUP BY s.user_id
         HAVING MAX(s.score) > ?
       )`,
    )
    .get(challengeId, seasonId, score) as unknown as { cnt: number };
  return row.cnt + 1;
}

/** 已结束赛期的归档成绩 (未来每周挑战等模式写入, 个人页按 challenge 聚合展示) */
export function listSingleChallengeRecords(userId: number): SingleChallengeRecordRow[] {
  return getDb()
    .prepare(
      'SELECT * FROM single_challenge_records WHERE user_id = ? ORDER BY finalized_at DESC, id DESC',
    )
    .all(userId) as unknown as SingleChallengeRecordRow[];
}

/** 写入/更新一条已结束赛期的归档成绩 (供未来赛期结算使用) */
export function upsertSingleChallengeRecord(record: {
  userId: number;
  challengeId: string;
  seasonId: string;
  title: string;
  label: string;
  kind: string;
  periodStart?: number | null;
  periodEnd?: number | null;
  bestScore: number;
  rank: number | null;
  medal: string | null;
  submissions: number;
  finalizedAt: number;
}): void {
  const now = Date.now();
  getDb()
    .prepare(
      `INSERT INTO single_challenge_records
        (user_id, challenge_id, season_id, title, label, kind, period_start, period_end,
         best_score, rank, medal, submissions, finalized_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, challenge_id, season_id) DO UPDATE SET
         title = excluded.title, label = excluded.label, kind = excluded.kind,
         period_start = excluded.period_start, period_end = excluded.period_end,
         best_score = excluded.best_score, rank = excluded.rank, medal = excluded.medal,
         submissions = excluded.submissions, finalized_at = excluded.finalized_at`,
    )
    .run(
      record.userId,
      record.challengeId,
      record.seasonId,
      record.title,
      record.label,
      record.kind,
      record.periodStart ?? null,
      record.periodEnd ?? null,
      record.bestScore,
      record.rank,
      record.medal,
      record.submissions,
      record.finalizedAt,
      now,
    );
}

export function getCombatCode(userId: number): CombatCodeRow | null {
  return (
    (getDb().prepare('SELECT * FROM combat_codes WHERE user_id = ?').get(userId) as unknown as
      CombatCodeRow | undefined) ?? null
  );
}

export function upsertCombatCode(userId: number, code: string): void {
  getDb()
    .prepare(
      `INSERT INTO combat_codes (user_id, code, wins, losses, updated_at)
       VALUES (?, ?, 0, 0, ?)
       ON CONFLICT(user_id) DO UPDATE SET code = excluded.code, wins = 0, losses = 0, updated_at = excluded.updated_at`,
    )
    .run(userId, code, Date.now());
}

export function recordCombatResult(winnerUserId: number | null, loserUserId: number): void {
  const d = getDb();
  if (winnerUserId !== null) {
    d.prepare('UPDATE combat_codes SET wins = wins + 1 WHERE user_id = ?').run(winnerUserId);
    d.prepare('UPDATE combat_codes SET losses = losses + 1 WHERE user_id = ?').run(loserUserId);
  } else {
    d.prepare('UPDATE combat_codes SET losses = losses + 1 WHERE user_id = ?').run(loserUserId);
  }
}

export function listCombatCodesExcluding(
  userId: number,
): { id: number; name: string; wins: number; losses: number }[] {
  return getDb()
    .prepare(
      `SELECT u.id, COALESCE(u.display_name, u.github_login) AS name, c.wins, c.losses
       FROM combat_codes c JOIN users u ON u.id = c.user_id
       WHERE c.user_id != ? ORDER BY (c.wins * 1.0 / MAX(c.wins + c.losses, 1)) DESC, c.wins DESC`,
    )
    .all(userId) as unknown as { id: number; name: string; wins: number; losses: number }[];
}

export function insertMatch(
  roomId: string,
  player1Id: number,
  player2Id: number,
  winnerId: number | null,
  result: string | null,
  replay: string,
): number {
  const info = getDb()
    .prepare(
      'INSERT INTO matches (room_id, player1_id, player2_id, winner_id, result, replay, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(roomId, player1Id, player2Id, winnerId, result, replay, Date.now());
  return Number(info.lastInsertRowid);
}

export function getMatch(id: number): MatchRow | null {
  return (
    (getDb().prepare('SELECT * FROM matches WHERE id = ?').get(id) as unknown as
      MatchRow | undefined) ?? null
  );
}

export function listMatchesForUser(
  userId: number,
  limit = 50,
): {
  id: number;
  opponent: string;
  opponentId: number;
  result: 'win' | 'loss' | 'draw' | 'error';
  created_at: number;
}[] {
  return getDb()
    .prepare(
      `SELECT m.id,
              CASE WHEN m.player1_id = ? THEN COALESCE(u2.display_name, u2.github_login) ELSE COALESCE(u1.display_name, u1.github_login) END AS opponent,
              CASE WHEN m.player1_id = ? THEN m.player2_id ELSE m.player1_id END AS opponentId,
              CASE
                WHEN m.winner_id = ? THEN 'win'
                WHEN m.winner_id IS NULL AND m.result = 'draw' THEN 'draw'
                WHEN m.winner_id IS NULL THEN 'error'
                ELSE 'loss'
              END AS result,
              m.created_at
       FROM matches m
       JOIN users u1 ON u1.id = m.player1_id
       JOIN users u2 ON u2.id = m.player2_id
       WHERE m.player1_id = ? OR m.player2_id = ?
       ORDER BY m.id DESC LIMIT ?`,
    )
    .all(userId, userId, userId, userId, userId, limit) as unknown as {
    id: number;
    opponent: string;
    opponentId: number;
    result: 'win' | 'loss' | 'draw' | 'error';
    created_at: number;
  }[];
}

function randomToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// 限时挑战 (每周挑战 / 特殊活动)
// ---------------------------------------------------------------------------

export function upsertLimitedChallenge(
  row: Omit<
    LimitedChallengeRow,
    'created_at' | 'settled_at' | 'description' | 'preset' | 'source_file' | 'config_hash'
  > & {
    description?: string | null;
    preset?: string | null;
    source_file?: string | null;
    config_hash?: string | null;
    created_at?: number;
  },
): void {
  const now = row.created_at ?? Date.now();
  getDb()
    .prepare(
      `INSERT INTO limited_challenges
        (id, kind, title, description, start_at, end_at, max_turns, preset, map, weather,
         source, source_file, config_hash, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind, title = excluded.title, description = excluded.description,
         start_at = excluded.start_at, end_at = excluded.end_at, max_turns = excluded.max_turns,
         preset = excluded.preset, map = excluded.map, weather = excluded.weather,
         source = excluded.source, source_file = excluded.source_file,
         config_hash = excluded.config_hash, status = excluded.status`,
    )
    .run(
      row.id,
      row.kind,
      row.title,
      row.description ?? null,
      row.start_at,
      row.end_at,
      row.max_turns,
      row.preset ?? null,
      row.map,
      row.weather,
      row.source,
      row.source_file ?? null,
      row.config_hash ?? null,
      row.status,
      now,
    );
}

export function getLimitedChallengeById(id: string): LimitedChallengeRow | null {
  return (
    (getDb().prepare('SELECT * FROM limited_challenges WHERE id = ?').get(id) as unknown as
      LimitedChallengeRow | undefined) ?? null
  );
}

export function listLimitedChallenges(statuses?: string[]): LimitedChallengeRow[] {
  if (statuses && statuses.length > 0) {
    const marks = statuses.map(() => '?').join(',');
    return getDb()
      .prepare(`SELECT * FROM limited_challenges WHERE status IN (${marks}) ORDER BY start_at`)
      .all(...statuses) as unknown as LimitedChallengeRow[];
  }
  return getDb()
    .prepare('SELECT * FROM limited_challenges ORDER BY start_at')
    .all() as unknown as LimitedChallengeRow[];
}

export function setLimitedChallengeStatus(
  id: string,
  status: string,
  settledAt: number | null = null,
): void {
  getDb()
    .prepare(
      'UPDATE limited_challenges SET status = ?, settled_at = COALESCE(?, settled_at) WHERE id = ?',
    )
    .run(status, settledAt, id);
}

/** 当前生效的活动: active 且时间覆盖 now; 特殊活动优先 */
export function findActiveLimitedChallenge(
  now: number,
  includeClosing = false,
): LimitedChallengeRow | null {
  if (!includeClosing) {
    const row = getDb()
      .prepare(
        `SELECT * FROM limited_challenges
         WHERE status = 'active' AND start_at <= ? AND end_at > ?
         ORDER BY CASE kind WHEN 'special' THEN 0 ELSE 1 END, start_at DESC LIMIT 1`,
      )
      .get(now, now) as unknown as LimitedChallengeRow | undefined;
    return row ?? null;
  }
  const row = getDb()
    .prepare(
      `SELECT * FROM limited_challenges
       WHERE status = 'closing' OR (status = 'active' AND start_at <= ? AND end_at > ?)
       ORDER BY CASE WHEN status = 'closing' THEN 0 ELSE 1 END,
                CASE kind WHEN 'special' THEN 0 ELSE 1 END, start_at DESC LIMIT 1`,
    )
    .get(now, now) as unknown as LimitedChallengeRow | undefined;
  return row ?? null;
}

export function findSpecialOverlap(
  startAt: number,
  endAt: number,
  excludeId?: string,
): LimitedChallengeRow | null {
  const row = getDb()
    .prepare(
      `SELECT * FROM limited_challenges
       WHERE kind = 'special' AND status IN ('scheduled','active','closing')
         AND start_at < ? AND end_at > ? ${excludeId ? 'AND id != ?' : ''}
       LIMIT 1`,
    )
    .get(...(excludeId ? [endAt, startAt, excludeId] : [endAt, startAt])) as unknown as
    LimitedChallengeRow | undefined;
  return row ?? null;
}

/** 查找覆盖指定时间槽的特殊活动 (排期/激活时用于跳过普通周挑战) */
export function findSpecialCovering(startAt: number, endAt: number): LimitedChallengeRow | null {
  const row = getDb()
    .prepare(
      `SELECT * FROM limited_challenges
       WHERE kind = 'special' AND status IN ('scheduled','active','closing')
         AND start_at <= ? AND end_at >= ?
       LIMIT 1`,
    )
    .get(startAt, endAt) as unknown as LimitedChallengeRow | undefined;
  return row ?? null;
}

/** 取消特殊活动覆盖的尚未开始的普通周挑战 */
export function cancelCoveredWeeklyChallenges(startAt: number, endAt: number): string[] {
  const d = getDb();
  const rows = d
    .prepare(
      `SELECT id FROM limited_challenges
       WHERE kind = 'weekly' AND status = 'scheduled' AND start_at < ? AND end_at > ?`,
    )
    .all(endAt, startAt) as unknown as { id: string }[];
  if (rows.length === 0) return [];
  d.prepare(
    `UPDATE limited_challenges SET status = 'cancelled'
     WHERE kind = 'weekly' AND status = 'scheduled' AND start_at < ? AND end_at > ?`,
  ).run(endAt, startAt);
  return rows.map((r) => r.id);
}

export function cancelLimitedChallenge(id: string): void {
  getDb()
    .prepare(
      "UPDATE limited_challenges SET status = 'cancelled' WHERE id = ? AND status = 'scheduled'",
    )
    .run(id);
}

// ---------------------------------------------------------------------------
// 通用 meta 键值存取 (限时挑战预设洗牌袋状态等)
// ---------------------------------------------------------------------------

export function getMetaValue(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM meta WHERE key = ?').get(key) as unknown as
    { value: string } | undefined;
  return row?.value ?? null;
}

export function setMetaValue(key: string, value: string): void {
  getDb()
    .prepare(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    )
    .run(key, value);
}
