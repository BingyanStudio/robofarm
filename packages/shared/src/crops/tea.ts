// 茶树: 可无限收获, 每次收获为无人机恢复能量。
import { CropType, Tile, TileType } from '../types';
import type { HarvestStage } from '../registry';
import { BaseCrop } from './base';

export class Tea extends BaseCrop {
  readonly type = CropType.Tea;
  readonly name = '茶树';
  readonly description = '可收获 4 次，每次收获都会为无人机恢复 10 点能量。';
  readonly plantCost = 120;
  readonly value = 20;
  readonly growCyclesBase = 40;
  readonly thirstCountBase = 0;
  readonly color = '#4e8f6d';
  readonly harvestEnergyGain = 10;

  harvestStages(): readonly HarvestStage[] {
    return [
      { cycles: 40, value: 20 },
      { cycles: 15, value: 40, growSprite: 3 },
      { cycles: 15, value: 40, growSprite: 3 },
      { cycles: 15, value: 40, growSprite: 3 },
    ];
  }

  canPlant(tile: Tile): boolean {
    return tile.type === TileType.Salt;
  }
  readonly canPlantDesc = '盐碱地';
}
