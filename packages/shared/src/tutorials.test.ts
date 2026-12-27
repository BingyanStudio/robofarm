import { describe, expect, it } from 'bun:test';
import { GameController } from './game-controller';
import { snapshotOf } from './view';
import {
  MAIN_TUTORIAL_LEVELS,
  TUTORIAL_LEVELS,
  TUTORIAL_LEVEL_MAP,
  createTutorialWorld,
  evaluateTutorialGoal,
  nextMainTutorialLevel,
  tutorialLevel,
  tutorialUnlocked,
} from './tutorials';
import { CropState, CropType, GameEvent, InternalOperation, TileType } from './types';

function hasCycle(): boolean {
  const visiting = new Set<string>();
  const done = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (done.has(id)) return false;
    visiting.add(id);
    const level = TUTORIAL_LEVEL_MAP[id];
    if (!level) return true;
    for (const pre of level.prerequisites) if (visit(pre)) return true;
    visiting.delete(id);
    done.add(id);
    return false;
  };
  return TUTORIAL_LEVELS.some((level) => visit(level.id));
}

describe('农业入门关卡定义', () => {
  it('关卡 ID 唯一, 前置存在且无环', () => {
    const ids = TUTORIAL_LEVELS.map((level) => level.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const level of TUTORIAL_LEVELS) {
      for (const pre of level.prerequisites) expect(TUTORIAL_LEVEL_MAP[pre]).toBeTruthy();
    }
    expect(hasCycle()).toBe(false);
    expect(TUTORIAL_LEVELS.some((level) => level.prerequisites.length === 0)).toBe(true);
  });

  it('每个关卡地图可构建, 且预置作物位置合法', () => {
    for (const level of TUTORIAL_LEVELS) {
      const world = createTutorialWorld(level);
      expect(world.map).toHaveLength(7);
      expect(world.map.every((row) => row.length === 7)).toBe(true);
      expect(world.drones).toHaveLength(1);
      expect(world.maxTurns).toBe(level.maxTurns);
      for (const plant of level.plants ?? []) {
        expect(world.map[plant.pos[1]][plant.pos[0]].crop?.type).toBe(plant.crop);
      }
    }
  });

  it('前置未完成时锁定, 全部完成后解锁', () => {
    const level = tutorialLevel('fertility-fertilize')!;
    expect(tutorialUnlocked(level, new Set())).toBe(false);
    expect(tutorialUnlocked(level, new Set(['fertility-sand']))).toBe(false);
    expect(tutorialUnlocked(level, new Set(['fertility-sand', 'energy-charge']))).toBe(true);
    // 盐碱化实验是必修关, 防风固沙依赖它
    expect(MAIN_TUTORIAL_LEVELS.some((l) => l.id === 'saline')).toBe(true);
    const windbreak = tutorialLevel('windbreak')!;
    expect(tutorialUnlocked(windbreak, new Set())).toBe(false);
    expect(tutorialUnlocked(windbreak, new Set(['fertility-sand', 'fertility-fertilize']))).toBe(
      false,
    );
    expect(tutorialUnlocked(windbreak, new Set(['saline']))).toBe(true);
  });

  it('下一个主线关卡跳过选修关', () => {
    expect(nextMainTutorialLevel('water-crop')?.id).toBe('fertility-sand');
    expect(
      nextMainTutorialLevel('water-crop', new Set(['fertility-sand', 'energy-charge']))?.id,
    ).toBe('fertility-fertilize');
    expect(nextMainTutorialLevel('final')).toBeNull();
    expect(MAIN_TUTORIAL_LEVELS.every((level) => !level.optional)).toBe(true);
  });
});

