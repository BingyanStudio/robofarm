// Water: 给当前地块的缺水作物浇水 (恢复生长, 从缺水时剩余进度继续)。
import { CropState, InternalOperation } from '../types';
import { tileAt } from '../maps';
import { DroneOperation, OpContext, OpResult, TurnSession } from './base';
import { waterCropAt } from './helpers';

export class Water extends DroneOperation {
  readonly type = 'water';
  static apply(ctx: OpContext, _op: InternalOperation, _session: TurnSession): OpResult {
    const { world, drone, events } = ctx;
    const tile = tileAt(world, drone.position);
    if (!tile.crop || tile.crop.state !== CropState.Thirsty) {
      return { ok: false, message: '当前地块没有需要浇水的作物' };
    }
    if (drone.water < 1) return { ok: false, message: '没有水了, 请先到池塘取水' };
    waterCropAt(world, drone.position, events, drone.id);
    drone.water -= 1;
    return { ok: true };
  }
}
