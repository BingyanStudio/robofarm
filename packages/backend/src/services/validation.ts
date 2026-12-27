// 通用单人挑战验证执行: 编译玩家代码 → 沙箱运行完整对局 → 生成回放。
import {
  compilePlayerCode,
  ReplayFile,
  type LimitedChallengeSnapshot,
  type WorldState,
} from '@robofarm/shared';
import { NodeProgram } from '../runner/node-program';
import { runMatch } from './match-runner';

export interface ValidationTarget {
  challengeId: string;
  seasonId: string;
  maxTurns: number;
  createWorld: () => WorldState;
  /** 限时挑战快照 (写入回放, 便于轮换后重演) */
  challengeSnapshot?: LimitedChallengeSnapshot;
  onProgress?: (ratio: number) => void;
}

export interface ValidationRunResult {
  score: number | null;
  error: string | null;
  replayFile: ReplayFile | null;
}

export async function runCodeOnChallenge(
  code: string,
  target: ValidationTarget,
): Promise<ValidationRunResult> {
  let program: NodeProgram | null = null;
  try {
    const compiled = await compilePlayerCode(code);
    if (!compiled.ok) {
      const first = compiled.errors[0];
      const error = `编译失败${first?.line ? ` (第 ${first.line} 行)` : ''}: ${first?.message ?? '未知错误'}`;
      return { score: null, error, replayFile: null };
    }
    program = new NodeProgram(compiled.js);
    await program.load();
    const { controller, recorder, endResult } = await runMatch({
      mode: 'single',
      players: [{ name: '玩家', frame: 'normal', program }],
      maxTurns: target.maxTurns,
      worldFactory: target.createWorld,
      onStep: (_events, ctrl) => {
        target.onProgress?.(Math.min(1, ctrl.world.turn / Math.max(1, ctrl.world.maxTurns)));
      },
    });
    program.dispose();
    program = null;
    if (endResult?.type === 'error') {
      return { score: null, error: endResult.message ?? '程序执行失败', replayFile: null };
    }
    const score = controller.world.players[0].money;
    let replayFile: ReplayFile | null = null;
    try {
      replayFile = recorder.buildFile({
        mode: 'single',
        maxTurns: target.maxTurns,
        players: ['玩家'],
        challengeId: target.challengeId,
        ...(target.seasonId !== 'all-time' ? { seasonId: target.seasonId } : {}),
        ...(target.challengeSnapshot ? { challenge: target.challengeSnapshot } : {}),
        result: { type: 'finished', money: [score] },
      });
    } catch {
      replayFile = null;
    }
    return { score, error: null, replayFile };
  } catch (err) {
    return {
      score: null,
      error: err instanceof Error ? err.message : String(err),
      replayFile: null,
    };
  } finally {
    program?.dispose();
  }
}
