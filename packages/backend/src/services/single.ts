// 单人种植验证服务: 接收玩家代码, 在服务端连续执行完整对局,
// 正常结束记录分数进排行榜, 否则记录报错信息。
import { SINGLE_CHALLENGE, ReplayFile } from '@robofarm/shared';
import { runCodeOnChallenge } from './validation';
import {
  listSingleHistory,
  leaderboard,
  recordSingleSubmission,
  getSingleSubmission,
  ensureCwd,
  userRank,
  userRankById,
  listLeaderboardSnapshots,
  avatarsByDisplayName,
  LEADERBOARD_VERSION,
} from '../db';
import { availableParallelism } from 'node:os';

const stamp = () => new Date().toISOString();

export interface ValidationStatus {
  busy: boolean;
  progress: number;
  score: number | null;
  error: string | null;
  /** 各局单独得分 (新提交仅 1 局; 历史数据可能包含多局) */
  runs: number[];
}

const states = new Map<number, ValidationStatus>();

const IDLE: ValidationStatus = { busy: false, progress: 1, score: null, error: null, runs: [] };

/**
 * 全局并发验证上限 (env: SINGLE_MAX_CONCURRENT)。
 * 每个验证占一个 worker_thread (线程), 默认按 CPU 核心数自动选择 (感知容器 cgroup 限额),
 * 以 32 为上限防止小内存机器被并发拖垮。
 */
const MAX_CONCURRENT = (() => {
  const explicit = Number(process.env.SINGLE_MAX_CONCURRENT);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  return Math.min(32, Math.max(1, availableParallelism()));
})();
let activeValidations = 0;

function statusOf(userId: number): ValidationStatus {
  return states.get(userId) ?? IDLE;
}

/**
 * 启动一次验证。同一用户同时只能运行一次 (busy);
 * 全局并发超过上限时返回繁忙错误。
 */
export async function startValidation(
  userId: number,
  code: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const st = statusOf(userId);
  if (st.busy) return { ok: false, error: '已有程序正在运行, 请等待完成' };
  if (activeValidations >= MAX_CONCURRENT) {
    return { ok: false, error: '服务器繁忙, 请稍后重试' };
  }
  activeValidations += 1;
  states.set(userId, { busy: true, progress: 0, score: null, error: null, runs: [] });
  runValidation(userId, code)
    .catch(() => {
      // runValidation 内部已处理错误
    })
    .finally(() => {
      activeValidations -= 1;
    });
  return { ok: true };
}

