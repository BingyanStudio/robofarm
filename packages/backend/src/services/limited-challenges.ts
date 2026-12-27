// 限时挑战生命周期: 每周生成、整周特殊活动替换、验证任务、结算颁奖与 API 数据。
import {
  DEFAULT_MAX_TURNS,
  createSingleWorldFromMap,
  medalForRank,
  type LimitedChallengeCurrent,
  type LimitedChallengeSnapshot,
} from '@robofarm/shared';
import {
  cancelCoveredWeeklyChallenges,
  findActiveLimitedChallenge,
  findSpecialCovering,
  getLimitedChallengeById,
  getMetaValue,
  getSingleBest,
  leaderboard,
  listLimitedChallenges,
  listLimitedHistory,
  recordSingleSubmission,
  setLimitedChallengeStatus,
  setMetaValue,
  upsertLimitedChallenge,
  upsertSingleChallengeRecord,
} from '../db';
import {
  drawChallengeSeed,
  drawWeeklyPreset,
  generateWeeklySnapshot,
  type PresetBagState,
} from './limited-generator';
import { limitedRowToSnapshot } from './limited-model';
import {
  WEEK_MS,
  formatLocalDateTime,
  formatPeriodLabel,
  nextWeeklyBoundary,
  nextWeeklyGenerationTime,
  weeklyChallengeId,
  weeklySlotFor,
  weeklyTimezone,
  type WeeklySlot,
} from './limited-time';
import { submissionRuns } from './single';
import { runCodeOnChallenge } from './validation';

const stamp = () => new Date().toISOString();

function log(message: string): void {
  console.log(`[${stamp()}] [limited] ${message}`);
}

function warn(message: string): void {
  console.warn(`[${stamp()}] [limited] ${message}`);
}

export function cancelCoveredWeeklyBySpecial(startAt: number, endAt: number): string[] {
  const cancelled = cancelCoveredWeeklyChallenges(startAt, endAt);
  if (cancelled.length > 0) {
    log(`特殊活动覆盖周期 ${startAt}..${endAt}, 已取消预生成周挑战: ${cancelled.join(', ')}`);
  }
  return cancelled;
}

const PRESET_STATE_KEY = 'limited.presetState';

function readPresetState(): PresetBagState {
  const raw = getMetaValue(PRESET_STATE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<PresetBagState>;
      return {
        remaining: Array.isArray(parsed.remaining) ? parsed.remaining : [],
        last: typeof parsed.last === 'string' ? parsed.last : null,
      };
    } catch {
      // 状态损坏时回退到最近一次生成的周挑战预设
    }
  }
  const latestWeekly = listLimitedChallenges()
    .filter((r) => r.kind === 'weekly' && r.source === 'generated' && r.preset)
    .sort((a, b) => b.start_at - a.start_at)[0];
  return { remaining: [], last: latestWeekly?.preset ?? null };
}

export function saveGeneratedWeekly(
  slot: WeeklySlot,
  seed = drawChallengeSeed(),
): LimitedChallengeSnapshot {
  const id = weeklyChallengeId(slot.startAt);
  const presetChoice = drawWeeklyPreset(seed, readPresetState());
  const snapshot = generateWeeklySnapshot({
    seed,
    id,
    startAt: slot.startAt,
    endAt: slot.endAt,
    maxTurns: DEFAULT_MAX_TURNS,
    preset: presetChoice.preset,
  });
  upsertLimitedChallenge({
    id: snapshot.id,
    kind: snapshot.kind,
    title: snapshot.title,
    description: snapshot.description ?? null,
    start_at: snapshot.startAt,
    end_at: snapshot.endAt,
    max_turns: snapshot.maxTurns,
    preset: snapshot.preset ?? null,
    map: JSON.stringify(snapshot.map),
    weather: JSON.stringify(snapshot.weather),
    source: snapshot.source,
    status: 'scheduled',
  });
  setMetaValue(PRESET_STATE_KEY, JSON.stringify(presetChoice.state));
  log(
    `生成每周挑战 id=${snapshot.id} preset=${snapshot.preset} 剩余预设袋=[${presetChoice.state.remaining.join(',')}] 周期=${formatLocalDateTime(snapshot.startAt, weeklyTimezone())} ~ ${formatLocalDateTime(snapshot.endAt, weeklyTimezone())} 种子指纹=${seed.subarray(0, 8).toString('hex')}`,
  );
  return snapshot;
}

