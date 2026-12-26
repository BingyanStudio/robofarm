// 后端通用的对局推演器: 单人与竞技共用同一套 "建控制器 → 包装回放录制 →
// 逐回合 step → 收集事件/结果" 流程, 仅通过回调注入进度/直播等差异。
import {
  GameController,
  GameEvent,
  GameMode,
  GameResult,
  PlayerProgram,
  ReplayRecorder,
  WorldState,
} from '@robofarm/shared';

export interface MatchPlayer {
  name: string;
  frame: 'normal' | 'mirror';
  /** 冲突仲裁优先级 (代码字节数, 越小越优先) */
  priority: number;
  program: PlayerProgram;
}

export interface RunMatchOptions {
  mode: GameMode;
  maxTurns: number;
  players: MatchPlayer[];
  seed?: number;
  worldFactory?: () => WorldState;
  /** 每个回合 step 完成后调用 (广播 / 进度更新 / 休眠等) */
  onStep?: (events: GameEvent[], controller: GameController) => void | Promise<void>;
}

export interface RunMatchResult {
  controller: GameController;
  recorder: ReplayRecorder;
  events: GameEvent[];
  endResult: GameResult | null;
}

export async function runMatch(opts: RunMatchOptions): Promise<RunMatchResult> {
  const recorder = new ReplayRecorder();
  const controller = new GameController({
    mode: opts.mode,
    players: opts.players.map((p, i) => ({
      name: p.name,
      frame: p.frame,
      priority: p.priority,
      program: recorder.wrap(p.program, i, p.priority),
    })),
    maxTurns: opts.maxTurns,
    seed: opts.seed,
    worldFactory: opts.worldFactory,
  });
  recorder.seed = controller.world.rngSeed;

  const all: GameEvent[] = [];
  let endResult: GameResult | null = null;
  while (!controller.over) {
    const events = await controller.step();
    recorder.afterStep(events, controller.world.turn);
    for (const e of events) {
      if (e.type === 'end') endResult = e.result;
    }
    all.push(...events);
    await opts.onStep?.(events, controller);
  }
  return { controller, recorder, events: all, endResult };
}
