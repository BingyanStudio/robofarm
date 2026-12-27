// 回合编排器: 负责在每回合为每架无人机构建本地视图、调用玩家程序、
// 汇总操作交给引擎, 并产出完整事件流 (turn / 操作事件 / snapshot / end)。
// 前端本地模式与后端验证/对战模式共用同一个控制器, 保证行为一致。
import { InternalOperation, GameEvent, GameMode, PlayerView, WorldState, Frame } from './types';
import { createCombatWorld, createSingleWorld } from './maps';
import { buildPlayerView, snapshotOf, fromLocal } from './view';
import { stepTurn } from './engine';
import { mapOpPositions, normalizeOp } from './ops';

export interface PlayerTurnResult {
  operation: InternalOperation | null;
  durationMs: number;
  logs: string[];
  error?: string;
}

/**
 * 玩家程序的平台抽象。前端用 Web Worker 实现, 后端用 worker_threads + vm 实现。
 * 两种实现必须遵守相同的协议与超时语义 (见 TIMEOUT_MS)。
 */
export interface PlayerProgram {
  /** 为某架无人机执行一次 run(droneId) */
  runTurn(droneId: number, view: PlayerView): Promise<PlayerTurnResult>;
  /** 释放资源 (终止 worker 等) */
  dispose(): void;
}

export interface GamePlayer {
  name: string;
  /** 该玩家的坐标系: 竞技模式 P1 为 normal, P2 为 mirror */
  frame: 'normal' | 'mirror';
  program: PlayerProgram;
}

/** 某回合参与移动仲裁的无人机及其抢先顺序条目 (数组顺序越靠前越优先) */
export interface TurnArbitrationEntry {
  /** 玩家下标 (0 / 1) */
  player: number;
  /** 该玩家本地无人机编号 (run 的 droneId) */
  droneId: number;
  /** 实时对局实际执行耗时 (仅用于诊断/展示) */
  durationMs?: number;
}

export interface GameControllerOptions {
  mode: GameMode;
  players: GamePlayer[];
  maxTurns: number;
  /** 本局随机种子 (缺省随机取得; 回放时从回放文件传入以保证一致) */
  seed?: number;
  /**
   * 自定义世界工厂 (教程关卡 / 未来轮换地图使用)。
   * 提供时直接使用其返回值, 忽略 mode 对应的默认地图。
   */
  worldFactory?: () => WorldState;
  /**
   * 回放: 按回合提供录制的移动抢先顺序 (数组越靠前越优先)。
   * 提供时覆盖该回合的实时耗时仲裁, 保证回放与原局一致。
   */
  roundArbitration?: (round: number) => readonly TurnArbitrationEntry[] | undefined;
  /**
   * 旧回放兼容: 旧格式按玩家记录代码字节数优先级 (越小越优先)。
   * 仅在没有 roundArbitration 的旧回放中使用。
   */
  roundPriority?: (round: number, playerIndex: number) => number | undefined;
}

/**
 * 玩家在本地坐标系编程 (竞技模式 P2 为 mirror): 所有 kind === 'position'
 * 的操作字段都按操作注册表声明的字段元数据统一映射回绝对坐标。
 */
function toAbsolute(
  op: InternalOperation | null,
  frame: Frame,
  width: number,
): InternalOperation | null {
  if (!op) return op;
  return mapOpPositions(op, (pos) => fromLocal(pos, width, frame));
}

export class GameController {
  readonly world: WorldState;
  readonly mode: GameMode;
  readonly players: GamePlayer[];
  private readonly roundArbitration: GameControllerOptions['roundArbitration'];
  private readonly roundPriority: GameControllerOptions['roundPriority'];
  /** 最近执行回合的移动抢先顺序 (供回放录制) */
  lastArbitration: TurnArbitrationEntry[] = [];
  /** 每个玩家的全局无人机 id 列表 (按世界生成顺序) */
  private readonly droneIdsByPlayer: number[][];

  constructor(opts: GameControllerOptions) {
    this.players = opts.players;
    this.roundArbitration = opts.roundArbitration;
    this.roundPriority = opts.roundPriority;
    this.world = opts.worldFactory
      ? opts.worldFactory()
      : opts.mode === 'single'
        ? createSingleWorld(opts.maxTurns, opts.seed)
        : createCombatWorld(opts.maxTurns, opts.seed);
    this.mode = this.world.mode;
    const byPlayer: number[][] = this.players.map(() => []);
    for (const d of this.world.drones) byPlayer[d.player].push(d.id);
    this.droneIdsByPlayer = byPlayer;
  }