// ---------------------------------------------------------------------------
// 验证任务
// ---------------------------------------------------------------------------

export interface LimitedValidationStatus {
  busy: boolean;
  progress: number;
  score: number | null;
  error: string | null;
  runs: number[];
  seasonId: string | null;
}

const IDLE_LIMITED: LimitedValidationStatus = {
  busy: false,
  progress: 1,
  score: null,
  error: null,
  runs: [],
  seasonId: null,
};

const validationStates = new Map<string, LimitedValidationStatus>();
const activeTasks = new Map<string, Set<Promise<void>>>();

function stateKey(userId: number, seasonId: string): string {
  return `${userId}:${seasonId}`;
}

export function getLimitedValidationStatus(
  userId: number,
  seasonId?: string | null,
): LimitedValidationStatus {
  const sid = seasonId || findActiveLimitedChallenge(Date.now(), true)?.id || '';
  if (!sid) return { ...IDLE_LIMITED, runs: [] };
  const state = validationStates.get(stateKey(userId, sid));
  return state ? { ...state, runs: [...state.runs] } : { ...IDLE_LIMITED, seasonId: sid, runs: [] };
}

export async function waitForLimitedValidationIdle(seasonId: string): Promise<void> {
  for (;;) {
    const tasks = activeTasks.get(seasonId);
    if (!tasks || tasks.size === 0) return;
    log(`等待 ${seasonId} 的 ${tasks.size} 个验证任务完成...`);
    await Promise.allSettled([...tasks]);
  }
}

export async function startLimitedValidation(
  userId: number,
  code: string,
): Promise<{ ok: true; seasonId: string } | { ok: false; error: string }> {
  const now = Date.now();
  const row = findActiveLimitedChallenge(now, true);
  if (!row) {
    return { ok: false, error: '当前没有进行中的限时挑战' };
  }
  if (row.status === 'closing' || row.end_at <= now) {
    return { ok: false, error: '本周挑战已关闭, 正在结算' };
  }
  const key = stateKey(userId, row.id);
  const prev = validationStates.get(key);
  if (prev?.busy) return { ok: false, error: '已有程序正在运行, 请等待完成' };

  const snapshot = limitedRowToSnapshot(row);
  const state: LimitedValidationStatus = {
    busy: true,
    progress: 0,
    score: null,
    error: null,
    runs: [],
    seasonId: row.id,
  };
  validationStates.set(key, state);
  log(`user=${userId} 开始验证 挑战=${row.id} (${snapshot.title})`);
  const task = (async () => {
    const result = await runCodeOnChallenge(code, {
      challengeId: 'limited',
      seasonId: row.id,
      maxTurns: snapshot.maxTurns,
      createWorld: () => createWorldFromSnapshot(snapshot),
      challengeSnapshot: snapshot,
      onProgress: (ratio) => {
        state.progress = ratio;
      },
    });
    state.busy = false;
    state.progress = 1;
    state.score = result.score;
    state.error = result.error;
    state.runs = result.score == null ? [] : [result.score];
    let replayJson: string | null;
    try {
      replayJson = JSON.stringify({
        scores: state.runs,
        replays: [result.replayFile],
      });
    } catch {
      replayJson = null;
    }
    recordSingleSubmission(userId, code, result.score, result.error, replayJson, 'limited', row.id);
    log(
      `user=${userId} 验证完成 挑战=${row.id} score=${result.score ?? '-'}${result.error ? ` error=${result.error}` : ''}`,
    );
  })();
  let set = activeTasks.get(row.id);
  if (!set) {
    set = new Set();
    activeTasks.set(row.id, set);
  }
  set.add(task);
  void task
    .finally(() => {
      set?.delete(task);
      if (set && set.size === 0) activeTasks.delete(row.id);
    })
    .catch((err) =>
      warn(`验证任务异常: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`),
    );
  return { ok: true, seasonId: row.id };
}

