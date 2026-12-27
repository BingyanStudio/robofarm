// 水仙: 功能性作物, 为周围的作物提供缓慢的浇水支持。
// 特殊效果 (growUpdate) 直接定义在本文件, 引擎直接调用。
import { CropState, CropType, Tile, TileType } from '../types';
import type { GrowthEffectContext } from '../types';
import { BaseCrop } from './base';
import { waterCropAt } from '../ops/helpers';

export class Daffodil extends BaseCrop {
  readonly type = CropType.Daffodil;
  readonly name = '水仙';
  readonly description = '功能性作物, 生长时为 [上下左右] 的作物浇水, 成熟后无此效果。';
  readonly plantCost = 150;
  readonly value = 100;
  readonly growCyclesBase = 80;
  readonly thirstCountBase = 0; // 无需浇水
  readonly color = '#f2d24b';

  canPlant(tile: Tile): boolean {
    return tile.type === TileType.Water;
  }
  /** 种植条件描述 */
  readonly canPlantDesc = '水池';

  /**
   * 生长中每回合按 上→右→下→左 顺序检查周围 Tile,
   * 若存在缺水作物则自动浇水 (每回合仅浇水一次), 成熟后无此效果。
   * 浇水效果与普通 Water 一致 (前端渲染淡蓝色特效)。
   */
  growUpdate({ world, pos, events }: GrowthEffectContext): void {
    for (const [dx, dy] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const) {
      const nx = pos[0] + dx;
      const ny = pos[1] + dy;
      if (nx < 0 || nx >= world.map[0].length || ny < 0 || ny >= world.map.length) continue;
      const tile = world.map[ny][nx];
      if (tile.crop?.state !== CropState.Thirsty) continue;
      // 自动浇水与普通 Water 共用结算 (状态/地块回调/事件)
      waterCropAt(world, [nx, ny], events, -1);
      return; // 每回合仅浇水一次
    }
  }
}
