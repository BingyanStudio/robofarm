// 苹果树: 可收获 6 次, 首茬需要较多浇水, 后续轮次大幅减少。
import { CropType, Tile, TileType } from '../types';
import type { HarvestStage } from '../registry';
import { BaseCrop } from './base';

export class Apple extends BaseCrop {
  readonly type = CropType.Apple;
  readonly name = '苹果树';
  readonly description =
    '可收获 8 次；第一次收获需要 3 次浇水，后续每次收获只需 1 次浇水并消耗 1 点肥力。';
  readonly plantCost = 400;
  readonly value = 600;
  readonly growCyclesBase = 80;
  readonly thirstCountBase = 3;
  readonly color = '#d9534f';

  harvestStages(): readonly HarvestStage[] {
    const subsequent: HarvestStage = {
      cycles: 20,
      value: 200,
      thirstCount: 1,
      fertilityCost: 1,
      growSprite: 3,
    };
    return [
      { cycles: 80, value: 600, thirstCount: 3 },
      { ...subsequent },
      { ...subsequent },
      { ...subsequent },
      { ...subsequent },
      { ...subsequent },
      { ...subsequent },
      { ...subsequent },
    ];
  }

  canPlant(tile: Tile): boolean {
    return tile.type === TileType.Soil;
  }
  readonly canPlantDesc = '土地';
}
