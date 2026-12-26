// Fertilize: 给脚下土地施肥 (肥力 +3), 消耗 3 能量; 不是土地则失败且不扣能量。
import { InternalOperation, TileType } from '../types';
import { FERTILIZE_COST, FERTILIZE_GAIN } from '../config';
import { tileAt } from '../maps';
import { DroneOperation, OpContext, OpResult, TurnSession } from './base';
import { fertilizeAt } from './helpers';

export class Fertilize extends DroneOperation {
  readonly type = 'fertilize';
  static apply(ctx: OpContext, _op: InternalOperation, _session: TurnSession): OpResult {
    const { world, drone, events } = ctx;
    if (drone.energy < FERTILIZE_COST) {
      return { ok: false, message: `能量不足: Fertilize 需要 ${FERTILIZE_COST} 点能量` };
    }
    if (tileAt(world, drone.position).type !== TileType.Soil) {
      return { ok: false, message: '只能在土地上施肥' };
    }
    drone.energy -= FERTILIZE_COST;
    fertilizeAt(world, drone.position, events, drone.id, FERTILIZE_GAIN);
    return { ok: true };
  }
}