function createWorldFromSnapshot(snapshot: LimitedChallengeSnapshot) {
  return createSingleWorldFromMap(snapshot.map, snapshot.maxTurns, snapshot.weather);
}

// ---------------------------------------------------------------------------
// 当前挑战 / 排行榜
// ---------------------------------------------------------------------------

export function getLimitedCurrent(now = Date.now()): LimitedChallengeCurrent {
  const row = findActiveLimitedChallenge(now, true);
  if (row) {
    return {
      challenge: limitedRowToSnapshot(row),
      status: row.status === 'closing' ? 'closing' : 'active',
      nextStartAt: row.status === 'closing' ? nextWeeklyBoundary(now) : null,
      serverNow: now,
    };
  }
  const scheduled = listLimitedChallenges(['scheduled'])
    .filter((r) => r.start_at > now)
    .sort((a, b) => a.start_at - b.start_at);
  return {
    challenge: null,
    status: 'waiting',
    nextStartAt: scheduled[0]?.start_at ?? nextWeeklyBoundary(now),
    serverNow: now,
  };
}

export function limitedLeaderboardData(userId: number | null, seasonId?: string | null) {
  const active = findActiveLimitedChallenge(Date.now(), true);
  const id = seasonId || active?.id || null;
  if (!id) return { seasonId: null, title: null, entries: [], ended: true };
  const row = getLimitedChallengeById(id);
  const entries = leaderboard(100, 'limited', id).map((e, i) => ({
    ...e,
    me: e.user_id === userId,
    rank: i + 1,
  }));
  // 竞争排名 (同分并列)
  for (let i = 0; i < entries.length; i++) {
    const prev = entries[i - 1];
    if (prev && entries[i].score === prev.score) entries[i].rank = prev.rank;
  }
  return {
    seasonId: id,
    title: row?.title ?? null,
    ended: !active || active.id !== id,
    entries,
  };
}

/** 当前用户的限时挑战提交历史 (可按 season 过滤), 含可下载回放标记 */
export function limitedHistory(userId: number, seasonId?: string | null) {
  return listLimitedHistory(userId, seasonId).map((r) => ({
    id: r.id,
    seasonId: r.season_id,
    score: r.score,
    error: r.error,
    runs: submissionRuns(r),
    has_replay: !!r.replay,
    created_at: r.created_at,
  }));
}

// ---------------------------------------------------------------------------
// 调度与结算
// ---------------------------------------------------------------------------

let tickRunning = false;

