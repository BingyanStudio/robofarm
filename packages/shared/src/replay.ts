// 回放文件: 按回合记录每位玩家每架无人机返回的操作 (本地坐标)、程序输出、
// 以及该回合移动仲裁的抢先顺序 (round.arbitration, 越靠前越优先)。
// - 录制: ReplayRecorder 按玩家包装程序, 捕获操作; 输出来自控制器的 log 事件;
//   抢先顺序来自 GameController.lastArbitration。
// - 播放: replayEvents 用记录的操作为脚本, 配合每回合抢先顺序重跑引擎。
// 旧回放文件兼容: 当前旧格式的 round.priority (玩家级代码字节数) 仍按旧规则重演;
// 更旧回放 (聚合 drones/output 且无 priority) 尽力播放 (按 droneId 查找, 全局 id 兜底)。
import {
  GameController,
  PlayerProgram,
  PlayerTurnResult,
  type TurnArbitrationEntry,
} from './game-controller';
import { normalizeOp } from './ops';
import { GameEvent, GameMode, InternalOperation } from './types';
import { GAME_VERSION } from './version';
import { singleChallengeById } from './single-challenge';
import { createSingleWorldFromMap } from './maps';
import type { LimitedChallengeSnapshot } from './limited-challenge';

/** 单回合内某架无人机的操作 */
export interface ReplayDroneOp {
  /** 玩家视角的本地无人机编号 (0..N-1) */
  id: number;
  /** 该回合返回的操作 (规范化后的纯对象, 本地坐标系) */
  op: InternalOperation | null;
}

/** 新格式: 某位玩家在该回合的记录 */
export interface ReplayPlayerRound {
  /** 玩家下标 (0 / 1) */
  player: number;
  /** 该玩家本回合各无人机的操作 */
  drones: ReplayDroneOp[];
  /** 该玩家本回合的程序输出 */
  output: string[];
}

/** 单回合记录 */
export interface ReplayRound {
  /** 回合数 (从 1 开始) */
  round: number;
  /**
   * 新格式: 本回合参与移动仲裁的无人机抢先顺序 (数组越靠前越优先, 即冲突胜者在前)。
   * 回放按此顺序重演仲裁, 不再依赖机器测量耗时。
   */
  arbitration?: TurnArbitrationEntry[];
  /**
   * 旧格式兼容: 各玩家的冲突仲裁优先级 (下标 = 玩家下标; 值 = 代码字节数, 越小越优先)。
   * 仅在旧回放 (无 arbitration) 时按旧规则重演。
   */
  priority?: number[];
  /** 新格式: 按玩家归属的操作与日志 */
  players?: ReplayPlayerRound[];
  /** 旧格式兼容: 聚合的操作列表 (无玩家归属) */
  drones?: ReplayDroneOp[];
  /** 旧格式兼容: 聚合的日志 (无玩家归属) */
  output?: string[];
}

/** 回放文件 (JSON) */
export interface ReplayFile {
  mode: GameMode;
  maxTurns: number;
  players: string[];
  /**
   * 单人挑战使用的地图/挑战 ID (旧回放缺失时按经典地图处理)。
   * 用于未来轮换地图后仍能用录制时的地图重推演。
   */
  challengeId?: string;
  /** 限时挑战赛季/活动 id (经典农场缺失) */
  seasonId?: string;
  /** 限时挑战快照 (地图/天气), 保证活动轮换后回放仍可重演 */
  challenge?: LimitedChallengeSnapshot;
  /**
   * 录制该回放时的游戏版本号 (GAME_VERSION), 播放时用于版本一致性检查;
   * 旧回放文件可能缺失。
   */
  version?: string;
  result: { type: 'finished' | 'error'; money?: number[]; message?: string } | null;
  rounds: ReplayRound[];
}

export interface ReplayPlayerConfig {
  name: string;
  frame: 'normal' | 'mirror';
  program: PlayerProgram;
}

/**
 * 包装玩家程序, 捕获其每回合返回的操作 (本地坐标)。
 * @param onOp 每回合每架无人机回调一次
 */
export function wrapProgramForReplay(
  program: PlayerProgram,
  onOp: (droneId: number, op: InternalOperation | null) => void,
): PlayerProgram {
  return {
    async runTurn(
      droneId: number,
      view: Parameters<PlayerProgram['runTurn']>[1],
    ): Promise<PlayerTurnResult> {
      const r = await program.runTurn(droneId, view);
      if (!r.error) {
        const n = normalizeOp(r.operation);
        onOp(droneId, n.ok ? n.op : null);
      }
      return r;
    },
    dispose: () => program.dispose(),
  };
}

/** 录制会话: 按玩家收集操作与日志, 生成回放文件 */
export class ReplayRecorder {
  private readonly rounds: ReplayRound[] = [];
  private readonly pendingByPlayer = new Map<number, ReplayDroneOp[]>();

  /**
   * 包装某位玩家的程序 (每人各包装一次)。
   * @param playerIndex 玩家下标 (默认 0, 单人模式)
   */
  wrap(program: PlayerProgram, playerIndex = 0): PlayerProgram {
    if (!this.pendingByPlayer.has(playerIndex)) this.pendingByPlayer.set(playerIndex, []);
    return wrapProgramForReplay(program, (id, op) => {
      const list = this.pendingByPlayer.get(playerIndex)!;
      list.push({ id, op });
    });
  }

