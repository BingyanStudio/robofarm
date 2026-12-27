import { describe, expect, it } from 'bun:test';
import { stepTurn } from './engine';
import { createSingleWorldFromMap } from './maps';
import { CROPS } from './registry';
import { CropState, CropType, TileType } from './types';

const rows = ['.......', '.......', '.......', '.......', '.......', '.......', '.......'];
const act = (op: unknown) => ({ 0: { op } }) as never;

function grow(w: ReturnType<typeof createSingleWorldFromMap>): void {
  let guard = 0;
  while (w.map[3][3].crop?.state !== CropState.Grown && guard++ < 300) {
    stepTurn(w, act(null));
  }
}

describe('新作物: 咖啡 / 茶树 / 苹果树', () => {
  it('配置: 次数/周期/收益/需水/种植地块', () => {
    const coffee = CROPS[CropType.Coffee];
    expect(coffee.harvestStages()).toHaveLength(4);
    expect(coffee.harvestStages()[0]).toMatchObject({ cycles: 20, value: 60 });
    expect(coffee.harvestStages()[1]).toMatchObject({ cycles: 10, value: 60, growSprite: 3 });
    expect(coffee.canPlantDesc).toBe('土地 / 沙地 / 盐碱地');
    expect(coffee.harvestEnergyGain).toBe(5);

    const tea = CROPS[CropType.Tea];
    expect(tea.repeatHarvest).toBe(false);
    expect(tea.harvestsRemaining(1)).toBe(3);
    expect(tea.plantCost).toBe(120);
    expect(tea.harvestStages()).toHaveLength(4);
    expect(tea.harvestStages()[0]).toMatchObject({ cycles: 40, value: 20 });
    expect(tea.harvestStages()[1]).toMatchObject({ cycles: 15, value: 40, growSprite: 3 });
    expect(tea.canPlantDesc).toBe('盐碱地');
    expect(tea.harvestEnergyGain).toBe(10);

    const apple = CROPS[CropType.Apple];
    expect(apple.harvestStages()).toHaveLength(8);
    expect(apple.harvestStages()[0]).toMatchObject({ cycles: 80, value: 600, thirstCount: 3 });
    expect(apple.harvestStages()[1]).toMatchObject({
      cycles: 20,
      value: 200,
      thirstCount: 1,
      fertilityCost: 1,
      growSprite: 3,
    });
    expect(apple.stageThirstCount(0, { type: TileType.Soil, crop: null }, {} as never)).toBe(3);
    expect(apple.stageThirstCount(1, { type: TileType.Soil, crop: null }, {} as never)).toBe(1);
  });

  it('咖啡: 收获 4 次, 每次 +60 金钱与 +5 能量 (上限 10)', () => {
    const w = createSingleWorldFromMap(rows, 200);
    w.players[0].money = 1000;
    stepTurn(w, act({ type: 'plant', crop: CropType.Coffee }));
    expect(w.players[0].money).toBe(800);
    for (let i = 0; i < 4; i++) {
      grow(w);
      stepTurn(w, act({ type: 'harvest' }));
      expect(w.players[0].money).toBe(800 + (i + 1) * 60);
      expect(w.drones[0].energy).toBe(Math.min(10, (i + 1) * 5));
      if (i < 3) {
        const crop = w.map[3][3].crop!;
        expect(crop.harvestStage).toBe(i + 1);
        expect(crop.state).toBe(CropState.Growing);
      } else {
        expect(w.map[3][3].crop).toBeNull();
      }
    }
  });

  it('茶树: 可收获 4 次, 每次 +10 能量, 仅可种盐碱地', () => {
    const w = createSingleWorldFromMap(rows, 300);
    w.map[3][3] = { type: TileType.Salt, crop: null };
    w.players[0].money = 1000;
    stepTurn(w, act({ type: 'plant', crop: CropType.Tea }));
    expect(w.players[0].money).toBe(880);
    for (let i = 0; i < 4; i++) {
      grow(w);
      stepTurn(w, act({ type: 'harvest' }));
      expect(w.players[0].money).toBe(880 + 20 + i * 40);
      expect(w.drones[0].energy).toBe(10);
      if (i < 3) {
        expect(w.map[3][3].crop?.harvestStage).toBe(i + 1);
        expect(w.map[3][3].crop).not.toBeNull();
      } else {
        expect(w.map[3][3].crop).toBeNull();
      }
    }
    // 不能种在土地
    const soilWorld = createSingleWorldFromMap(rows, 50);
    soilWorld.players[0].money = 1000;
    const bad = stepTurn(soilWorld, act({ type: 'plant', crop: CropType.Tea }));
    expect(bad.some((e) => e.type === 'invalid-op')).toBe(true);
  });

  it('苹果树: 首次 3 次缺水, 后续 1 次缺水; 8 次收获后移除', () => {
    const w = createSingleWorldFromMap(rows, 500);
    w.map[3][3].fertility = 10; // 留足肥力验证完整 8 次收获
    w.players[0].money = 5000;
    stepTurn(w, act({ type: 'plant', crop: CropType.Apple }));
    expect(w.map[3][3].crop!.thirstAt).toHaveLength(3);
    for (let i = 0; i < 8; i++) {
      // 直接置成熟, 避免测试跑满 80+5×20 回合
      w.map[3][3].crop!.state = CropState.Grown;
      stepTurn(w, act({ type: 'harvest' }));
      if (i === 0) {
        const next = w.map[3][3].crop!;
        expect(next.thirstAt).toHaveLength(1);
        expect(next.growthRemaining).toBe(19);
        expect(w.map[3][3].fertility).toBe(10); // 首次收获不耗肥
      }
      if (i === 1) expect(w.map[3][3].fertility).toBe(9); // 后续收获消耗 1 肥力
      if (i < 7) expect(w.map[3][3].crop?.harvestStage).toBe(i + 1);
      else expect(w.map[3][3].crop).toBeNull();
    }
    expect(w.players[0].money).toBe(5000 - 400 + 600 + 7 * 200);
    expect(w.drones[0].energy).toBe(0);
    expect(w.map[3][3].type).toBe(TileType.Soil);
    expect(w.map[3][3].fertility).toBe(3);
  });
});
