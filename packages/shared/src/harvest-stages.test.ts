import { describe, expect, it } from 'bun:test';
import { CROPS, type HarvestStage } from './registry';
import { BaseCrop } from './crops/base';
import { createSingleWorldFromMap } from './maps';
import { CropState, CropType, TileType } from './types';
import type { WeatherType } from './weather';
import { stepTurn } from './engine';

const rows = ['.......', '.......', '.......', '.......', '.......', '.......', '.......'];

class RepeatCrop extends BaseCrop {
  readonly type = CropType.Strawberry;
  readonly name = '测试无限作物';
  readonly description = '';
  readonly plantCost = 0;
  readonly value = 9;
  readonly growCyclesBase = 5;
  readonly thirstCountBase = 1;
  readonly color = '#ffffff';
  readonly repeatHarvest = true;
  canPlant(): boolean {
    return true;
  }
  readonly canPlantDesc = '任意';
  harvestStages(): readonly HarvestStage[] {
    return [
      { cycles: 5, value: 9, thirstCount: 1 },
      { cycles: 3, value: 7, thirstCount: 2, growSprite: 2 },
    ];
  }
}

describe('作物多阶段收获配置', () => {
  it('默认作物为单次收获, 葡萄为两次收获', () => {
    const wheat = CROPS[CropType.Wheat];
    expect(wheat.harvestStages()).toHaveLength(1);
    expect(wheat.nextHarvestStage(0)).toBeNull();
    expect(wheat.harvestsRemaining(0)).toBe(1);
    const grape = CROPS[CropType.Grape];
    expect(grape.harvestStages()).toEqual([
      { cycles: 15, value: 20 },
      { cycles: 10, value: 40, growSprite: 3 },
    ]);
    expect(grape.harvestValue(0)).toBe(20);
    expect(grape.harvestValue(1)).toBe(40);
    expect(grape.nextHarvestStage(0)).toBe(1);
    expect(grape.nextHarvestStage(1)).toBeNull();
  });

  it('无限收获重复最后阶段, 阶段可单独指定周期/需水/贴图', () => {
    const cfg = new RepeatCrop();
    const world = createSingleWorldFromMap(rows, 100);
    const sandTile = { type: TileType.Sand, crop: null };
    const saltTile = { type: TileType.Salt, crop: null };
    expect(cfg.nextHarvestStage(0)).toBe(1);
    expect(cfg.nextHarvestStage(1)).toBe(1);
    expect(cfg.harvestsRemaining(0)).toBeNull();
    expect(cfg.stageCycles(1, sandTile, world)).toBe(9); // 3 × 沙地 3
    expect(cfg.stageThirstCount(0, saltTile, world)).toBe(2); // 1 × 盐碱地 2
    expect(cfg.stageThirstCount(1, saltTile, world)).toBe(4); // 2 × 盐碱地 2
    expect(cfg.harvestValue(0)).toBe(9);
    expect(cfg.harvestValue(1)).toBe(7);
    expect(cfg.harvestStages()[1].growSprite).toBe(2);
  });

  it('葡萄在沙地: 地块倍率作用于第二轮, 种植时下雨仅作用于首轮', () => {
    const w = createSingleWorldFromMap(rows, 100, Array<WeatherType>(100).fill('rain'));
    w.map[3][3] = { type: TileType.Sand, crop: null };
    w.players[0].money = 100;
    stepTurn(w, { 0: { op: { type: 'plant', crop: CropType.Grape } } });
    // 首轮 15×3=45, 下雨 -> ceil(45×0.75)=34, 种植回合推进 1
    expect(w.map[3][3].crop?.growthRemaining).toBe(33);
    let guard = 0;
    while (w.map[3][3].crop?.state !== CropState.Grown && guard++ < 100) {
      stepTurn(w, { 0: { op: null } });
    }
    stepTurn(w, { 0: { op: { type: 'harvest' } } });
    expect(w.players[0].money).toBe(100); // 100 - 20 + 20
    const crop = w.map[3][3].crop!;
    expect(crop.harvestStage).toBe(1);
    // 第二轮 10×3=30, 不重复套用下雨折扣, 收获当回合推进 1
    expect(crop.growthRemaining).toBe(29);
  });

  it('葡萄在烈日种植: 缺水煎成保留到后续阶段', () => {
    const w = createSingleWorldFromMap(rows, 100, Array<WeatherType>(100).fill('heat'));
    w.players[0].money = 100;
    stepTurn(w, { 0: { op: { type: 'plant', crop: CropType.Grape } } });
    expect(w.map[3][3].crop?.thirstAt).toHaveLength(1); // 0 + 烈日 1
    let guard = 0;
    while (w.map[3][3].crop?.state !== CropState.Grown && guard++ < 100) {
      stepTurn(w, { 0: { op: null } });
    }
    stepTurn(w, { 0: { op: { type: 'harvest' } } });
    expect(w.map[3][3].crop?.thirstAt).toHaveLength(1);
  });

  it('长效作物收获导致地块改变时, 本次收获后作物消失', () => {
    const w = createSingleWorldFromMap(rows, 100, Array<WeatherType>(100).fill('dust'));
    w.players[0].money = 100;
    stepTurn(w, { 0: { op: { type: 'plant', crop: CropType.Grape } } });
    w.map[3][3].crop!.state = CropState.Grown;
    stepTurn(w, { 0: { op: { type: 'harvest' } } });
    expect(w.map[3][3].type).toBe(TileType.Sand);
    expect(w.map[3][3].crop).toBeNull();
  });
});