  /** 每回合 step() 完成后调用: 把该回合操作、日志与移动抢先顺序落盘 */
  afterStep(events: GameEvent[], round: number, arbitration: TurnArbitrationEntry[] = []): void {
    const logsByPlayer = new Map<number, string[]>();
    for (const e of events) {
      if (e.type !== 'log') continue;
      const list = logsByPlayer.get(e.player) ?? [];
      list.push(...e.lines);
      logsByPlayer.set(e.player, list);
    }
    const playerSet = new Set<number>([...this.pendingByPlayer.keys(), ...logsByPlayer.keys()]);
    const indices = [...playerSet].sort((a, b) => a - b);
    const players: ReplayPlayerRound[] = indices.map((player) => ({
      player,
      drones: this.pendingByPlayer.get(player) ?? [],
      output: logsByPlayer.get(player) ?? [],
    }));
    this.rounds.push({
      round,
      arbitration: arbitration.map((entry) => ({ ...entry })),
      players,
    });
    for (const player of this.pendingByPlayer.keys()) this.pendingByPlayer.set(player, []);
  }

  /** 生成回放文件 */
  buildFile(meta: {
    mode: GameMode;
    maxTurns: number;
    players: string[];
    result: ReplayFile['result'];
    challengeId?: string;
    seasonId?: string;
    challenge?: LimitedChallengeSnapshot;
  }): ReplayFile {
    return {
      mode: meta.mode,
      maxTurns: meta.maxTurns,
      players: meta.players,
      challengeId: meta.challengeId,
      ...(meta.seasonId ? { seasonId: meta.seasonId } : {}),
      ...(meta.challenge ? { challenge: meta.challenge } : {}),
      version: GAME_VERSION,
      result: meta.result,
      rounds: this.rounds,
    };
  }
}

/** 回放文件的录制版本与当前游戏版本是否不一致 (用于播放时警告) */
export function replayVersionMismatch(file: Pick<ReplayFile, 'version'>): boolean {
  return file.version != null && file.version !== GAME_VERSION;
}

function roundsByNumber(file: ReplayFile): Map<number, ReplayRound> {
  const map = new Map<number, ReplayRound>();
  for (const r of file.rounds) map.set(r.round, r);
  return map;
}

function roundArbitrationOf(
  file: ReplayFile,
  rounds: Map<number, ReplayRound>,
  round: number,
): readonly TurnArbitrationEntry[] | undefined {
  const rec = rounds.get(round) ?? file.rounds[round - 1];
  return rec?.arbitration;
}

function legacyRoundPriorityOf(
  file: ReplayFile,
  rounds: Map<number, ReplayRound>,
  round: number,
  playerIndex: number,
): number | undefined {
  const rec = rounds.get(round) ?? file.rounds[round - 1];
  const p = rec?.priority;
  return p ? (p[playerIndex] ?? 0) : undefined;
}

function scriptedPlayer(rounds: Map<number, ReplayRound>, playerIndex: number): PlayerProgram {
  return {
    async runTurn(droneId: number, view: { turn: number }): Promise<PlayerTurnResult> {
      const rec = rounds.get(view.turn);
      let op: InternalOperation | null;
      let logs: string[];
      if (rec?.players) {
        const pr = rec.players.find((p) => p.player === playerIndex);
        op = pr?.drones.find((d) => d.id === droneId)?.op ?? null;
        logs = pr?.output ?? [];
      } else {
        // 旧格式: 聚合记录无玩家归属, 保持原查找方式尽力回放
        op = rec?.drones?.find((d) => d.id === droneId)?.op ?? null;
        logs = playerIndex === 0 ? (rec?.output ?? []) : [];
      }
      return { operation: op, durationMs: 0, logs };
    },
    dispose: () => undefined,
  };
}

/** 从回放文件重新推演 (脚本化操作, 配合每回合抢先顺序, 确定性), 返回完整事件流 */
export async function replayEvents(file: ReplayFile): Promise<GameEvent[]> {
  const rounds = roundsByNumber(file);
  const players = file.players.map((name, pi) => ({
    name,
    // 竞技模式 P2 为镜像坐标系, 与正式对局一致
    frame: (file.mode === 'combat' && pi === 1 ? 'mirror' : 'normal') as 'normal' | 'mirror',
    program: scriptedPlayer(rounds, pi),
  }));
  const challenge = file.mode === 'single' ? singleChallengeById(file.challengeId) : null;
  const controller = new GameController({
    mode: file.mode,
    players,
    maxTurns: file.maxTurns,
    // 新回放按录制的抢先顺序重演; 旧回放回退到代码字节数优先级或全局 id
    roundArbitration: (round) => roundArbitrationOf(file, rounds, round),
    roundPriority: (round, pi) => legacyRoundPriorityOf(file, rounds, round, pi),
    // 限时挑战优先使用回放内嵌快照; 经典挑战使用内置地图; 竞技模式保持默认地图
    worldFactory:
      file.mode === 'single' && file.challenge
        ? () =>
            createSingleWorldFromMap(file.challenge!.map, file.maxTurns, file.challenge!.weather)
        : challenge
          ? () => {
              const world = challenge.createWorld();
              world.maxTurns = file.maxTurns;
              return world;
            }
          : undefined,
  });
  const all: GameEvent[] = [];
  while (!controller.over) {
    all.push(...(await controller.step()));
  }
  return all;
}

/** 按回放文件每回合返回记录的操作与日志 (playerIndex 指定所属玩家) */
export function makeScriptedPlayer(file: ReplayFile, playerIndex: number): PlayerProgram {
  return scriptedPlayer(roundsByNumber(file), playerIndex);
}