export async function tickLimitedChallenges(
  now = Date.now(),
  opts: { seed?: Buffer } = {},
): Promise<void> {
  if (tickRunning) return;
  tickRunning = true;
  try {
    await settleDue(now);
    ensureWeeklySchedule(now, opts.seed);
    activateDue(now);
  } catch (err) {
    warn(`调度失败: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  } finally {
    tickRunning = false;
  }
}

async function settleDue(now: number): Promise<void> {
  const due = listLimitedChallenges(['active', 'closing']).filter((r) => r.end_at <= now);
  for (const row of due) {
    setLimitedChallengeStatus(row.id, 'closing');
    log(
      `结算开始 id=${row.id} (${row.kind} ${row.title}) 周期结束=${formatLocalDateTime(row.end_at, weeklyTimezone())}`,
    );
    await waitForLimitedValidationIdle(row.id);
    const entries = leaderboard(100000, 'limited', row.id);
    const label = formatPeriodLabel(row.start_at, row.end_at, weeklyTimezone());
    let prevScore: number | null = null;
    let prevRank = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const rank = prevScore !== null && e.score === prevScore ? prevRank : i + 1;
      prevScore = e.score;
      prevRank = rank;
      const medal = medalForRank(rank);
      const best = getSingleBest(e.user_id, 'limited', row.id);
      upsertSingleChallengeRecord({
        userId: e.user_id,
        challengeId: 'limited',
        seasonId: row.id,
        title: row.title,
        label,
        kind: row.kind,
        periodStart: row.start_at,
        periodEnd: row.end_at,
        bestScore: e.score,
        rank,
        medal,
        submissions: best?.submissions ?? 1,
        finalizedAt: now,
      });
    }
    setLimitedChallengeStatus(row.id, 'settled', now);
    log(
      `结算完成 id=${row.id} 参与人数=${entries.length} 冠军=${entries[0]?.score ?? '-'} 归档=${entries.length}`,
    );
  }
}

function ensureWeeklySchedule(now: number, seed?: Buffer): void {
  const currentSlot = weeklySlotFor(now);
  const currentCovered = findSpecialCovering(currentSlot.startAt, currentSlot.endAt);
  const hasActive = findActiveLimitedChallenge(now, true) !== null;
  if (!currentCovered) {
    const existing = listLimitedChallenges().find(
      (r) => r.kind === 'weekly' && r.start_at === currentSlot.startAt && r.status !== 'cancelled',
    );
    if (!existing && (hasActive || now >= currentSlot.startAt)) {
      // 首次部署/错过生成窗口: 立即补生成当前周 (仍使用设备熵源)
      saveGeneratedWeekly(currentSlot, seed);
    }
  }
  // 下一个周期的预生成: 周日 23:00 起才生成
  const nextSlot: WeeklySlot = {
    startAt: nextWeeklyBoundary(now),
    endAt: nextWeeklyBoundary(now) + WEEK_MS,
  };
  const genTime = nextSlot.startAt - 55 * 60 * 1000;
  if (now >= genTime) {
    if (findSpecialCovering(nextSlot.startAt, nextSlot.endAt)) return;
    const existing = listLimitedChallenges().find(
      (r) => r.kind === 'weekly' && r.start_at === nextSlot.startAt && r.status !== 'cancelled',
    );
    if (!existing) saveGeneratedWeekly(nextSlot, seed);
  }
}

function activateDue(now: number): void {
  const active = findActiveLimitedChallenge(now, true);
  if (active) return;
  const candidates = listLimitedChallenges(['scheduled'])
    .filter((r) => r.start_at <= now && r.end_at > now)
    .sort(
      (a, b) =>
        (a.kind === 'special' ? 0 : 1) - (b.kind === 'special' ? 0 : 1) || b.start_at - a.start_at,
    );
  const chosen = candidates[0];
  if (!chosen) return;
  if (chosen.kind === 'special') {
    cancelCoveredWeeklyBySpecial(chosen.start_at, chosen.end_at);
  }
  for (const other of candidates.slice(1)) {
    setLimitedChallengeStatus(other.id, 'cancelled');
    log(`同周期存在优先级更高的挑战, 取消 id=${other.id}`);
  }
  setLimitedChallengeStatus(chosen.id, 'active');
  log(
    `激活挑战 id=${chosen.id} kind=${chosen.kind} title=${chosen.title} 截止=${formatLocalDateTime(chosen.end_at, weeklyTimezone())}`,
  );
}

let schedulerStarted = false;

export function startLimitedScheduler(): () => void {
  if (schedulerStarted) return () => undefined;
  schedulerStarted = true;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const arm = (): void => {
    if (stopped) return;
    const now = Date.now();
    const next = Math.min(nextWeeklyBoundary(now), nextWeeklyGenerationTime(now));
    const delay = Math.max(1000, next - now);
    log(`下次调度: ${formatLocalDateTime(next, weeklyTimezone())} (+${Math.round(delay / 1000)}s)`);
    timer = setTimeout(() => {
      void tickLimitedChallenges().then(() => {
        // 文件/边界变化后重新检查
        arm();
      });
    }, delay);
    timer.unref?.();
  };

  const poll = setInterval(() => {
    void tickLimitedChallenges();
  }, 30_000);
  poll.unref?.();

  void tickLimitedChallenges().then(arm);
  return () => {
    stopped = true;
    schedulerStarted = false;
    if (timer) clearTimeout(timer);
    clearInterval(poll);
  };
}
