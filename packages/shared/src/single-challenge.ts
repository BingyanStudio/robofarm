// 单人种植挑战 (排行榜模式) 的地图抽象。
// 当前只有经典固定地图; 未来轮换地图时新增/替换 challenge, 并同步提升
// 游戏版本 (排行榜按大版本冻结), 回放文件通过 challengeId 选择录制时的地图。
import { DEFAULT_MAX_TURNS } from './config';
import { createSingleWorld } from './maps';
import type { WorldState } from './types';

export interface SingleChallenge {
  id: string;
  name: string;
  description: string;
  maxTurns: number;
  createWorld: (seed?: number) => WorldState;
}

export const CLASSIC_SINGLE_CHALLENGE: SingleChallenge = {
  id: 'classic',
  name: '经典农场',
  description: '固定地图, 在限定回合内赚取最多金钱; 最终得分参与排行榜。',
  maxTurns: DEFAULT_MAX_TURNS,
  createWorld: (seed) => createSingleWorld(DEFAULT_MAX_TURNS, seed),
};

/** 已注册的挑战 (未来新增地图时在此登记) */
export const SINGLE_CHALLENGES: Record<string, SingleChallenge> = {
  [CLASSIC_SINGLE_CHALLENGE.id]: CLASSIC_SINGLE_CHALLENGE,
};

/** 当前生效的挑战 (未来可按时间/版本切换) */
export const SINGLE_CHALLENGE: SingleChallenge = CLASSIC_SINGLE_CHALLENGE;

/** 按回放文件中的 challengeId 取挑战; 未知/缺失时回退到经典地图 */
export function singleChallengeById(id: string | undefined): SingleChallenge {
  return (id && SINGLE_CHALLENGES[id]) || CLASSIC_SINGLE_CHALLENGE;
}
