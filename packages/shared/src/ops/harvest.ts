// Harvest: 收获当前地块的成熟作物。
// 语义 (收益/偷菜/间作/地块与作物收获回调) 统一实现在 helpers.harvestCropAt。
import { InternalOperation, Position } from '../types';
import { DroneOperation, OpContext, OpResult, TurnSession } from './base';
import { harvestCropAt } from './helpers';

export class Harvest extends DroneOperation {
  readonly type = 'harvest';
  static apply(ctx: OpContext, _op: InternalOperation, _session: TurnSession): OpResult {
    const { world, drone, events } = ctx;
    const pos: Position = [drone.position[0], drone.position[1]];
    if (!harvestCropAt(world, drone, pos, { events })) {
      return { ok: false, message: '作物尚未成熟' };
    }
    return { ok: true };
  }
}