describe('教程目标判定', () => {
  it('移动关按最终位置判定', () => {
    const level = tutorialLevel('move')!;
    const world = createTutorialWorld(level);
    world.drones[0].position = [3, 1];
    const events: GameEvent[] = [{ type: 'snapshot', state: snapshotOf(world) }];
    expect(evaluateTutorialGoal(level, events).passed).toBe(true);
  });

  it('种植/收获/浇水/施肥/金钱可组合判定', () => {
    const level = tutorialLevel('final')!;
    const world = createTutorialWorld(level);
    world.players[0].money = 130;
    world.map[2][2].crop = null;
    const events: GameEvent[] = [
      ...Array.from({ length: 6 }, () => ({
        type: 'harvest' as const,
        drone: 0,
        pos: [0, 0] as [number, number],
        value: 5,
        stole: false,
      })),
      { type: 'water', drone: 0, pos: [0, 0] },
      { type: 'fertilize', drone: 0, pos: [0, 0] },
      { type: 'snapshot', state: snapshotOf(world) },
    ];
    expect(evaluateTutorialGoal(level, events).passed).toBe(true);
  });

  it('地块类型目标区分沙地/盐碱地', () => {
    const sandLevel = tutorialLevel('fertility-sand')!;
    const sandWorld = createTutorialWorld(sandLevel);
    sandWorld.map[3][3] = { type: TileType.Sand, crop: null };
    expect(
      evaluateTutorialGoal(sandLevel, [{ type: 'snapshot', state: snapshotOf(sandWorld) }]).passed,
    ).toBe(true);

    const saltLevel = tutorialLevel('saline')!;
    const saltWorld = createTutorialWorld(saltLevel);
    saltWorld.map[3][3] = { type: TileType.Salt, crop: null };
    expect(
      evaluateTutorialGoal(saltLevel, [{ type: 'snapshot', state: snapshotOf(saltWorld) }]).passed,
    ).toBe(true);
  });

  it('收获关初始草莓处于生长中, 成熟后才可收获', () => {
    const level = tutorialLevel('harvest')!;
    const world = createTutorialWorld(level);
    const crop = world.map[3][3].crop;
    expect(crop?.type).toBe(CropType.Strawberry);
    expect(crop?.state).toBe(CropState.Growing);
    expect(crop?.growthRemaining).toBe(5);
  });
});

describe('GameController 自定义世界', () => {
  it('worldFactory 优先于默认地图', async () => {
    const level = tutorialLevel('water-collect')!;
    const controller = new GameController({
      mode: 'single',
      players: [
        {
          name: '玩家',
          frame: 'normal',
          program: {
            runTurn: async () => ({ operation: null, durationMs: 0, logs: [] }),
            dispose: () => undefined,
          },
        },
      ],
      maxTurns: level.maxTurns,
      worldFactory: () => createTutorialWorld(level),
    });
    expect(controller.world.map[2][2].type).toBe(TileType.Water);
    expect(controller.world.turn).toBe(0);
    const events = await controller.step();
    expect(events.some((e) => e.type === 'snapshot')).toBe(true);
    controller.dispose();
  });
});

const SOLUTIONS: Record<string, (InternalOperation | null)[]> = {
  move: [
    { type: 'move', to: [3, 2] },
    { type: 'move', to: [3, 1] },
  ],
  plant: [{ type: 'plant', crop: CropType.Strawberry }],
  harvest: [null, null, null, null, null, { type: 'harvest' }],
  'water-collect': [{ type: 'move', to: [2, 2] }, { type: 'collectWater' }],
  'water-crop': [
    { type: 'move', to: [2, 2] },
    { type: 'collectWater' },
    { type: 'move', to: [3, 3] },
    { type: 'water' },
  ],
  'fertility-sand': [{ type: 'harvest' }],
  'energy-charge': [{ type: 'charge' }],
  'fertility-fertilize': [{ type: 'charge' }, { type: 'fertilize' }, { type: 'harvest' }],
  intensive: [
    { type: 'charge' },
    { type: 'plantRow', plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry] },
    null,
    null,
    null,
    null,
    { type: 'charge' },
    { type: 'harvestRow' },
  ],
  terrain: [{ type: 'charge' }, { type: 'changeTile', tileType: TileType.Water }],
  windbreak: [
    { type: 'move', to: [3, 2] },
    { type: 'plant', crop: CropType.Cactus },
    { type: 'move', to: [3, 3] },
    { type: 'move', to: [3, 4] },
    { type: 'plant', crop: CropType.Cactus },
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    { type: 'move', to: [3, 3] },
    { type: 'move', to: [3, 2] },
    { type: 'harvest' },
    { type: 'move', to: [3, 3] },
    { type: 'move', to: [3, 4] },
    { type: 'harvest' },
  ],
  saline: [{ type: 'harvest' }],
  final: [
    { type: 'charge' },
    { type: 'plantCol', plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry] },
    { type: 'charge' },
    { type: 'charge' },
    null,
    null,
    { type: 'harvestCol' },
    { type: 'plantCol', plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry] },
    { type: 'charge' },
    null,
    null,
    null,
    { type: 'harvestCol' },
    { type: 'plantCol', plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry] },
    { type: 'charge' },
    { type: 'charge' },
    null,
    null,
    { type: 'harvestCol' },
    { type: 'plantCol', plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry] },
    { type: 'charge' },
    null,
    null,
    null,
    { type: 'harvestCol' },
    { type: 'plantCol', plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry] },
    { type: 'charge' },
    { type: 'charge' },
    null,
    null,
    { type: 'harvestCol' },
    { type: 'plantCol', plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry] },
    { type: 'charge' },
    null,
    null,
    null,
    { type: 'harvestCol' },
    { type: 'plantCol', plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry] },
    { type: 'charge' },
    { type: 'charge' },
    null,
    null,
    { type: 'harvestCol' },
    { type: 'plantCol', plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry] },
    { type: 'charge' },
    null,
    null,
    null,
    { type: 'harvestCol' },
    null,
  ],
  lightspeed: [
    { type: 'charge' },
    { type: 'teleport', to: [0, 0] },
    { type: 'harvest' },
    { type: 'charge' },
    { type: 'charge' },
    { type: 'teleport', to: [6, 0] },
    { type: 'harvest' },
    { type: 'charge' },
    { type: 'charge' },
    { type: 'teleport', to: [0, 6] },
    { type: 'harvest' },
    { type: 'charge' },
    { type: 'teleport', to: [6, 6] },
    { type: 'harvest' },
    null,
  ],
};

