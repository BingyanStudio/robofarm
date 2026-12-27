import { describe, expect, it } from 'bun:test';
import { GameController, PlayerProgram, PlayerTurnResult } from './game-controller';
import { PlayerView, Position } from './types';
import { Move } from './player-api';
import { ReplayRecorder, replayEvents, replayVersionMismatch } from './replay';
import { GAME_VERSION } from './version';

/** 简单的脚本化玩家程序, 不依赖平台沙箱 */
class ScriptedProgram implements PlayerProgram {
  constructor(private script: (droneId: number, view: PlayerView, turn: number) => any) {}
  async runTurn(droneId: number, view: PlayerView): Promise<PlayerTurnResult> {
    const op = this.script(droneId, view, view.turn);
    return { operation: op ?? null, durationMs: 10, logs: [] };
  }
  dispose() {}
}

describe('replay: 录制与重放', () => {
  it('录制单人局 → 回放文件 → 重新推演得到相同的最终金钱', async () => {
    const recorder = new ReplayRecorder();
    const controller = new GameController({
      mode: 'single',
      maxTurns: 10,
      players: [
        {
          name: '玩家',
          frame: 'normal',
          program: recorder.wrap(
            new ScriptedProgram((droneId, view) => {
              if (view.turn === 1) return { type: 'plant', crop: 'strawberry' };
              if (view.turn === 6) return { type: 'harvest' };
              return null;
            }),
          ),
        },
      ],
    });
    while (!controller.over) {
      const events = await controller.step();
      recorder.afterStep(events, controller.world.turn);
    }
    const originalMoney = controller.world.players[0].money;
    expect(originalMoney).toBe(25);

    const file = recorder.buildFile({
      mode: 'single',
      maxTurns: 10,
      players: ['玩家'],
      result: { type: 'finished', money: [originalMoney] },
    });
    // 文件结构: 每回合有 round / drones / output; 携带录制时的版本号
    expect(file.rounds.length).toBe(10);
    expect(file.rounds[0].round).toBe(1);
    expect(file.rounds[0].players?.[0].drones[0].op).toEqual({ type: 'plant', crop: 'strawberry' });
    expect(file.rounds[0].priority).toEqual([0]);
    expect(file.version).toBe(GAME_VERSION);
    expect(replayVersionMismatch(file)).toBe(false);
    expect(replayVersionMismatch({ version: '0.9.9' })).toBe(true);
    expect(replayVersionMismatch({})).toBe(false); // 旧文件无版本号 → 不警告

    // 重放: 事件流与原始一致 (最终金钱相同)
    const events = await replayEvents(file);
    const lastSnapshot = events.filter((e) => e.type === 'snapshot').pop();
    expect(lastSnapshot?.type === 'snapshot' && lastSnapshot.state.players[0].money).toBe(
      originalMoney,
    );
    // 有 end 事件
    expect(events.some((e) => e.type === 'end')).toBe(true);
  });

  it('录制竞技局 → 重放双方金钱一致 (镜像坐标)', async () => {
    const recorder = new ReplayRecorder();
    const me = new ScriptedProgram((droneId, view) => {
      if (view.turn === 1) return new Move([3, 3]);
      return null;
    });
    const controller = new GameController({
      mode: 'combat',
      maxTurns: 5,
      players: [
        { name: 'A', frame: 'normal', priority: 100, program: recorder.wrap(me, 0, 100) },
        {
          name: 'B',
          frame: 'mirror',
          priority: 50,
          program: recorder.wrap(new ScriptedProgram(() => null), 1, 50),
        },
      ],
    });
    while (!controller.over) {
      const events = await controller.step();
      recorder.afterStep(events, controller.world.turn);
    }
    const file = recorder.buildFile({
      mode: 'combat',
      maxTurns: 5,
      players: ['A', 'B'],
      result: { type: 'finished', money: [20, 20] },
    });
    const events = await replayEvents(file);
    const last = events.filter((e) => e.type === 'snapshot').pop();
    expect(last?.type === 'snapshot' && last.state.players[0].money).toBe(20);
    expect(last?.type === 'snapshot' && last.state.players[1].money).toBe(20);
  });
  it('竞技回放按玩家归属查找操作: 双方同 droneId 不会串操作', async () => {
    const recorder = new ReplayRecorder();
    const controller = new GameController({
      mode: 'combat',
      maxTurns: 2,
      players: [
        {
          name: 'A',
          frame: 'normal',
          priority: 100,
          program: recorder.wrap(
            new ScriptedProgram((_d, view) => (view.turn === 1 ? new Move([4, 2]) : null)),
            0,
            100,
          ),
        },
        {
          name: 'B',
          frame: 'mirror',
          priority: 90,
          program: recorder.wrap(
            new ScriptedProgram((_d, view) => (view.turn === 1 ? new Move([2, 2]) : null)),
            1,
            90,
          ),
        },
      ],
    });
    while (!controller.over) {
      const events = await controller.step();
      recorder.afterStep(events, controller.world.turn);
    }
    const file = recorder.buildFile({
      mode: 'combat',
      maxTurns: 2,
      players: ['A', 'B'],
      result: { type: 'finished', money: [20, 20] },
    });
    // 新格式包含玩家归属与每回合优先级
    expect(file.rounds[0].players?.map((p) => p.player)).toEqual([0, 1]);
    expect(file.rounds[0].priority).toEqual([100, 90]);

    const events = await replayEvents(file);
    const lastSnap = events.filter((e) => e.type === 'snapshot').pop();
    const drones = lastSnap?.type === 'snapshot' ? lastSnap.state.drones : [];
    expect(drones.find((d) => d.id === 0)?.position).toEqual([4, 2]);
    expect(drones.find((d) => d.id === 2)?.position).toEqual([11, 2]);
  });

  it('回放按录制的每回合优先级裁决移动冲突 (不依赖机器耗时)', async () => {
    function scriptA(view: PlayerView) {
      const route: Record<number, Position> = { 1: [4, 2], 2: [5, 2], 3: [6, 2], 4: [7, 2] };
      const to = route[view.turn];
      return to ? new Move(to) : null;
    }
    function scriptB(view: PlayerView) {
      const route: Record<number, Position> = { 2: [4, 2], 3: [5, 2], 4: [6, 2] };
      const to = route[view.turn];
      return to ? new Move(to) : null;
    }
    async function run(prioA: number, prioB: number) {
      const recorder = new ReplayRecorder();
      const controller = new GameController({
        mode: 'combat',
        maxTurns: 4,
        players: [
          {
            name: 'A',
            frame: 'normal',
            priority: prioA,
            program: recorder.wrap(new ScriptedProgram((_d, view) => scriptA(view)), 0, prioA),
          },
          {
            name: 'B',
            frame: 'mirror',
            priority: prioB,
            program: recorder.wrap(new ScriptedProgram((_d, view) => scriptB(view)), 1, prioB),
          },
        ],
      });
      while (!controller.over) {
        const events = await controller.step();
        recorder.afterStep(events, controller.world.turn);
      }
      const worldPos = controller.world.drones.map(
        (d) => [d.id, [d.position[0], d.position[1]]] as const,
      );
      const file = recorder.buildFile({
        mode: 'combat',
        maxTurns: 4,
        players: ['A', 'B'],
        result: { type: 'finished', money: [20, 20] },
      });
      const replay = await replayEvents(file);
      const lastSnap = replay.filter((e) => e.type === 'snapshot').pop();
      const replayPos =
        lastSnap?.type === 'snapshot'
          ? lastSnap.state.drones.map((d) => [d.id, [d.position[0], d.position[1]]] as const)
          : [];
      return { worldPos, replayPos, file };
    }

    const a = await run(20, 5);
    // 第 4 回合双方争抢 (7,2), B 优先级更高获胜; 回放必须一致
    expect(a.worldPos.find(([id]) => id === 2)?.[1]).toEqual([7, 2]);
    expect(a.worldPos.find(([id]) => id === 0)?.[1]).toEqual([6, 2]);
    expect(a.replayPos).toEqual(a.worldPos);
    expect(a.file.rounds[3].priority).toEqual([20, 5]);

    const b = await run(5, 20);
    expect(b.worldPos.find(([id]) => id === 0)?.[1]).toEqual([7, 2]);
    expect(b.worldPos.find(([id]) => id === 2)?.[1]).toEqual([8, 2]);
    expect(b.replayPos).toEqual(b.worldPos);
  });

  it('回放按玩家归属恢复日志', async () => {
    class LogProgram extends ScriptedProgram {
      override async runTurn(droneId: number, view: PlayerView): Promise<PlayerTurnResult> {
        const r = await super.runTurn(droneId, view);
        return { ...r, logs: [`p${view.mode}-${droneId}-${view.turn}`] };
      }
    }
    const recorder = new ReplayRecorder();
    const controller = new GameController({
      mode: 'combat',
      maxTurns: 2,
      players: [
        {
          name: 'A',
          frame: 'normal',
          priority: 10,
          program: recorder.wrap(new LogProgram(() => null), 0, 10),
        },
        {
          name: 'B',
          frame: 'mirror',
          priority: 10,
          program: recorder.wrap(new LogProgram(() => null), 1, 10),
        },
      ],
    });
    while (!controller.over) {
      const events = await controller.step();
      recorder.afterStep(events, controller.world.turn);
    }
    const file = recorder.buildFile({
      mode: 'combat',
      maxTurns: 2,
      players: ['A', 'B'],
      result: null,
    });
    const events = await replayEvents(file);
    const logs = events.filter((e) => e.type === 'log');
    expect(
      logs.some((e) => e.type === 'log' && e.player === 0 && e.lines[0] === 'pcombat-0-1'),
    ).toBe(true);
    expect(
      logs.some((e) => e.type === 'log' && e.player === 1 && e.lines[0] === 'pcombat-0-1'),
    ).toBe(true);
  });

  it('旧格式回放 (无 players / priority) 尽力播放', async () => {
    const legacy = {
      mode: 'single' as const,
      maxTurns: 2,
      players: ['玩家'],
      result: null,
      rounds: [
        {
          round: 1,
          drones: [{ id: 0, op: { type: 'plant' as const, crop: 'strawberry' as const } }],
          output: ['hello'],
        },
        { round: 2, drones: [{ id: 0, op: null }], output: [] },
      ],
    };
    const events = await replayEvents(legacy);
    expect(events.some((e) => e.type === 'plant')).toBe(true);
    const logs = events.filter((e) => e.type === 'log');
    expect(logs.some((e) => e.type === 'log' && e.player === 0 && e.lines[0] === 'hello')).toBe(
      true,
    );
  });
});