async function runValidation(userId: number, code: string): Promise<void> {
  let score: number | null = null;
  let error: string | null = null;
  const runScores: number[] = [];
  const runReplays: (ReplayFile | null)[] = [];
  try {
    ensureCwd(); // cwd 可能被外部删除, 运行前自愈
    console.log(
      `[${stamp()}] [single] user=${userId} 开始验证 (${SINGLE_CHALLENGE.maxTurns} 回合)`,
    );
    const result = await runCodeOnChallenge(code, {
      challengeId: SINGLE_CHALLENGE.id,
      seasonId: 'all-time',
      maxTurns: SINGLE_CHALLENGE.maxTurns,
      createWorld: () => SINGLE_CHALLENGE.createWorld(),
      onProgress: (ratio) => {
        const st = states.get(userId);
        if (st) st.progress = ratio;
      },
    });
    if (result.error) {
      error = result.error;
    } else if (result.score != null) {
      score = result.score;
      runScores.push(result.score);
      runReplays.push(result.replayFile);
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  } finally {
    const st = states.get(userId);
    if (st) {
      st.busy = false;
      st.progress = 1;
      st.score = score;
      st.error = error;
      st.runs = runScores;
    }
    // 复用多局载荷数组格式 (新提交长度为 1); 旧记录为单个 ReplayFile, 读取时兼容
    let replayJson: string | null;
    try {
      replayJson = JSON.stringify({ scores: runScores, replays: runReplays });
    } catch {
      replayJson = null; // 录制失败不阻塞入库
    }
    recordSingleSubmission(userId, code, score, error, replayJson, SINGLE_CHALLENGE.id, 'all-time');
    console.log(
      `[${stamp()}] [single] user=${userId} 验证完成 score=${score ?? '-'} runs=[${runScores.join(', ')}]${error ? ` error=${error}` : ''}`,
    );
  }
}

function replayFromSubmission(
  row: ReturnType<typeof getSingleSubmission>,
  run: number,
): { file: unknown } | { error: string } {
  if (!row) return { error: '记录不存在' };
  if (!row.replay) return { error: '该记录没有回放' };
  try {
    const parsed = JSON.parse(row.replay) as Record<string, unknown>;
    if (Array.isArray(parsed.replays)) {
      const files = parsed.replays as unknown[];
      const idx = Number.isInteger(run) && run >= 0 && run < files.length ? run : 0;
      const file = files[idx];
      return file ? { file } : { error: '该局没有回放' };
    }
    return { file: parsed };
  } catch {
    return { error: '回放数据损坏' };
  }
}

/** 下载某条单人提交的回放文件; run 指定取第几局 (0 起), 旧记录 (单局) 忽略该参数 */
export function singleReplay(
  submissionId: number,
  userId: number,
  run = 0,
): { file: unknown } | { error: string } {
  return replayFromSubmission(getSingleSubmission(submissionId, userId), run);
}

/** 下载某条限时挑战提交的回放文件 (仅限 challenge_id='limited' 的记录) */
export function limitedReplay(
  submissionId: number,
  userId: number,
  run = 0,
): { file: unknown } | { error: string } {
  const row = getSingleSubmission(submissionId, userId);
  if (!row || row.challenge_id !== 'limited') return { error: '记录不存在' };
  return replayFromSubmission(row, run);
}

/** 各局得分 (解析多局回放载荷; 旧记录返回 null) */
export function submissionRuns(row: { replay: string | null }): number[] | null {
  if (!row.replay) return null;
  try {
    const parsed = JSON.parse(row.replay) as Record<string, unknown>;
    return Array.isArray(parsed.scores) ? (parsed.scores as number[]) : null;
  } catch {
    return null;
  }
}

export function validationStatus(userId: number): ValidationStatus {
  return statusOf(userId);
}

export function singleHistory(userId: number) {
  // 列表不携带完整回放 (体积大), 只返回各局得分与"是否有回放可下载"
  return listSingleHistory(userId).map((r) => ({
    id: r.id,
    score: r.score,
    error: r.error,
    runs: submissionRuns(r),
    has_replay: !!r.replay,
    created_at: r.created_at,
  }));
}

export function singleLeaderboard(userId: number | null) {
  // 历次大版本的冻结排行榜 + 当前版本的实时榜 (前端以 Tab 展示)
  const raw = leaderboard(50);
  let prevScore: number | null = null;
  let prevRank = 0;
  const live = raw.map((e, i) => {
    const rank = prevScore !== null && e.score === prevScore ? prevRank : i + 1;
    prevScore = e.score;
    prevRank = rank;
    return {
      name: e.name,
      score: e.score,
      rank,
      avatar: e.avatar,
      me: e.user_id === userId,
    };
  });
  const avatarByName = avatarsByDisplayName();
  const tabs = listLeaderboardSnapshots().map((s) => ({
    version: s.version,
    current: false,
    entries: (
      JSON.parse(s.payload) as { name: string; score: number; avatar?: string | null }[]
    ).map((e, i) => ({
      ...e,
      avatar: e.avatar !== undefined ? e.avatar : (avatarByName.get(e.name) ?? null),
      rank: i + 1,
      me: false,
    })),
  }));
  tabs.push({ version: LEADERBOARD_VERSION, current: true, entries: live });
  const viewer = userId != null ? userRankById(userId) : null;
  return { tabs, viewer };
}

/** 指定玩家在当前版本的得分与全榜名次 */
export function singleUserRank(name: string) {
  return userRank(name);
}
