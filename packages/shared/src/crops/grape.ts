// 葡萄: 生长周期稍长的中阶作物。
import { CropType, Tile, TileType } from '../types';
import { BaseCrop } from './base';
import type { HarvestStage } from '../registry';

export class Grape extends BaseCrop {
  readonly type = CropType.Grape;
  readonly name = '葡萄';
  readonly description = '种下后可收获两次：第一次 15 回合收益 20，第二次 10 回合收益 40。';
  readonly plantCost = 20;
  readonly value = 20;
  readonly growCyclesBase = 15;
  readonly thirstCountBase = 0; // 无需浇水
  readonly color = '#9b6dd7';

  harvestStages(): readonly HarvestStage[] {
    return [
      { cycles: 15, value: 20 },
      { cycles: 10, value: 40, growSprite: 3 },
    ];
  }

  canPlant(tile: Tile): boolean {
    return tile.type === TileType.Soil || tile.type === TileType.Sand;
  }
  /** 种植条件描述 */
  readonly canPlantDesc = '土地 / 沙地';
}
