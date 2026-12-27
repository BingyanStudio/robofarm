// 咖啡: 可收获 4 次, 每次收获为无人机恢复能量。
import { CropType, Tile, TileType } from '../types';
import type { HarvestStage } from '../registry';
import { BaseCrop } from './base';

export class Coffee extends BaseCrop {
  readonly type = CropType.Coffee;
  readonly name = '咖啡';
  readonly description = '可收获 4 次，每次收获都会为无人机恢复 5 点能量。';
  readonly plantCost = 200;
  readonly value = 60;
  readonly growCyclesBase = 20;
  readonly thirstCountBase = 0;
  readonly color = '#a67c52';
  readonly harvestEnergyGain = 5;

  harvestStages(): readonly HarvestStage[] {
    return [
      { cycles: 20, value: 60 },
      { cycles: 10, value: 60, growSprite: 3 },
      { cycles: 10, value: 60, growSprite: 3 },
      { cycles: 10, value: 60, growSprite: 3 },
    ];
  }

  canPlant(tile: Tile): boolean {
    return (
      tile.type === TileType.Soil || tile.type === TileType.Sand || tile.type === TileType.Salt
    );
  }
  readonly canPlantDesc = '土地 / 沙地 / 盐碱地';
}
