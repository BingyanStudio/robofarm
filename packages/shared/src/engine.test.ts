import { describe, expect, it } from 'bun:test';
import { stepTurn } from './engine';
import { createCombatWorld, createSingleWorld, placeCrop } from './maps';
import { CropState, CropType, GameEvent, TileType } from './types';

const single = () => createSingleWorld(300);
const combat = () => createCombatWorld(300);

function actions(...items: [number, any][]): Record<number, { op: any; durationMs: number }> {
  const out: Record<number, { op: any; durationMs: number }> = {};
  for (const [id, op] of items) out[id] = { op, durationMs: 0 };
  return out;
}

function eventsOfType(events: GameEvent[], type: string): GameEvent[] {
  return events.filter((e) => e.type === type);
}

describe('engine: 种植与收获周期', () => {
  it('种植草莓: 0 成本, 5 回合成熟, 收获得 5 金钱', () => {
    const world = single();
    // 回合 1: 种植
    let events = stepTurn(world, actions([0, { type: 'plant', crop: CropType.Strawberry }]));
    expect(eventsOfType(events, 'plant')).toHaveLength(1);
    expect(world.map[3][3].crop?.state).toBe(CropState.Growing);
    expect(world.players[0].money).toBe(20); // 种植成本 0

    // 种植回合即算第 1 个生长周期: 之后 3 个空回合仍是 Growing (剩 1 周期)
    for (let i = 0; i < 3; i++) stepTurn(world, actions([0, null]));
    expect(world.map[3][3].crop?.state).toBe(CropState.Growing);
    expect(world.map[3][3].crop?.growthRemaining).toBe(1);
    // 第 5 个生长周期结束即成熟
    stepTurn(world, actions([0, null]));
    expect(world.map[3][3].crop?.state).toBe(CropState.Grown);

    // 收获
    events = stepTurn(world, actions([0, { type: 'harvest' }]));
    expect(eventsOfType(events, 'harvest')).toHaveLength(1);
    expect(world.map[3][3].crop).toBeNull();
    expect(world.players[0].money).toBe(25); // 20 + 5
  });

  it('未成熟时收获无效', () => {
    const world = single();
    stepTurn(world, actions([0, { type: 'plant', crop: CropType.Strawberry }]));
    const events = stepTurn(world, actions([0, { type: 'harvest' }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(world.map[3][3].crop).not.toBeNull();
  });

  it('草莓无需浇水, 从不进入缺水状态并正常成熟', () => {
    const world = single();
    stepTurn(world, actions([0, { type: 'plant', crop: CropType.Strawberry }]));
    let thirsty = false;
    for (let i = 0; i < 30; i++) {
      const events = stepTurn(world, actions([0, null]));
      const grow = eventsOfType(events, 'crop-grow')[0] as any;
      if (grow && grow.state === CropState.Thirsty) thirsty = true;
    }
    expect(thirsty).toBe(false);
    expect(world.map[3][3].crop?.state).toBe(CropState.Grown);
  });

  it('地块已被占用时不能重复种植', () => {
    const world = single();
    stepTurn(world, actions([0, { type: 'plant', crop: CropType.Strawberry }]));
    const events = stepTurn(world, actions([0, { type: 'plant', crop: CropType.Strawberry }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
  });

  it('水池上不能种植 (草莓为陆生)', () => {
    const world = single();
    // 把无人机直接放到 (1,1) 水池
    world.drones[0].position = [1, 1];
    const events = stepTurn(world, actions([0, { type: 'plant', crop: CropType.Strawberry }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(world.players[0].money).toBe(20);
  });
});

describe('engine: 各类作物 (注册表驱动)', () => {
  it('葡萄: 20 成本, 15 回合成熟, 无需浇水, 收获 +40', () => {
    const world = single();
    stepTurn(world, actions([0, { type: 'plant', crop: CropType.Grape }]));
    expect(world.players[0].money).toBe(0); // 20 - 20
    for (let i = 0; i < 13; i++) stepTurn(world, actions([0, null]));
    expect(world.map[3][3].crop?.state).toBe(CropState.Growing); // 还差 1 周期
    stepTurn(world, actions([0, null]));
    expect(world.map[3][3].crop?.state).toBe(CropState.Grown);
    stepTurn(world, actions([0, { type: 'harvest' }]));
    expect(world.players[0].money).toBe(40); // 0 + 40
  });

  it('小麦: 30 成本, 30 回合生长, 缺水 2 次, 收获 +180', () => {
    const world = single();
    world.players[0].money = 100; // 初始资金不够, 直接补给
    stepTurn(world, actions([0, { type: 'plant', crop: CropType.Wheat }]));
    expect(world.players[0].money).toBe(70);
    let thirstyCount = 0;
    for (let i = 0; i < 60; i++) {
      if (world.map[3][3].crop?.state === CropState.Thirsty) {
        thirstyCount++;
        world.drones[0].water = 1;
        stepTurn(world, actions([0, { type: 'water' }]));
      } else {
        stepTurn(world, actions([0, null]));
      }
      if (world.map[3][3].crop?.state === CropState.Grown) break;
    }
    expect(thirstyCount).toBe(2);
    expect(world.map[3][3].crop?.state).toBe(CropState.Grown);
    stepTurn(world, actions([0, { type: 'harvest' }]));
    expect(world.players[0].money).toBe(250); // 70 + 180
  });

  it('荷花: 水生, 只能种在水池, 40 回合成熟, 收获 +90', () => {
    const world = single();
    world.players[0].money = 100; // 初始资金不够, 直接补给
    // 陆地上不能种荷花
    const bad = stepTurn(world, actions([0, { type: 'plant', crop: CropType.Lotus }]));
    expect(eventsOfType(bad, 'invalid-op')).toHaveLength(1);
    // 水池上可以
    world.drones[0].position = [1, 1];
    stepTurn(world, actions([0, { type: 'plant', crop: CropType.Lotus }]));
    expect(world.players[0].money).toBe(70); // 100 - 30 (已补给)
    for (let i = 0; i < 38; i++) stepTurn(world, actions([0, null]));
    expect(world.map[1][1].crop?.state).toBe(CropState.Growing);
    stepTurn(world, actions([0, null]));
    expect(world.map[1][1].crop?.state).toBe(CropState.Grown);
    stepTurn(world, actions([0, { type: 'harvest' }]));
    expect(world.players[0].money).toBe(160); // 70 + 90
  });

  it('南瓜: 300 成本, 50 回合生长, 缺水 5 次, 收获 +700', () => {
    const world = single();
    world.players[0].money = 400; // 初始资金不够, 直接补给
    stepTurn(world, actions([0, { type: 'plant', crop: CropType.Pumpkin }]));
    expect(world.players[0].money).toBe(100); // 400 - 300
    let thirstyCount = 0;
    for (let i = 0; i < 200; i++) {
      if (world.map[3][3].crop?.state === CropState.Thirsty) {
        thirstyCount++;
        world.drones[0].water = 1;
        stepTurn(world, actions([0, { type: 'water' }]));
      } else {
        stepTurn(world, actions([0, null]));
      }
      if (world.map[3][3].crop?.state === CropState.Grown) break;
    }
    expect(thirstyCount).toBe(5);
    expect(world.map[3][3].crop?.state).toBe(CropState.Grown);
    stepTurn(world, actions([0, { type: 'harvest' }]));
    expect(world.players[0].money).toBe(800); // 100 + 700
  });
});

describe('engine: 移动与仲裁', () => {
  it('目标格被静止无人机占据时无法移动', () => {
    const w = combat();
    // drone2 (P2) 静止在 (4,2), drone0 (P1) 尝试移入
    w.drones[2].position = [4, 2];
    const events = stepTurn(w, actions([0, { type: 'move', to: [4, 2] }]));
    expect(eventsOfType(events, 'move-blocked')).toHaveLength(1);
    expect(w.drones[0].position).toEqual([3, 2]);
  });

  it('两架无人机争抢同一格: 执行耗时更短者获胜', () => {
    const w = combat();
    // drone0 (3,2) 与 drone2 (5,2) 同时争抢 (4,2)
    w.drones[2].position = [5, 2];
    const events = stepTurn(w, {
      0: { op: { type: 'move', to: [4, 2] }, durationMs: 20 },
      2: { op: { type: 'move', to: [4, 2] }, durationMs: 5 },
    } as any);
    expect(eventsOfType(events, 'move')).toHaveLength(1);
    expect(w.drones[2].position).toEqual([4, 2]); // 耗时更短者成功
    expect(w.drones[0].position).toEqual([3, 2]); // 失败者原地不动
  });

  it('耗时相同时按全局无人机 id 升序仲裁', () => {
    const w = combat();
    w.drones[2].position = [5, 2];
    const seen: number[][] = [];
    const events = stepTurn(
      w,
      {
        0: { op: { type: 'move', to: [4, 2] }, durationMs: 10 },
        2: { op: { type: 'move', to: [4, 2] }, durationMs: 10 },
      },
      (ordered) => seen.push(ordered),
    );
    expect(eventsOfType(events, 'move')).toHaveLength(1);
    expect(w.drones[0].position).toEqual([4, 2]);
    expect(seen).toEqual([[0, 2]]);
  });

  it('显式 arbitrationKey 可覆盖实时耗时 (回放录制顺序)', () => {
    const w = combat();
    w.drones[2].position = [5, 2];
    const seen: number[][] = [];
    stepTurn(
      w,
      {
        0: { op: { type: 'move', to: [4, 2] }, durationMs: 1, arbitrationKey: 1 },
        2: { op: { type: 'move', to: [4, 2] }, durationMs: 99, arbitrationKey: 0 },
      },
      (ordered) => seen.push(ordered),
    );
    expect(w.drones[2].position).toEqual([4, 2]);
    expect(seen).toEqual([[2, 0]]);
  });
  it('两架无人机同时向不同方向移动互不影响', () => {
    const w = combat();
    // drone0 (3,2) -> (4,2), drone2 (10,2) -> (9,2)
    const events = stepTurn(w, {
      0: { op: { type: 'move', to: [4, 2] }, durationMs: 10 },
      2: { op: { type: 'move', to: [9, 2] }, durationMs: 10 },
    } as any);
    expect(eventsOfType(events, 'move')).toHaveLength(2);
    expect(w.drones[0].position).toEqual([4, 2]);
    expect(w.drones[2].position).toEqual([9, 2]);
  });

  it('相邻互换被仲裁阻止 (目标格回合开始时仍被占据)', () => {
    const w = combat();
    // drone0 (3,2) <-> drone2 (4,2): 双方目标都被对方占据, 均不移动
    w.drones[2].position = [4, 2];
    const events = stepTurn(w, {
      0: { op: { type: 'move', to: [4, 2] }, durationMs: 10 },
      2: { op: { type: 'move', to: [3, 2] }, durationMs: 10 },
    } as any);
    expect(eventsOfType(events, 'move')).toHaveLength(0);
    expect(w.drones[0].position).toEqual([3, 2]);
    expect(w.drones[2].position).toEqual([4, 2]);
  });

  it('移动范围限制: 超出周围 8 格不移动并报错', () => {
    const world = single();
    // (3,3) -> (1,1) 距离 2 格, 超出范围
    let events = stepTurn(world, actions([0, { type: 'move', to: [1, 1] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(world.drones[0].position).toEqual([3, 3]); // 不移动
    // 原地不动也是无效移动
    events = stepTurn(world, actions([0, { type: 'move', to: [3, 3] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    // 相邻格 (含斜角) 合法
    for (const to of [
      [2, 3],
      [4, 3],
      [2, 2],
      [4, 2],
    ]) {
      world.drones[0].position = [3, 3];
      events = stepTurn(world, actions([0, { type: 'move', to }]));
      expect(eventsOfType(events, 'invalid-op')).toHaveLength(0);
      expect(eventsOfType(events, 'move')).toHaveLength(1);
    }
  });

  it('移动越界无效 (相邻格但在地图外)', () => {
    const world = single();
    world.drones[0].position = [0, 0];
    const events = stepTurn(world, actions([0, { type: 'move', to: [-1, 0] }]));
    expect(eventsOfType(events, 'move-blocked')).toHaveLength(1);
  });
});

describe('engine: 缺水机制 (无枯萎, 长期 Thirsty)', () => {
  it('缺水作物长期保持 Thirsty, 生长不推进; 浇水后从剩余进度继续生长', () => {
    const world = single();
    // 手动放一颗缺水作物: 还剩 2 周期成熟
    placeCrop(world, [3, 3], {
      type: CropType.Strawberry,
      state: CropState.Thirsty,
      growthRemaining: 2,
    });
    // 长期不浇水: 保持 Thirsty, 不枯萎, 生长不推进
    for (let i = 0; i < 10; i++) {
      const events = stepTurn(world, actions([0, null]));
      const grow = eventsOfType(events, 'crop-grow')[0] as any;
      expect(grow.state).toBe(CropState.Thirsty);
    }
    expect(world.map[3][3].crop?.state).toBe(CropState.Thirsty);
    expect(world.map[3][3].crop?.growthRemaining).toBe(2); // 生长未推进

    // 浇水后恢复生长; 浇水的当回合结束即完成一次生长 (2 -> 1)
    world.drones[0].water = 1;
    const events = stepTurn(world, actions([0, { type: 'water' }]));
    expect(eventsOfType(events, 'water')).toHaveLength(1);
    expect(world.map[3][3].crop?.state).toBe(CropState.Growing);
    expect(world.map[3][3].crop?.growthRemaining).toBe(1);
    stepTurn(world, actions([0, null]));
    expect(world.map[3][3].crop?.state).toBe(CropState.Grown);
    expect(world.drones[0].water).toBe(0); // 消耗 1 格水
  });

  it('对非缺水作物浇水无效', () => {
    const world = single();
    placeCrop(world, [3, 3], {
      type: CropType.Strawberry,
      state: CropState.Growing,
      growthRemaining: 5,
    });
    world.drones[0].water = 1;
    const events = stepTurn(world, actions([0, { type: 'water' }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(world.drones[0].water).toBe(1);
  });
});

describe('engine: 取水', () => {
  it('在池塘取水, 一次取满 5 格, 已满时无效', () => {
    const world = single();
    world.drones[0].position = [1, 1];
    // 一次取满
    let events = stepTurn(world, actions([0, { type: 'collectWater' }]));
    expect(eventsOfType(events, 'collect-water')).toHaveLength(1);
    expect(world.drones[0].water).toBe(5);
    // 已满再取无效
    events = stepTurn(world, actions([0, { type: 'collectWater' }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(world.drones[0].water).toBe(5);
  });

  it('不在池塘上无法取水', () => {
    const world = single();
    const events = stepTurn(world, actions([0, { type: 'collectWater' }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
  });
});

describe('engine: 偷菜与拦截', () => {
  it('在对方半场收获进入临时资金池, 返回己方半场后入账', () => {
    const w = combat();
    // 在对方半场 (8,3) 放一颗成熟草莓, drone0 直接站在上面
    placeCrop(w, [8, 3], { type: CropType.Strawberry, state: CropState.Grown, growthRemaining: 0 });
    w.drones[0].position = [8, 3];
    let events = stepTurn(w, actions([0, { type: 'harvest' }]));
    const harvest = eventsOfType(events, 'harvest')[0] as any;
    expect(harvest.stole).toBe(true);
    expect(w.drones[0].bounty).toBe(5); // 进入临时资金池
    expect(w.players[0].money).toBe(20); // 未入账

    // 返回己方半场 (5,3): 该回合结束时自动入账
    w.drones[0].position = [5, 3];
    events = stepTurn(w, actions([0, null]));
    expect(eventsOfType(events, 'stash')).toHaveLength(1);
    expect(w.drones[0].bounty).toBe(0);
    expect(w.players[0].money).toBe(25); // 20 + 5
  });

  it('偷菜者被拦截: 资金池清空, 资金返还给受害方', () => {
    const w = combat();
    // drone0 (P1) 在对方半场, 带 5 金币偷菜资金
    w.drones[0].position = [5, 3];
    w.drones[0].bounty = 5;
    // P2 的 drone2 在 (4,3), 本回合拦截 (5,3)
    // drone0 本回合移动到 (6,3)? 拦截目标需是回合结束时所在位置: 设目标 (5,3) 且 drone0 不动
    const events = stepTurn(w, {
      0: null,
      2: { op: { type: 'intercept', at: [5, 3] }, durationMs: 5 },
    } as any);
    const intercepts = eventsOfType(events, 'intercept') as any[];
    expect(intercepts).toHaveLength(1);
    expect(intercepts[0].bounty).toBe(5);
    expect(w.drones[0].bounty).toBe(0);
    expect(w.players[1].money).toBe(25); // 资金返还给受害方 P2
    expect(w.players[0].money).toBe(20);
    // 不再产生 stash (资金已清空)
    expect(eventsOfType(events, 'stash')).toHaveLength(0);
  });

  it('在自己半场收获直接入账 (无资金池)', () => {
    const w = combat();
    placeCrop(w, [3, 3], { type: CropType.Strawberry, state: CropState.Grown, growthRemaining: 0 });
    w.drones[0].position = [3, 3];
    const events = stepTurn(w, actions([0, { type: 'harvest' }]));
    const harvest = eventsOfType(events, 'harvest')[0] as any;
    expect(harvest.stole).toBe(false);
    expect(w.players[0].money).toBe(25);
    expect(w.drones[0].bounty).toBe(0);
  });

  it('可在对方半场种植, 铲除仍限己方半场', () => {
    const w = combat();
    // drone0 在对方半场 (8,3)
    w.drones[0].position = [8, 3];
    // 种植不再受半场限制
    let events = stepTurn(w, actions([0, { type: 'plant', crop: CropType.Strawberry }]));
    expect(eventsOfType(events, 'plant')).toHaveLength(1);
    expect(w.map[3][8].crop).not.toBeNull();
    expect(w.players[0].money).toBe(20); // 草莓零成本
    // 铲除仍仅限己方半场
    events = stepTurn(w, actions([0, { type: 'clear' }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
  });
});

describe('engine: 健壮性', () => {
  it('未知操作类型产生 invalid-op 事件, 不崩溃', () => {
    const world = single();
    const events = stepTurn(world, actions([0, { type: 'fly' }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(world.drones[0].position).toEqual([3, 3]);
  });

  it('run 返回 null 视为不动作', () => {
    const world = single();
    const events = stepTurn(world, actions([0, null]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(0);
  });

  it('地图地块类型正确', () => {
    const world = single();
    expect(world.map[1][1].type).toBe(TileType.Water);
    expect(world.map[3][3].type).toBe(TileType.Soil);
  });
});

describe('engine: 能量机制', () => {
  it('Charge: 原地不动, 能量 +5, 上限 10', () => {
    const w = single();
    const events = stepTurn(w, actions([0, { type: 'charge' }]));
    expect(eventsOfType(events, 'charge')).toHaveLength(1);
    expect(w.drones[0].energy).toBe(5);
    expect(w.drones[0].position).toEqual([3, 3]); // 原地不动
    stepTurn(w, actions([0, { type: 'charge' }]));
    expect(w.drones[0].energy).toBe(10); // 封顶
    stepTurn(w, actions([0, { type: 'charge' }]));
    expect(w.drones[0].energy).toBe(10); // 不再增加
  });

  it('HarvestRow: 收获整行成熟作物, 消耗 4 能量', () => {
    const w = single();
    w.drones[0].energy = 5;
    w.drones[0].position = [3, 2];
    placeCrop(w, [2, 2], { type: CropType.Strawberry, state: CropState.Grown, growthRemaining: 0 });
    placeCrop(w, [4, 2], { type: CropType.Strawberry, state: CropState.Grown, growthRemaining: 0 });
    placeCrop(w, [3, 2], {
      type: CropType.Strawberry,
      state: CropState.Growing,
      growthRemaining: 1,
    });
    const events = stepTurn(w, actions([0, { type: 'harvestRow' }]));
    expect(eventsOfType(events, 'harvest')).toHaveLength(2);
    expect(w.map[2][2].crop).toBeNull();
    expect(w.map[2][4].crop).toBeNull();
    expect(w.map[2][3].crop).not.toBeNull();
    expect(w.drones[0].energy).toBe(1); // 5 - 4
    expect(w.players[0].money).toBe(30); // 20 + 5 + 5
  });

  it('HarvestRow: 能量不足时无效, 不扣能量', () => {
    const w = single();
    w.drones[0].energy = 3;
    const events = stepTurn(w, actions([0, { type: 'harvestRow' }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(w.drones[0].energy).toBe(3);
  });

  it('HarvestRow 竞技模式: 仅收割自己半场作物', () => {
    const w = combat();
    w.drones[0].energy = 5;
    w.drones[0].position = [3, 2];
    placeCrop(w, [2, 2], { type: CropType.Strawberry, state: CropState.Grown, growthRemaining: 0 });
    placeCrop(w, [9, 2], { type: CropType.Strawberry, state: CropState.Grown, growthRemaining: 0 }); // 对方半场
    const events = stepTurn(w, actions([0, { type: 'harvestRow' }]));
    expect(eventsOfType(events, 'harvest')).toHaveLength(1);
    expect(w.map[2][9].crop).not.toBeNull(); // 对方半场未动
    expect(w.players[0].money).toBe(25); // 20 + 5, 无偷菜
  });

  it('WaterRow: 从左到右给缺水作物浇水直到水耗尽, 跳过不需浇水的', () => {
    const w = single();
    w.drones[0].energy = 3;
    w.drones[0].water = 2;
    w.drones[0].position = [3, 2];
    placeCrop(w, [2, 2], {
      type: CropType.Strawberry,
      state: CropState.Thirsty,
      growthRemaining: 2,
    });
    placeCrop(w, [3, 2], {
      type: CropType.Strawberry,
      state: CropState.Growing,
      growthRemaining: 2,
    });
    placeCrop(w, [4, 2], {
      type: CropType.Strawberry,
      state: CropState.Thirsty,
      growthRemaining: 2,
    });
    const events = stepTurn(w, actions([0, { type: 'waterRow' }]));
    expect(eventsOfType(events, 'water')).toHaveLength(2);
    expect(w.map[2][2].crop!.state).toBe(CropState.Growing);
    expect(w.map[2][4].crop!.state).toBe(CropState.Growing);
    expect(w.drones[0].water).toBe(0);
    expect(w.drones[0].energy).toBe(0); // 3 - 3
  });

  it('WaterCol: 以无人机为中心的 3 格浇水, 水耗尽即停', () => {
    const w = single();
    w.drones[0].energy = 3;
    w.drones[0].water = 1;
    w.drones[0].position = [3, 2];
    placeCrop(w, [3, 1], {
      type: CropType.Strawberry,
      state: CropState.Thirsty,
      growthRemaining: 2,
    }); // 范围内 (列距 1)
    placeCrop(w, [3, 3], {
      type: CropType.Strawberry,
      state: CropState.Thirsty,
      growthRemaining: 2,
    }); // 范围内 (列距 1)
    const events = stepTurn(w, actions([0, { type: 'waterCol' }]));
    expect(eventsOfType(events, 'water')).toHaveLength(1); // 1 格水
    expect(w.map[1][3].crop!.state).toBe(CropState.Growing);
    expect(w.map[3][3].crop!.state).toBe(CropState.Thirsty);
  });

  it('PlantRow: 以无人机为中心的 3 格按顺序种植, 跳过水池/已有作物, 消耗 3 能量', () => {
    const w = single();
    w.drones[0].energy = 3;
    w.drones[0].position = [3, 1]; // 行 y=1, 中心 x=3 → 范围 x=2,3,4
    w.players[0].money = 200;
    placeCrop(w, [4, 1], { type: CropType.Wheat, state: CropState.Growing, growthRemaining: 10 }); // 已有作物
    const events = stepTurn(
      w,
      actions([
        0,
        { type: 'plantRow', plants: [CropType.Strawberry, CropType.Grape, CropType.Pumpkin] },
      ]),
    );
    const plants = eventsOfType(events, 'plant');
    expect(plants).toHaveLength(1); // x=2 水池跳过, x=3 草莓 (x=4 被占)
    expect(w.map[1][3].crop?.type).toBe(CropType.Strawberry);
    expect(w.map[1][2].crop).toBeNull(); // 水池不种
    expect(w.map[1][4].crop?.type).toBe(CropType.Wheat); // 已有作物未被覆盖
    expect(w.drones[0].energy).toBe(0); // 3 - 3
    expect(w.players[0].money).toBe(200); // 草莓 0 成本
  });

  it('PlantRow: 能量不足时无效, 不扣能量不种植', () => {
    const w = single();
    w.drones[0].energy = 2;
    w.drones[0].position = [3, 1];
    w.players[0].money = 200;
    const events = stepTurn(w, actions([0, { type: 'plantRow', plants: [CropType.Strawberry] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(w.drones[0].energy).toBe(2);
    expect(w.players[0].money).toBe(200);
    expect(w.map.flat().filter((t) => t.crop)).toHaveLength(0);
  });

  it('PlantCol: 以无人机为中心的 3 格按顺序种植, 消耗 3 能量', () => {
    const w = single();
    w.drones[0].energy = 3;
    w.drones[0].position = [3, 3]; // 列 x=3, 中心 y=3 → 范围 y=2,3,4
    w.players[0].money = 400; // 覆盖三种作物总成本 (0 + 20 + 300)
    const events = stepTurn(
      w,
      actions([
        0,
        { type: 'plantCol', plants: [CropType.Strawberry, CropType.Grape, CropType.Pumpkin] },
      ]),
    );
    const plants = eventsOfType(events, 'plant');
    expect(plants).toHaveLength(3);
    expect(w.map[2][3].crop?.type).toBe(CropType.Strawberry);
    expect(w.map[3][3].crop?.type).toBe(CropType.Grape);
    expect(w.map[4][3].crop?.type).toBe(CropType.Pumpkin);
    expect(w.drones[0].energy).toBe(0);
    expect(w.players[0].money).toBe(80);
  });

  it('PlantRow 竞技模式: 以无人机为中心的 3 格种植', () => {
    const w = combat();
    w.drones[0].energy = 3;
    w.drones[0].position = [3, 2]; // 范围 x=2,3,4
    const events = stepTurn(
      w,
      actions([0, { type: 'plantRow', plants: Array(5).fill(CropType.Strawberry) }]),
    );
    const plants = eventsOfType(events, 'plant');
    expect(plants).toHaveLength(3); // 只种中心 3 格
    expect(w.map[2][2].crop?.type).toBe(CropType.Strawberry);
    expect(w.map[2][3].crop?.type).toBe(CropType.Strawberry);
    expect(w.map[2][4].crop?.type).toBe(CropType.Strawberry);
  });

  it('Teleport: 任意距离传送, 能量 = ceil(欧氏距离)', () => {
    const w = single();
    w.drones[0].energy = 5;
    w.drones[0].position = [0, 0];
    // (0,0)→(3,4): 距离 5 → 5 能量
    const events = stepTurn(w, actions([0, { type: 'teleport', to: [3, 4] }]));
    expect(eventsOfType(events, 'move')).toHaveLength(1);
    expect(w.drones[0].position).toEqual([3, 4]);
    expect(w.drones[0].energy).toBe(0);
  });

  it('Teleport: 距离向上取整, 能量不足/目标相同/越界时无效', () => {
    const w = single();
    w.drones[0].energy = 2;
    w.drones[0].position = [0, 0];
    // (0,0)→(1,1): sqrt(2) ≈ 1.414 → ceil = 2
    let events = stepTurn(w, actions([0, { type: 'teleport', to: [1, 1] }]));
    expect(eventsOfType(events, 'move')).toHaveLength(1);
    expect(w.drones[0].position).toEqual([1, 1]);
    expect(w.drones[0].energy).toBe(0);
    // 能量不足: 距离 5 > 剩余 0
    events = stepTurn(w, actions([0, { type: 'teleport', to: [3, 4] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(w.drones[0].position).toEqual([1, 1]);
    // 目标与当前位置相同
    events = stepTurn(w, actions([0, { type: 'teleport', to: [1, 1] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    // 越界
    events = stepTurn(w, actions([0, { type: 'teleport', to: [9, 9] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
  });

  it('Teleport 竞技模式: 只能从我方半场传送到我方半场', () => {
    const w = combat();
    w.drones[0].energy = 10;
    w.drones[0].position = [3, 2]; // 我方半场
    // 传送到对方半场 → 无效 (不扣能量)
    let events = stepTurn(w, actions([0, { type: 'teleport', to: [10, 2] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(w.drones[0].position).toEqual([3, 2]);
    expect(w.drones[0].energy).toBe(10);
    // 我方半场内传送 → 成功
    events = stepTurn(w, actions([0, { type: 'teleport', to: [6, 4] }]));
    expect(eventsOfType(events, 'move')).toHaveLength(1);
    expect(w.drones[0].position).toEqual([6, 4]);
  });

  it('Teleport: 目标格被占据时移动失败 (能量已消耗)', () => {
    const w = combat();
    w.drones[0].energy = 5;
    w.drones[0].position = [3, 2];
    w.drones[1].position = [5, 2]; // 另一架无人机静止占据 (5,2)
    const events = stepTurn(w, actions([0, { type: 'teleport', to: [5, 2] }]));
    expect(eventsOfType(events, 'move-blocked')).toHaveLength(1);
    expect(w.drones[0].position).toEqual([3, 2]);
    expect(w.drones[0].energy).toBe(3); // 距离 2 → 尝试时已扣 2 能量
  });

  it('InterceptRow: 拦截以施法点为中心的行 3 格内对方偷菜无人机, 消耗 6 能量', () => {
    const w = combat();
    w.drones[0].energy = 6;
    w.drones[0].position = [4, 3];
    w.drones[2].position = [5, 3]; // 同一行, 行内 1 格, 范围内
    w.drones[2].bounty = 7;
    w.drones[3].position = [6, 3]; // 同一行但超出 3 格, 范围外
    w.drones[3].bounty = 8;
    const events = stepTurn(w, actions([0, { type: 'interceptRow' }]));
    const intercepts = eventsOfType(events, 'intercept');
    expect(intercepts).toHaveLength(1); // 只拦到行内 3 格中的 drone2
    expect((intercepts[0] as any).thief).toBe(2);
    expect(w.drones[2].bounty).toBe(0);
    expect(w.drones[3].bounty).toBe(8); // 超出 3 格不受影响
    expect(w.players[0].money).toBe(27); // 20 + 7
    expect(w.drones[0].energy).toBe(0); // 6 - 6
  });

  it('行/列拦截只覆盖施法点周围的 3 格, 不会误伤远处的偷菜无人机 (回归)', () => {
    const w = combat();
    w.drones[0].energy = 30;
    w.drones[0].position = [4, 3]; // 施法点 (P1)
    // P2 的偷菜无人机停在 P1 半场深处 (x < 7, 不会自动 stash): 与施法点同行但相距 4 格
    w.drones[2].position = [0, 3];
    w.drones[2].bounty = 7;
    let events = stepTurn(w, actions([0, { type: 'interceptRow' }]));
    expect(eventsOfType(events, 'intercept')).toHaveLength(0);
    expect(w.drones[2].bounty).toBe(7);

    // 列拦截同样只覆盖同一列的 3 格: (4,6) 与施法点同列但相距 3 格
    w.drones[2].position = [4, 6];
    events = stepTurn(w, actions([0, { type: 'interceptCol' }]));
    expect(eventsOfType(events, 'intercept')).toHaveLength(0);
    expect(w.drones[2].bounty).toBe(7);

    // 行拦截不应覆盖不同行: (4,4) 与施法点同列不同行 (旧实现会因行距 1 误伤)
    w.drones[2].position = [4, 4];
    events = stepTurn(w, actions([0, { type: 'interceptRow' }]));
    expect(eventsOfType(events, 'intercept')).toHaveLength(0);
    expect(w.drones[2].bounty).toBe(7);
  });

  it('InterceptCol: 拦截以施法点为中心的列 3 格内对方偷菜无人机', () => {
    const w = combat();
    w.drones[0].energy = 6;
    w.drones[0].position = [4, 2];
    w.drones[2].position = [4, 3]; // 列距 1, 范围内
    w.drones[2].bounty = 7;
    w.drones[3].position = [2, 3]; // 列距 2, 范围外 (且在对方半场, 不会自动 stash)
    w.drones[3].bounty = 8;
    const events = stepTurn(w, actions([0, { type: 'interceptCol' }]));
    expect(eventsOfType(events, 'intercept')).toHaveLength(1);
    expect(w.drones[2].bounty).toBe(0);
    expect(w.drones[3].bounty).toBe(8);
    expect(w.players[0].money).toBe(27);
  });
});

describe('engine: 沙地', () => {
  it('草莓可种在沙地, 生长周期 ×3 向下取整 (5 → 15)', () => {
    const w = single();
    w.drones[0].position = [0, 0]; // 沙地
    const events = stepTurn(w, actions([0, { type: 'plant', crop: CropType.Strawberry }]));
    expect(eventsOfType(events, 'plant')).toHaveLength(1);
    expect(w.map[0][0].crop!.growthRemaining).toBe(14); // 种植回合即算第 1 个生长周期: floor(5*3)=15, 已扣 1
    for (let i = 0; i < 13; i++) stepTurn(w, actions([0, null]));
    expect(w.map[0][0].crop!.state).toBe(CropState.Growing);
    stepTurn(w, actions([0, null]));
    expect(w.map[0][0].crop!.state).toBe(CropState.Grown);
  });

  it('小麦不能种在沙地 (canPlant 不含沙地)', () => {
    const w = single();
    w.drones[0].position = [0, 0];
    const events = stepTurn(w, actions([0, { type: 'plant', crop: CropType.Wheat }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
  });

  it('沙地不覆盖水池', () => {
    const w = single();
    expect(w.map[1][1].type).toBe(TileType.Water); // 原水池位置仍是水
  });
});

describe('engine: 缺水次数动态计算', () => {
  it('沙地小麦: 生长周期按沙地 ×3 (90 周期), 缺水次数固定为基准值 2 次', () => {
    const w = single();
    w.players[0].money = 100;
    w.drones[0].position = [0, 0]; // 沙地
    stepTurn(w, actions([0, { type: 'plant', crop: CropType.Wheat }]));
    const crop = w.map[0][0].crop!;
    expect(crop.growthRemaining).toBe(89); // floor(30*3)=90, 种植回合已扣 1
    expect(crop.thirstAt!.length).toBe(2); // thirstCountBase = 2 (次数不随周期缩放)
    let thirstyCount = 0;
    let guard = 0;
    while (crop.state !== CropState.Grown && guard++ < 200) {
      if (crop.state === CropState.Thirsty) {
        thirstyCount++;
        w.drones[0].water = 1;
        stepTurn(w, actions([0, { type: 'water' }]));
      } else {
        stepTurn(w, actions([0, null]));
      }
    }
    expect(thirstyCount).toBe(2);
    expect(crop.state).toBe(CropState.Grown);
  });

  it('小麦: 缺水 2 次, 时机在种植时确定性随机选取 (回放可复现)', () => {
    const w = createSingleWorld(300, 0x5eed1234);
    w.players[0].money = 100;
    stepTurn(w, actions([0, { type: 'plant', crop: CropType.Wheat }]));
    const crop = w.map[3][3].crop!;
    expect(crop.thirstAt).toHaveLength(2); // floor(30 / 15)
    const points = [...(crop.thirstAt ?? [])];
    // 触发点降序且在生长范围内
    expect(points[0]).toBeGreaterThan(points[1]);
    // 实际缺水时的剩余回合数应与种植时选取的触发点逐一吻合
    const thirstyAt: number[] = [];
    let guard = 0;
    while (guard++ < 100) {
      const c = w.map[3][3].crop!;
      if (c.state === CropState.Thirsty) {
        thirstyAt.push(c.growthRemaining);
        w.drones[0].water = 1;
        stepTurn(w, actions([0, { type: 'water' }]));
      } else {
        stepTurn(w, actions([0, null]));
      }
      if (w.map[3][3].crop!.state === CropState.Grown) break;
    }
    expect(thirstyAt).toEqual(points);
    // 确定性: 相同随机种子重跑一遍, 缺水时机完全一致 (回放用文件里的种子重推演)
    const w2 = single();
    w2.rngSeed = w.rngSeed;
    w2.players[0].money = 100;
    stepTurn(w2, actions([0, { type: 'plant', crop: CropType.Wheat }]));
    expect(w2.map[3][3].crop!.thirstAt).toEqual(points);
    // 不同种子 → 时机不同 (种子对玩家不可预测, 防止硬编码浇水时机)
    const w3 = single();
    w3.rngSeed = w.rngSeed ^ 0x1234;
    w3.players[0].money = 100;
    stepTurn(w3, actions([0, { type: 'plant', crop: CropType.Wheat }]));
    expect(w3.map[3][3].crop!.thirstAt).not.toEqual(points);
  });
});

describe('engine: 新作物 (西瓜/紫云英/香菇)', () => {
  it('西瓜: 盐碱地生长 ×1.5 (120 周期), 浇水次数 ×2 (16 次)', () => {
    const w = single();
    w.players[0].money = 2000;
    w.map[0][0] = { type: TileType.Salt, crop: null }; // 盐碱地
    w.drones[0].position = [0, 0];
    stepTurn(w, actions([0, { type: 'plant', crop: CropType.Melon }]));
    const crop = w.map[0][0].crop!;
    expect(crop.growthRemaining).toBe(119); // floor(80*1.5)=120 - 1
    expect(crop.thirstAt!.length).toBe(16); // thirstCountBase 8 × 盐碱地浇水倍率 2
    let thirstyCount = 0;
    let guard = 0;
    while (crop.state !== CropState.Grown && guard++ < 200) {
      if (crop.state === CropState.Thirsty) {
        thirstyCount++;
        w.drones[0].water = 1;
        stepTurn(w, actions([0, { type: 'water' }]));
      } else {
        stepTurn(w, actions([0, null]));
      }
    }
    expect(thirstyCount).toBe(16);
    expect(crop.state).toBe(CropState.Grown);
  });

  it('香菇成熟: 按上右下左顺序分 4 回合各扩散 1 株 (跳过不可种植的方向)', () => {
    const w = single();
    placeCrop(w, [3, 3], { type: CropType.Shiitake, state: CropState.Growing, growthRemaining: 1 });
    placeCrop(w, [2, 3], {
      type: CropType.Strawberry,
      state: CropState.Growing,
      growthRemaining: 3,
    }); // 左: 已有作物
    w.map[4][3] = { type: TileType.Water, crop: null }; // 下: 水池
    // 成熟回合: 进入扩散期 (spreadLeft=4), 不立即扩散
    stepTurn(w, actions([0, null]));
    expect(w.map[3][3].crop!.state).toBe(CropState.Grown);
    expect(w.map[3][3].crop!.spreadLeft).toBe(4);
    expect(w.map.flat().filter((t) => t.crop?.type === CropType.Shiitake)).toHaveLength(1);
    // 第 1 回合: 上 (3,2)
    stepTurn(w, actions([0, null]));
    expect(w.map[2][3].crop?.type).toBe(CropType.Shiitake);
    // 第 2 回合: 右 (4,3) 空地 → 扩散
    stepTurn(w, actions([0, null]));
    expect(w.map[3][4].crop?.type).toBe(CropType.Shiitake);
    // 第 3 回合: 下 (3,4) 水池 → 跳过
    stepTurn(w, actions([0, null]));
    expect(w.map[4][3].crop).toBeNull();
    // 第 4 回合: 左 (2,3) 已有作物 → 跳过; 扩散完毕
    stepTurn(w, actions([0, null]));
    expect(w.map[3][2].crop?.type).toBe(CropType.Strawberry);
    expect(w.map[3][3].crop!.spreadLeft).toBe(0);
    // 之后不再扩散
    const before = w.map.flat().filter((t) => t.crop?.type === CropType.Shiitake).length;
    stepTurn(w, actions([0, null]));
    expect(w.map.flat().filter((t) => t.crop?.type === CropType.Shiitake).length).toBe(before);
  });

  it('香菇: 实际生长周期 = 20 + 2×场上香菇总数 (种植时动态计算)', () => {
    const w = single();
    w.players[0].money = 200;
    placeCrop(w, [3, 4], {
      type: CropType.Shiitake,
      state: CropState.Growing,
      growthRemaining: 10,
    });
    placeCrop(w, [6, 4], {
      type: CropType.Shiitake,
      state: CropState.Growing,
      growthRemaining: 10,
    });
    w.drones[0].position = [3, 3]; // 土地
    // 场上已有 2 株 → 新种 1 株周期 = 20 + 2*2 = 24
    stepTurn(w, actions([0, { type: 'plant', crop: CropType.Shiitake }]));
    const crop = w.map[3][3].crop!;
    expect(crop.growthRemaining).toBe(23); // 24 - 1 (种植回合算 1 个生长周期)
    expect(crop.thirstAt!.length).toBe(1); // floor(24 / 20)
    // 场上 3 株后再种 1 株 → 20 + 2*3 = 26
    w.drones[0].position = [4, 3];
    stepTurn(w, actions([0, { type: 'plant', crop: CropType.Shiitake }]));
    expect(w.map[3][4].crop!.growthRemaining).toBe(25); // 26 - 1
    expect(w.map[3][4].crop!.thirstAt!.length).toBe(1); // floor(26 / 20)
  });

  it('香菇: 扩散出的新香菇同样按场上总数动态计算生长周期', () => {
    const w = single();
    placeCrop(w, [3, 3], { type: CropType.Shiitake, state: CropState.Growing, growthRemaining: 1 });
    placeCrop(w, [3, 5], {
      type: CropType.Shiitake,
      state: CropState.Growing,
      growthRemaining: 10,
    }); // 场上另一株
    stepTurn(w, actions([0, null])); // 成熟, 进入扩散期
    stepTurn(w, actions([0, null])); // 第 1 回合: 上方扩散 1 株
    // 扩散时场上共 2 株 (含母体) → 新香菇周期 = 20 + 2*2 = 24
    const spawned = w.map[2][3].crop!;
    expect(spawned.type).toBe(CropType.Shiitake);
    expect(spawned.thirstAt!.length).toBe(1); // floor(24 / 20)
  });

  it('香菇可多轮繁殖并收获 (自行生长 20 回合成熟)', () => {
    const w = single();
    placeCrop(w, [3, 3], { type: CropType.Shiitake, state: CropState.Growing, growthRemaining: 1 });
    for (let i = 0; i < 25; i++) stepTurn(w, actions([0, null]));
    // 第 1 轮: (3,3) 成熟 → 种 (4,3),(3,2),(3,4); 20 回合后它们成熟 → 再扩散
    const shiitakeCount = w.map.flat().filter((t) => t.crop?.type === CropType.Shiitake).length;
    expect(shiitakeCount).toBeGreaterThanOrEqual(4);
  });

  it('紫云英: 生长中每回合按上右下左仅加速 1 株邻格作物 (剩余 >= 2 且不缺水)', () => {
    const w = single();
    placeCrop(w, [3, 3], {
      type: CropType.MilkVetch,
      state: CropState.Growing,
      growthRemaining: 10,
    });
    placeCrop(w, [3, 2], { type: CropType.Pumpkin, state: CropState.Growing, growthRemaining: 95 }); // 上
    placeCrop(w, [4, 3], { type: CropType.Pumpkin, state: CropState.Growing, growthRemaining: 95 }); // 右
    placeCrop(w, [3, 4], { type: CropType.Pumpkin, state: CropState.Growing, growthRemaining: 95 }); // 下
    placeCrop(w, [2, 3], { type: CropType.Pumpkin, state: CropState.Growing, growthRemaining: 95 }); // 左
    stepTurn(w, actions([0, null]));
    // 上 (3,2) 先结算 (行 2 早于紫云英所在行 3) → 95→94, 再被紫云英加速 → 93
    expect(w.map[2][3].crop!.growthRemaining).toBe(93);
    // 其余邻格本次未被加速 (每回合仅 1 株)
    expect(w.map[3][4].crop!.growthRemaining).toBe(94); // 右
    expect(w.map[4][3].crop!.growthRemaining).toBe(94); // 下
    expect(w.map[3][2].crop!.growthRemaining).toBe(94); // 左
  });

  it('紫云英: 上方不可加速时, 依次尝试 右→下→左', () => {
    const w = single();
    placeCrop(w, [3, 3], {
      type: CropType.MilkVetch,
      state: CropState.Growing,
      growthRemaining: 10,
    });
    placeCrop(w, [3, 2], { type: CropType.Pumpkin, state: CropState.Growing, growthRemaining: 1 }); // 上: 距成熟 < 2, 不可加速
    placeCrop(w, [4, 3], { type: CropType.Pumpkin, state: CropState.Growing, growthRemaining: 95 }); // 右
    stepTurn(w, actions([0, null]));
    // 右 (4,3): 上不可加速 → 加速右 (95→94), 右随后自身 -1 → 93
    expect(w.map[3][4].crop!.growthRemaining).toBe(93);
    // 上: 1→0 成熟
    expect(w.map[2][3].crop!.state).toBe(CropState.Grown);
  });
});

describe('engine: 水仙 (autoWater) 与 ChangeTile', () => {
  it('水仙: 生长中每回合按 上→右→下→左 给邻格缺水作物浇水, 每回合一次', () => {
    const w = single();
    w.players[0].money = 200;
    w.drones[0].position = [4, 4]; // 水池
    stepTurn(w, actions([0, { type: 'plant', crop: CropType.Daffodil }]));
    expect(w.map[4][4].crop!.growthRemaining).toBe(79); // 80 - 1
    // 邻格缺水作物: 上 (4,3), 右 (5,4)
    placeCrop(w, [4, 3], {
      type: CropType.Strawberry,
      state: CropState.Thirsty,
      growthRemaining: 10,
    });
    placeCrop(w, [5, 4], {
      type: CropType.Strawberry,
      state: CropState.Thirsty,
      growthRemaining: 10,
    });
    // 第 1 回合: 浇 "上" (每回合一次)
    let events = stepTurn(w, actions([0, null]));
    let waters = eventsOfType(events, 'water');
    expect(waters).toHaveLength(1);
    expect((waters[0] as any).pos).toEqual([4, 3]);
    expect(w.map[3][4].crop!.state).toBe(CropState.Growing);
    // 第 2 回合: "上" 已恢复, 浇 "右"
    events = stepTurn(w, actions([0, null]));
    waters = eventsOfType(events, 'water');
    expect(waters).toHaveLength(1);
    expect((waters[0] as any).pos).toEqual([5, 4]);
    expect(w.map[4][5].crop!.state).toBe(CropState.Growing);
  });

  it('ChangeTile: 消耗 3 能量, 上下左右须有同类型地块, 有作物时不能转换', () => {
    const w = single();
    w.drones[0].energy = 8;
    w.drones[0].position = [3, 3]; // 四周: (2,3)沙地, 其余土地, 无水池
    // 无相邻水池 → 转 water 失败
    let events = stepTurn(w, actions([0, { type: 'changeTile', tileType: TileType.Water }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(w.drones[0].energy).toBe(8); // 未扣能量
    // 相邻 (2,3) 是沙地 → 转 sand 成功
    events = stepTurn(w, actions([0, { type: 'changeTile', tileType: TileType.Sand }]));
    expect(eventsOfType(events, 'change-tile')).toHaveLength(1);
    expect(w.map[3][3].type).toBe(TileType.Sand);
    expect(w.drones[0].energy).toBe(5); // 8 - 3
    // 已存在作物 → 不能转换
    placeCrop(w, [3, 3], {
      type: CropType.Strawberry,
      state: CropState.Growing,
      growthRemaining: 3,
    });
    events = stepTurn(w, actions([0, { type: 'changeTile', tileType: TileType.Soil }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    // 能量不足
    w.map[3][3].crop = null;
    w.drones[0].energy = 2;
    events = stepTurn(w, actions([0, { type: 'changeTile', tileType: TileType.Soil }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    // 转为土地时肥力为 0
    w.drones[0].energy = 8;
    events = stepTurn(w, actions([0, { type: 'changeTile', tileType: TileType.Soil }]));
    expect(eventsOfType(events, 'change-tile')).toHaveLength(1);
    expect(w.map[3][3].type).toBe(TileType.Soil);
    expect(w.map[3][3].fertility).toBe(0);
  });
});

describe('engine: 沙漠化 / 盐碱化 / 间作 / NewDrone', () => {
  it('沙漠化: 收获后土地肥力被扣到 < 0 时转化为沙地', () => {
    const w = single();
    placeCrop(w, [3, 3], { type: CropType.Melon, state: CropState.Grown, growthRemaining: 0 });
    w.map[3][3].fertility = 2; // 西瓜耗肥 3 → 2-3 = -1 < 0
    w.drones[0].position = [3, 3];
    w.drones[0].energy = 6;
    const events = stepTurn(w, actions([0, { type: 'harvest' }]));
    expect(eventsOfType(events, 'harvest')).toHaveLength(1);
    expect(w.map[3][3].type).toBe(TileType.Sand);
    expect(w.map[3][3].crop).toBeNull();
    expect(w.map[3][3].fertility).toBeUndefined();
  });

  it('收获后肥力仍在 [0, 上限] 内时保持土地并扣除肥力', () => {
    const w = single();
    w.drones[0].position = [6, 4];
    placeCrop(w, [6, 4], { type: CropType.Wheat, state: CropState.Grown, growthRemaining: 0 });
    const events = stepTurn(w, actions([0, { type: 'harvest' }]));
    expect(eventsOfType(events, 'harvest')).toHaveLength(1);
    expect(w.map[4][6].type).toBe(TileType.Soil);
    expect(w.map[4][6].fertility).toBe(4); // 初始 5 - 小麦耗肥 1
  });

  it('盐碱化: 收获后土地肥力被增加到超过上限时转化为盐碱地', () => {
    const w = single();
    placeCrop(w, [3, 3], { type: CropType.MilkVetch, state: CropState.Grown, growthRemaining: 0 });
    w.map[3][3].fertility = 9; // 紫云英恢复 2 → 9+2 = 11 > 10
    w.drones[0].position = [3, 3];
    w.drones[0].energy = 6;
    const events = stepTurn(w, actions([0, { type: 'harvest' }]));
    expect(eventsOfType(events, 'harvest')).toHaveLength(1);
    expect(w.map[3][3].type).toBe(TileType.Salt);
    expect(w.map[3][3].crop).toBeNull();
  });

  it('间作: 四方向至少 2 个不同作物 → 收获收益 +20%', () => {
    const w = single();
    w.players[0].money = 0;
    // 中心 (4,4) 葡萄; 四周: 上 (4,3) 草莓, 下 (4,5) 小麦, 左 (3,4) 草莓 → 3 个不同 → +20%
    placeCrop(w, [4, 4], { type: CropType.Grape, state: CropState.Grown, growthRemaining: 0 });
    placeCrop(w, [4, 3], { type: CropType.Strawberry, state: CropState.Grown, growthRemaining: 0 });
    placeCrop(w, [4, 5], { type: CropType.Wheat, state: CropState.Grown, growthRemaining: 0 });
    placeCrop(w, [3, 4], { type: CropType.Strawberry, state: CropState.Grown, growthRemaining: 0 });
    w.drones[0].position = [4, 4];
    stepTurn(w, actions([0, { type: 'harvest' }]));
    // 葡萄 40 × 1.2 = 48
    expect(w.players[0].money).toBe(48);
  });

  it('间作: 同类相邻不计入, 少于 2 个不同作物不加成', () => {
    const w = single();
    w.players[0].money = 0;
    placeCrop(w, [4, 4], { type: CropType.Grape, state: CropState.Grown, growthRemaining: 0 });
    placeCrop(w, [4, 3], { type: CropType.Strawberry, state: CropState.Grown, growthRemaining: 0 }); // 1 个不同
    w.drones[0].position = [4, 4];
    stepTurn(w, actions([0, { type: 'harvest' }]));
    expect(w.players[0].money).toBe(40); // 无加成
  });

  it('NewDrone: 花费 4000 金钱创建新无人机, 下一回合开始执行代码', () => {
    const w = single();
    w.players[0].money = 5000;
    w.drones[0].energy = 6;
    w.drones[0].position = [3, 3];
    const events = stepTurn(w, actions([0, { type: 'newDrone', at: [6, 6] }]));
    expect(eventsOfType(events, 'new-drone')).toHaveLength(1);
    expect(w.players[0].money).toBe(1000); // 5000 - 4000
    expect(w.drones).toHaveLength(2);
    const newDrone = w.drones[1];
    expect(newDrone.id).toBe(1);
    expect(newDrone.player).toBe(0);
    expect(newDrone.position).toEqual([6, 6]);
    expect(eventsOfType(events, 'snapshot').length).toBe(0); // snapshot 由控制器补充
  });

  it('NewDrone: 金钱不足/超上限/位置被占/越界时无效', () => {
    const w = single();
    w.players[0].money = 3000;
    let events = stepTurn(w, actions([0, { type: 'newDrone', at: [6, 6] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1); // 金钱不足
    expect(w.players[0].money).toBe(3000);
    // 已有一架 → 达到单人上限 2 → 再创建失败
    w.players[0].money = 5000;
    stepTurn(w, actions([0, { type: 'newDrone', at: [6, 6] }]));
    expect(w.drones).toHaveLength(2);
    events = stepTurn(w, actions([0, { type: 'newDrone', at: [5, 5] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1); // 超上限
    expect(w.drones).toHaveLength(2);
    // 位置被占
    w.players[0].money = 5000;
    events = stepTurn(w, actions([0, { type: 'newDrone', at: [3, 3] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1); // 该位置已有无人机
    // 越界
    events = stepTurn(w, actions([0, { type: 'newDrone', at: [9, 9] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
  });

  it('NewDrone 竞技模式: 上限 3 架/玩家', () => {
    const w = combat();
    w.players[0].money = 50000;
    stepTurn(w, actions([0, { type: 'newDrone', at: [6, 6] }]));
    expect(w.drones).toHaveLength(5); // 4 + 1
    const events = stepTurn(w, actions([0, { type: 'newDrone', at: [6, 5] }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1); // 玩家 0 已达 3 架上限
    expect(w.drones).toHaveLength(5);
  });
});

describe('engine: 施肥 (Fertilize)', () => {
  it('Fertilize: 给脚下土地施肥 +3 肥力, 消耗 3 能量; 非土地失败且不扣能量', () => {
    const w = single();
    w.drones[0].energy = 4;
    w.drones[0].position = [3, 3]; // 土地
    expect(w.map[3][3].fertility).toBe(5);
    let events = stepTurn(w, actions([0, { type: 'fertilize' }]));
    expect(eventsOfType(events, 'fertilize')).toHaveLength(1);
    expect(w.map[3][3].fertility).toBe(8);
    expect(w.drones[0].energy).toBe(1); // 4 - 3
    // 非土地 (水池): 失败且不扣能量
    w.drones[0].position = [1, 1];
    events = stepTurn(w, actions([0, { type: 'fertilize' }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    expect(w.drones[0].energy).toBe(1); // 未扣能量
    // 能量不足
    events = stepTurn(w, actions([0, { type: 'fertilize' }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
  });

  it('FertilizeRow/Col: 行/列 3 格内土地施肥 +3, 非土地跳过, 消耗 8 能量', () => {
    // 行: (2,3) 是沙地 → 跳过, 仅 (3,3)(4,3) 施肥
    const w = single();
    w.drones[0].energy = 8;
    w.drones[0].position = [3, 3];
    let events = stepTurn(w, actions([0, { type: 'fertilizeRow' }]));
    expect(eventsOfType(events, 'fertilize')).toHaveLength(2);
    expect(w.map[3][2].type).toBe(TileType.Sand); // 沙地跳过
    expect(w.map[3][3].fertility).toBe(8);
    expect(w.map[3][4].fertility).toBe(8);
    expect(w.drones[0].energy).toBe(0); // 8 - 8
    // 列 x=3: (3,2)(3,3)(3,4) 均土地 → 3 格都施肥
    const w2 = single();
    w2.drones[0].energy = 8;
    w2.drones[0].position = [3, 3];
    events = stepTurn(w2, actions([0, { type: 'fertilizeCol' }]));
    expect(eventsOfType(events, 'fertilize')).toHaveLength(3);
    expect(w2.map[2][3].fertility).toBe(8);
    expect(w2.map[4][3].fertility).toBe(8);
    expect(w2.drones[0].energy).toBe(0);
    // 竞技图水池列: (1,2) 水池 → 跳过, 仅 (1,4) 土地施肥
    const w3 = combat();
    w3.drones[0].energy = 8;
    w3.drones[0].position = [1, 3]; // 列 x=1: y=2 水池, y=3 沙地, y=4 土地
    events = stepTurn(w3, actions([0, { type: 'fertilizeCol' }]));
    expect(eventsOfType(events, 'fertilize')).toHaveLength(1);
    expect(w3.map[4][1].type).toBe(TileType.Soil);
    expect(w3.map[4][1].fertility).toBe(8);
  });
});

describe('engine: 仙人掌 (cactus)', () => {
  it('仙人掌: 土地不能种, 沙地可种, 不受沙地 debuff (固定 15 周期), 收获后转为土地 (肥力 2)', () => {
    const w = single();
    w.players[0].money = 100;
    // 土地上不能种 (初始位置 (3,3) 是土地)
    w.drones[0].position = [3, 3];
    let events = stepTurn(w, actions([0, { type: 'plant', crop: CropType.Cactus }]));
    expect(eventsOfType(events, 'invalid-op')).toHaveLength(1);
    // 沙地上可种, 周期固定 15 (growCycles 重写: 忽略沙地 ×3)
    w.drones[0].position = [0, 0]; // 沙地
    events = stepTurn(w, actions([0, { type: 'plant', crop: CropType.Cactus }]));
    expect(eventsOfType(events, 'plant')).toHaveLength(1);
    expect(w.map[0][0].crop!.growthRemaining).toBe(14); // 15 - 1
    for (let i = 0; i < 13; i++) stepTurn(w, actions([0, null]));
    expect(w.map[0][0].crop!.state).toBe(CropState.Growing);
    stepTurn(w, actions([0, null]));
    expect(w.map[0][0].crop!.state).toBe(CropState.Grown);
    // 收获: 脚下变土地, 肥力 2
    events = stepTurn(w, actions([0, { type: 'harvest' }]));
    expect(eventsOfType(events, 'harvest')).toHaveLength(1);
    expect(w.map[0][0].type).toBe(TileType.Soil);
    expect(w.map[0][0].fertility).toBe(2);
    expect(w.map[0][0].crop).toBeNull();
    expect(w.players[0].money).toBe(120); // 100 - 80 + 100
  });

  it('仙人掌: 盐碱地上同样固定 15 周期 (不受 ×1.5 debuff), 收获后转为土地 (肥力 2)', () => {
    const w = single();
    w.players[0].money = 100;
    w.map[0][0] = { type: TileType.Salt, crop: null }; // 盐碱地
    w.drones[0].position = [0, 0];
    stepTurn(w, actions([0, { type: 'plant', crop: CropType.Cactus }]));
    expect(w.map[0][0].crop!.growthRemaining).toBe(14); // 15 - 1 (盐碱地 ×1.5 被忽略)
    for (let i = 0; i < 13; i++) stepTurn(w, actions([0, null]));
    expect(w.map[0][0].crop!.state).toBe(CropState.Growing);
    stepTurn(w, actions([0, null]));
    expect(w.map[0][0].crop!.state).toBe(CropState.Grown);
    stepTurn(w, actions([0, { type: 'harvest' }]));
    expect(w.map[0][0].type).toBe(TileType.Soil);
    expect(w.map[0][0].fertility).toBe(2);
  });
});

describe('engine: 沙漠化细节', () => {
  it('沙漠化: 水池上的作物收获后不会转化为沙地', () => {
    const w = single();
    // (1,1) 水池, 相邻 (0,1) 沙地 → 收获后仍是水池
    placeCrop(w, [1, 1], { type: CropType.Lotus, state: CropState.Grown, growthRemaining: 0 });
    w.drones[0].position = [1, 1];
    const events = stepTurn(w, actions([0, { type: 'harvest' }]));
    expect(eventsOfType(events, 'harvest')).toHaveLength(1);
    expect(w.map[1][1].type).toBe(TileType.Water);
    expect(w.map[1][1].crop).toBeNull();
  });
});