  /** 游戏是否已结束 (回合耗尽或任意玩家程序死亡) */
  get over(): boolean {
    return this.world.turn >= this.world.maxTurns || !this.world.players.some((p) => p.alive);
  }

  /**
   * 执行一个回合, 返回该回合的完整事件流。
   * 若程序报错/超时, 游戏以 error 结果提前结束。
   */
  async step(): Promise<GameEvent[]> {
    const events: GameEvent[] = [{ type: 'turn', turn: this.world.turn + 1 }];
    const round = this.world.turn + 1;
    this.lastArbitration = [];
    const actions: Record<
      number,
      { op: InternalOperation | null; durationMs: number; arbitrationKey?: number }
    > = {};
    const recordedOrder = this.roundArbitration?.(round);
    const recordedRank = new Map<string, number>();
    for (let i = 0; i < (recordedOrder?.length ?? 0); i++) {
      const entry = recordedOrder![i];
      recordedRank.set(`${entry.player}:${entry.droneId}`, i);
    }
    const idSnapshot = this.droneIdsByPlayer.map((ids) => [...ids]);

    for (let pi = 0; pi < this.players.length; pi++) {
      if (!this.world.players[pi].alive) continue;
      const player = this.players[pi];
      const legacyPriority = this.roundPriority?.(round, pi);
      const ids = this.droneIdsByPlayer[pi];
      for (let di = 0; di < ids.length; di++) {
        const view = buildPlayerView(this.world, pi, di, player.frame);
        let result: PlayerTurnResult;
        try {
          result = await player.program.runTurn(di, view);
        } catch (err) {
          result = {
            operation: null,
            durationMs: 0,
            logs: [],
            error: `程序执行失败: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
        if (result.logs && result.logs.length > 0) {
          events.push({ type: 'log', player: pi, lines: result.logs });
        }
        if (result.error) {
          this.world.players[pi].alive = false;
          this.world.turn += 1;
          events.push({ type: 'snapshot', state: snapshotOf(this.world) });
          events.push({
            type: 'end',
            result: { type: 'error', player: pi, message: result.error },
          });
          return events;
        }
        // 统一规范化操作 (玩家 class 实例 → 纯对象), 保证引擎拿到一致结构
        const normalized = normalizeOp(result.operation);
        if (!normalized.ok) {
          this.world.players[pi].alive = false;
          this.world.turn += 1;
          events.push({ type: 'snapshot', state: snapshotOf(this.world) });
          events.push({
            type: 'end',
            result: { type: 'error', player: pi, message: normalized.error },
          });
          return events;
        }
        let arbitrationKey: number | undefined;
        if (recordedOrder) {
          // 回放: 严格按录制的抢先顺序 (缺失条目兜底排到已录制候选之后, 按全局 id)
          arbitrationKey = recordedRank.get(`${pi}:${di}`) ?? 1_000_000 + ids[di];
        } else if (legacyPriority !== undefined) {
          // 旧回放: 玩家级代码字节数优先级
          arbitrationKey = legacyPriority;
        }
        actions[ids[di]] = {
          op: toAbsolute(normalized.op, player.frame, this.world.map[0].length),
          durationMs: result.durationMs,
          ...(arbitrationKey !== undefined ? { arbitrationKey } : {}),
        };
      }
    }

    events.push(
      ...stepTurn(this.world, actions, (orderedGlobalIds) => {
        const entries: TurnArbitrationEntry[] = [];
        for (const globalId of orderedGlobalIds) {
          const player = idSnapshot.findIndex((ids) => ids.includes(globalId));
          if (player < 0) continue;
          entries.push({
            player,
            droneId: idSnapshot[player].indexOf(globalId),
            durationMs: actions[globalId]?.durationMs,
          });
        }
        this.lastArbitration = entries;
      }),
    );
    this.world.turn += 1;
    // 同步无人机列表: NewDrone 可能新增无人机, 下一回合开始执行代码
    for (let pi = 0; pi < this.players.length; pi++) {
      this.droneIdsByPlayer[pi] = this.world.drones.filter((d) => d.player === pi).map((d) => d.id);
    }
    events.push({ type: 'snapshot', state: snapshotOf(this.world) });

    if (this.world.turn >= this.world.maxTurns) {
      events.push({
        type: 'end',
        result: {
          type: 'finished',
          scores: this.world.players.map((p) => ({
            player: p.id,
            name: this.players[p.id].name,
            money: p.money,
          })),
        },
      });
    }
    return events;
  }

  dispose(): void {
    for (const p of this.players) {
      try {
        p.program.dispose();
      } catch {
        // 忽略销毁阶段的错误
      }
    }
  }
}
