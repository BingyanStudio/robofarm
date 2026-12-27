import { describe, expect, it } from 'bun:test';
import { GameController, PlayerProgram, PlayerTurnResult } from './game-controller';
import { PlayerView, Position } from './types';
import { Move } from './player-api';
import { ReplayRecorder, replayEvents, replayVersionMismatch } from './replay';
import { GAME_VERSION } from './version';

/** 简单的脚本化玩家程序, 不依赖平台沙箱 */
class ScriptedProgram implements PlayerProgram {
  constructor(
    private script: (droneId: number, view: PlayerView, turn: number) => any,
    private duration: (droneId: number, view: PlayerView) => number = () => 10,
  ) {}
  async runTurn(droneId: number, view: PlayerView): Promise<PlayerTurnResult> {
    const op = this.script(droneId, view, view.turn);
    return { operation: op ?? null, durationMs: this.duration(droneId, view), logs: [] };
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
      recorder.afterStep(events, controller.world.turn, controller.lastArbitration);
    }
    const originalMoney = controller.world.players[0].money;
    expect(originalMoney).toBe(25);

    const file = recorder.buildFile({
      mode: 'single',
      maxTurns: 10,
      players: ['玩家'],
      result: { type: 'finished', money: [originalMoney] },
    });
    // 文件结构: 每回合有 round / players / arbitration; 携带录制时的版本号
    expect(file.rounds.length).toBe(10);
    expect(file.rounds[0].round).toBe(1);
    expect(file.rounds[0].players?.[0].drones[0].op).toEqual({ type: 'plant', crop: 'strawberry' });
    expect(file.rounds[0].arbitration).toEqual([]);
    expect(file.rounds[0].priority).toBeUndefined();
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
        { name: 'A', frame: 'normal', program: recorder.wrap(me, 0) },
        {
          name: 'B',
          frame: 'mirror',
          program: recorder.wrap(new ScriptedProgram(() => null), 1),
        },
      ],
    });
    while (!controller.over) {
      const events = await controller.step();
      recorder.afterStep(events, controller.world.turn, controller.lastArbitration);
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
          program: recorder.wrap(
            new ScriptedProgram((_d, view) => (view.turn === 1 ? new Move([4, 2]) : null)),
            0,
          ),
        },
        {
          name: 'B',
          frame: 'mirror',
          program: recorder.wrap(
            new ScriptedProgram((_d, view) => (view.turn === 1 ? new Move([2, 2]) : null)),
            1,
          ),
        },
      ],
    });
    while (!controller.over) {
      const events = await controller.step();
      recorder.afterStep(events, controller.world.turn, controller.lastArbitration);
    }
    const file = recorder.buildFile({
      mode: 'combat',
      maxTurns: 2,
      players: ['A', 'B'],
      result: { type: 'finished', money: [20, 20] },
    });
    // 新格式包含玩家归属与本回合移动抢先顺序
    expect(file.rounds[0].players?.map((p) => p.player)).toEqual([0, 1]);
    expect(file.rounds[0].arbitration?.map((e) => [e.player, e.droneId])).toEqual([
      [0, 0],
      [1, 0],
    ]);

    const events = await replayEvents(file);
    const lastSnap = events.filter((e) => e.type === 'snapshot').pop();
    const drones = lastSnap?.type === 'snapshot' ? lastSnap.state.drones : [];
    expect(drones.find((d) => d.id === 0)?.position).toEqual([4, 2]);
    expect(drones.find((d) => d.id === 2)?.position).toEqual([11, 2]);
  });

  it('实时对局按执行耗时记录抢先顺序, 回放按该顺序裁决冲突', async () => {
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
    async function run(durA: number, durB: number) {
      const recorder = new ReplayRecorder();
      const controller = new GameController({
        mode: 'combat',
        maxTurns: 4,
        players: [
          {
            name: 'A',
            frame: 'normal',
            program: recorder.wrap(
              new ScriptedProgram(
                (_d, view) => scriptA(view),
                (_d, view) => (view.turn === 4 ? durA : 10),
              ),
              0,
            ),
          },
          {
            name: 'B',
            frame: 'mirror',
            program: recorder.wrap(
              new ScriptedProgram(
                (_d, view) => scriptB(view),
                (_d, view) => (view.turn === 4 ? durB : 10),
              ),
              1,
            ),
          },
        ],
      });
      while (!controller.over) {
        const events = await controller.step();
        recorder.afterStep(events, controller.world.turn, controller.lastArbitration);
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
    // 第 4 回合双方争抢 (7,2), B 耗时更短获胜; 回放脚本耗时固定 0 仍按录制顺序一致
    expect(a.worldPos.find(([id]) => id === 2)?.[1]).toEqual([7, 2]);
    expect(a.worldPos.find(([id]) => id === 0)?.[1]).toEqual([6, 2]);
    expect(a.replayPos).toEqual(a.worldPos);
    expect(a.file.rounds[3].arbitration?.map((e) => [e.player, e.droneId])).toEqual([
      [1, 0],
      [0, 0],
    ]);

    const b = await run(5, 20);
    expect(b.worldPos.find(([id]) => id === 0)?.[1]).toEqual([7, 2]);
    expect(b.worldPos.find(([id]) => id === 2)?.[1]).toEqual([8, 2]);
    expect(b.replayPos).toEqual(b.worldPos);
    expect(b.file.rounds[3].arbitration?.map((e) => [e.player, e.droneId])).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });

  it('旧版 priority (代码字节数) 回放仍按旧规则重演', async () => {
    const move = (to: Position) => ({ type: 'move' as const, to });
    const round = (n: number, aOp: any, bOp: any) => ({
      round: n,
      priority: [100, 5], // 旧规则: 代码字节数更少者 (P2) 优先
      players: [
        { player: 0, drones: [{ id: 0, op: aOp }], output: [] },
        { player: 1, drones: [{ id: 0, op: bOp }], output: [] },
      ],
    });
    const file = {
      mode: 'combat' as const,
      maxTurns: 4,
      players: ['A', 'B'],
      result: null,
      rounds: [
        round(1, move([4, 2]), null),
        round(2, move([5, 2]), move([4, 2])),
        round(3, move([6, 2]), move([5, 2])),
        round(4, move([7, 2]), move([6, 2])),
      ],
    };
    const events = await replayEvents(file);
    const last = events.filter((e) => e.type === 'snapshot').pop();
    const drones = last?.type === 'snapshot' ? last.state.drones : [];
    // P2 按旧 priority 抢到 (7,2), P1 留在 (6,2)
    expect(drones.find((d) => d.id === 2)?.position).toEqual([7, 2]);
    expect(drones.find((d) => d.id === 0)?.position).toEqual([6, 2]);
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
          program: recorder.wrap(new LogProgram(() => null), 0),
        },
        {
          name: 'B',
          frame: 'mirror',
          program: recorder.wrap(new LogProgram(() => null), 1),
        },
      ],
    });
    while (!controller.over) {
      const events = await controller.step();
      recorder.afterStep(events, controller.world.turn, controller.lastArbitration);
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

  it('旧格式回放 (无 players / arbitration) 尽力播放', async () => {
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

  it('限时挑战回放按内嵌地图/天气快照重演', async () => {
    const file = {
      mode: 'single' as const,
      maxTurns: 2,
      players: ['A'],
      challengeId: 'limited',
      seasonId: 'special-test',
      challenge: {
        id: 'special-test',
        kind: 'special' as const,
        title: '测试活动',
        startAt: 0,
        endAt: 1,
        maxTurns: 2,
        map: ['.......', '.......', '.......', '...s...', '.......', '.......', '.......'],
        weather: ['rain', 'rain'] as const,
        source: 'imported' as const,
      },
      result: null,
      rounds: [],
    };
    const events = await replayEvents(file as never);
    const snaps = events.filter((e) => e.type === 'snapshot');
    expect(snaps.length).toBeGreaterThan(0);
    const last = snaps[snaps.length - 1];
    expect(last.type === 'snapshot' && last.state.currentWeather).toBe('rain');
    expect(last.type === 'snapshot' && last.state.map[3][3].type).toBe('sand');
  });
});