async function runSolution(levelId: string): Promise<{ passed: boolean; details: string }> {
  const level = tutorialLevel(levelId)!;
  const ops = SOLUTIONS[levelId] ?? [];
  let idx = 0;
  const controller = new GameController({
    mode: 'single',
    players: [
      {
        name: '玩家',
        frame: 'normal',
        program: {
          runTurn: async () => ({ operation: ops[idx++] ?? null, durationMs: 1, logs: [] }),
          dispose: () => undefined,
        },
      },
    ],
    maxTurns: level.maxTurns,
    worldFactory: () => createTutorialWorld(level),
  });
  const events: GameEvent[] = [];
  while (!controller.over) events.push(...(await controller.step()));
  controller.dispose();
  const result = evaluateTutorialGoal(level, events);
  return {
    passed: result.passed,
    details: result.results.map((r) => `${r.passed ? 'OK' : 'FAIL'}:${r.label}`).join(' | '),
  };
}

describe('教程关卡可解性', () => {
  it('每个关卡都有可通关的参考操作序列', async () => {
    const failures: string[] = [];
    for (const level of TUTORIAL_LEVELS) {
      if (level.id === 'multithread') continue; // 多无人机, 使用下面的专用测试
      const result = await runSolution(level.id);
      if (!result.passed) failures.push(`${level.id}: ${result.details}`);
    }
    expect(failures).toEqual([]);
  });

  it('多线程关卡可用两架无人机完成', async () => {
    const level = tutorialLevel('multithread')!;
    const drone0: (InternalOperation | null)[] = [
      { type: 'newDrone', at: [0, 1] },
      { type: 'move', to: [4, 4] },
      { type: 'move', to: [5, 5] },
      { type: 'move', to: [6, 6] },
      { type: 'harvest' },
    ];
    const drone1: (InternalOperation | null)[] = [
      null,
      { type: 'move', to: [0, 0] },
      { type: 'harvest' },
      null,
      null,
    ];
    const controller = new GameController({
      mode: 'single',
      players: [
        {
          name: '玩家',
          frame: 'normal',
          program: {
            runTurn: async (droneId, view) => ({
              operation: (droneId === 0 ? drone0[view.turn - 1] : drone1[view.turn - 1]) ?? null,
              durationMs: 1,
              logs: [],
            }),
            dispose: () => undefined,
          },
        },
      ],
      maxTurns: level.maxTurns,
      worldFactory: () => createTutorialWorld(level),
    });
    const events: GameEvent[] = [];
    while (!controller.over) events.push(...(await controller.step()));
    controller.dispose();
    expect(controller.world.drones).toHaveLength(2);
    expect(evaluateTutorialGoal(level, events).passed).toBe(true);
  });
});
