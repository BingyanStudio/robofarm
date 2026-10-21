// 农业入门教程: 关卡定义、地图构建与目标判定。
// 关卡只使用现有引擎语义, 通过固定短回合 + 自定义世界实现渐进式教学。
// 进度由前端保存在 localStorage; 本文件保持纯数据/纯函数, 便于测试。
import { START_MONEY, INITIAL_TILE_FERTILITY } from './config';
import {
  CropState,
  CropType,
  GameEvent,
  Position,
  SnapshotState,
  Tile,
  TileType,
  WorldState,
} from './types';

export interface PrePlacedCrop {
  pos: Position;
  crop: CropType;
  state: CropState;
  /** Growing/Thirsty 时剩余生长回合; Grown 时忽略 */
  growthRemaining?: number;
  thirstsDone?: number;
}

export type TutorialGoal =
  | { type: 'reach'; pos: Position }
  | { type: 'plantCount'; min: number; crop?: CropType }
  | { type: 'harvestCount'; min: number }
  | { type: 'rowColPlantCount'; min: number; crop?: CropType }
  | { type: 'rowColHarvestCount'; min: number }
  | { type: 'collectWaterCount'; min: number }
  | { type: 'waterCount'; min: number }
  | { type: 'fertilizeCount'; min: number }
  | { type: 'chargeCount'; min: number }
  | { type: 'energyAtLeast'; min: number }
  | { type: 'tileType'; pos: Position; tileType: TileType }
  | { type: 'moneyAtLeast'; min: number }
  | { type: 'all'; goals: TutorialGoal[] };

export interface TutorialLevel {
  id: string;
  title: string;
  chapter: string;
  /** 关卡树中的列/行 (仅用于固定布局展示) */
  column: number;
  row: number;
  prerequisites: string[];
  optional?: boolean;
  maxTurns: number;
  /** 固定随机种子: 教程重试结果稳定, 便于调试与教学 */
  seed: number;
  /** 7x7 ASCII 地图: . 土地 ~ 水池 s 沙地 a 盐碱地 */
  map: string[];
  initial?: {
    position?: Position;
    money?: number;
    water?: number;
    energy?: number;
  };
  /** 指定坐标的初始肥力 (仅土地) */
  fertility?: Record<string, number>;
  plants?: PrePlacedCrop[];
  objective: string;
  newApis: string[];
  hints: string[];
  starterCode: string;
  goal: TutorialGoal;
}

const MAP_SIZE = 7;
const tileChars: Record<string, TileType> = {
  '.': TileType.Soil,
  '~': TileType.Water,
  s: TileType.Sand,
  a: TileType.Salt,
};

function makeTile(type: TileType, fertility?: number): Tile {
  return {
    type,
    crop: null,
    ...(type === TileType.Soil ? { fertility: fertility ?? INITIAL_TILE_FERTILITY } : {}),
  };
}

/** 按关卡定义创建世界 (教程/测试共用) */
export function createTutorialWorld(level: TutorialLevel): WorldState {
  const map: Tile[][] = level.map.map((row, y) => {
    if (row.length !== MAP_SIZE) {
      throw new Error(`教程关卡 ${level.id} 第 ${y + 1} 行长度不是 ${MAP_SIZE}`);
    }
    return [...row].map((ch, x) => {
      const type = tileChars[ch];
      if (!type) throw new Error(`教程关卡 ${level.id} 存在未知地图字符: ${ch}`);
      return makeTile(type, level.fertility?.[`${x},${y}`]);
    });
  });
  if (map.length !== MAP_SIZE) {
    throw new Error(`教程关卡 ${level.id} 地图必须是 ${MAP_SIZE}x${MAP_SIZE}`);
  }

  for (const p of level.plants ?? []) {
    const tile = map[p.pos[1]]?.[p.pos[0]];
    if (!tile) throw new Error(`教程关卡 ${level.id} 预种植位置越界: ${p.pos.join(',')}`);
    const state = p.state;
    tile.crop = {
      type: p.crop,
      state,
      growthRemaining: state === CropState.Grown ? 0 : (p.growthRemaining ?? 1),
      thirstAt: [],
      thirstsDone: p.thirstsDone ?? (state === CropState.Thirsty ? 1 : 0),
    };
  }

  const spawn = level.initial?.position ?? [3, 3];
  return {
    mode: 'single',
    map,
    drones: [{
      id: 0,
      player: 0,
      position: [spawn[0], spawn[1]],
      water: level.initial?.water ?? 0,
      energy: level.initial?.energy ?? 0,
      bounty: 0,
      interceptTarget: null,
      interceptZone: null,
    }],
    players: [{ id: 0, money: level.initial?.money ?? START_MONEY, alive: true }],
    turn: 0,
    maxTurns: level.maxTurns,
    rngSeed: level.seed,
  };
}

const openMap = Array.from({ length: MAP_SIZE }, () => '.......');

export const TUTORIAL_LEVELS: TutorialLevel[] = [
  {
    id: 'move',
    title: '起飞',
    chapter: '基础操作',
    column: 0,
    row: 1,
    prerequisites: [],
    maxTurns: 2,
    seed: 1001,
    map: [
      '.......',
      '...s...',
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
    ],
    objective: '把无人机从 (3,3) 移动到 (3,1) 的沙地上。',
    newApis: ['getSelf()', 'return new Move([x, y])'],
    hints: [
      '每回合 run() 只能返回一个操作, 所以向上走两格需要两个回合。',
      'getSelf().position 可以取得当前坐标, 例如 [3, 3]。',
      '返回 new Move([3, 2]) 可以向上移动一格。',
    ],
    starterCode: `/**
 * run() 每回合执行一次: 引擎会在每个回合调用它,
 * 并根据这次的返回值执行无人机操作。
 * 本关需要连续两个回合分别向上移动一格。
 */
function run(droneId: number): DroneOperation | null {
  const self = getSelf();

  // TODO: 让无人机每次向上移动一格, 直到到达 (3, 1)

  return null;
}
`,
    goal: { type: 'reach', pos: [3, 1] },
  },
  {
    id: 'plant',
    title: '第一颗种子',
    chapter: '基础操作',
    column: 1,
    row: 1,
    prerequisites: ['move'],
    maxTurns: 1,
    seed: 1002,
    map: openMap,
    objective: '在无人机脚下的土地上种下一颗草莓。',
    newApis: ['return new Plant(crop)'],
    hints: [
      '无人机当前位于 (3, 3), 脚下就是土地。',
      '草莓不需要花钱: new Plant("strawberry")。',
      '种植后作物会在接下来的回合逐渐长大。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  // TODO: 在脚下种下草莓

  return null;
}
`,
    goal: { type: 'plantCount', min: 1, crop: CropType.Strawberry },
  },
  {
    id: 'harvest',
    title: '收获时节',
    chapter: '基础操作',
    column: 2,
    row: 1,
    prerequisites: ['plant'],
    maxTurns: 6,
    seed: 1003,
    map: openMap,
    // 初始生长进度为 0 (草莓需要 5 个生长回合成熟), 用于教学"成熟后才能收获"。
    plants: [{ pos: [3, 3], crop: CropType.Strawberry, state: CropState.Growing, growthRemaining: 5 }],
    objective: '等待脚下草莓成熟, 然后收获它。',
    newApis: ['getCrop(pos)', 'return new Harvest()'],
    hints: [
      '成熟作物在 getCrop() 中的 state 是 "grown"。',
      '返回 new Harvest() 收获脚下作物。',
      'new Harvest() 没有传参, 收获脚下地块。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  const self = getSelf();
  const crop = getCrop(self.position);

  // 推荐先通过 getCrop(pos).state 判断是否能收获, 再返回 new Harvest()
  // TODO: 如果脚下作物已经成熟, 就收获它

  return null;
}
`,
    goal: { type: 'harvestCount', min: 1 },
  },
  {
    id: 'water-collect',
    title: '打水',
    chapter: '水与灌溉',
    column: 3,
    row: 0,
    prerequisites: ['harvest'],
    maxTurns: 2,
    seed: 1004,
    map: [
      '.......',
      '.......',
      '..~....',
      '.......',
      '.......',
      '.......',
      '.......',
    ],
    objective: '移动到 (2,2) 的水池并取水。',
    newApis: ['return new CollectWater()', 'getTile(pos).type'],
    hints: [
      '水池在 (2, 2), 从 (3, 3) 斜向移动一格即可到达。',
      '先 new Move([2, 2]), 下一回合再 new CollectWater()。',
      '取水后无人机最多携带 5 格水。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  const self = getSelf();

  // TODO: 移动到水池 (2, 2) 并取水

  return null;
}
`,
    goal: { type: 'collectWaterCount', min: 1 },
  },
  {
    id: 'water-crop',
    title: '及时灌溉',
    chapter: '水与灌溉',
    column: 4,
    row: 0,
    prerequisites: ['water-collect'],
    maxTurns: 6,
    seed: 1005,
    map: [
      '.......',
      '.......',
      '..~....',
      '.......',
      '.......',
      '.......',
      '.......',
    ],
    plants: [{
      pos: [3, 3],
      crop: CropType.Wheat,
      state: CropState.Thirsty,
      growthRemaining: 20,
      thirstsDone: 1,
    }],
    objective: '给脚下缺水的小麦浇一次水, 让它恢复生长。',
    newApis: ['getCrop(pos).state', 'return new Water()'],
    hints: [
      '小麦当前是 thirsty 状态, 生长已经暂停。',
      '先去 (2, 2) 取水, 再回到 (3, 3)。',
      '站在缺水作物上返回 new Water()。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  const self = getSelf();
  const crop = getCrop(self.position);

  // TODO: 取水后回到小麦所在位置并浇水

  return null;
}
`,
    goal: { type: 'waterCount', min: 1 },
  },
  {
    id: 'fertility-sand',
    title: '过度耕作',
    chapter: '土地与肥力',
    column: 3,
    row: 1,
    prerequisites: ['harvest'],
    maxTurns: 5,
    seed: 1006,
    map: openMap,
    fertility: { '3,3': 2 },
    plants: [{ pos: [3, 3], crop: CropType.Pumpkin, state: CropState.Grown }],
    objective: '收获脚下的南瓜, 观察土地肥力耗尽后会发生什么。',
    newApis: ['getTile(pos).fertility', '作物 fertilityCost'],
    hints: [
      '南瓜收获会消耗 3 点土地肥力。',
      '这块土地只有 2 点肥力, 收获后肥力会变成负数。',
      '肥力 < 0 时土地会沙漠化, 变为沙地。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  // TODO: 收获脚下的南瓜

  return null;
}
`,
    goal: { type: 'tileType', pos: [3, 3], tileType: TileType.Sand },
  },
  {
    id: 'energy-charge',
    title: '能量储备',
    chapter: '无人机能量',
    column: 3,
    row: 2,
    prerequisites: ['harvest'],
    maxTurns: 1,
    seed: 1007,
    map: openMap,
    objective: '把无人机的能量从 0 补充到至少 5。',
    newApis: ['getSelf().energy', 'return new Charge()'],
    hints: [
      '能量上限是 10, 初始为 0。',
      'new Charge() 原地补充 5 点能量。',
      '很多强力操作都需要消耗能量。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  // TODO: 为无人机充能

  return null;
}
`,
    goal: { type: 'energyAtLeast', min: 5 },
  },
  {
    id: 'fertility-fertilize',
    title: '施肥保墒',
    chapter: '土地与肥力',
    column: 4,
    row: 1,
    prerequisites: ['fertility-sand', 'energy-charge'],
    maxTurns: 3,
    seed: 1008,
    map: openMap,
    fertility: { '3,3': 2 },
    plants: [{ pos: [3, 3], crop: CropType.Pumpkin, state: CropState.Grown }],
    objective: '先充能并施肥, 再收获南瓜, 让土地保持为土地而不是沙地。',
    newApis: ['return new Fertilize()', '施肥消耗 3 点能量'],
    hints: [
      '能量为 0 时不能施肥, 先用 new Charge() 充能。',
      '施肥让脚下土地肥力 +3: 2 -> 5。',
      '再收获南瓜消耗 3 点肥力, 最终仍有 2 点, 土地不会沙漠化。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  const self = getSelf();

  // TODO: 依次充能、施肥、收获

  return null;
}
`,
    goal: {
      type: 'all',
      goals: [
        { type: 'harvestCount', min: 1 },
        { type: 'tileType', pos: [3, 3], tileType: TileType.Soil },
      ],
    },
  },
  {
    id: 'saline',
    title: '盐碱化实验',
    chapter: '土地与肥力',
    column: 5,
    row: 1,
    prerequisites: ['fertility-fertilize'],
    maxTurns: 5,
    seed: 1012,
    map: openMap,
    fertility: { '3,3': 10 },
    plants: [{ pos: [3, 3], crop: CropType.MilkVetch, state: CropState.Grown }],
    objective: '在肥力已满的土地上收获一株紫云英, 观察土地变化。',
    newApis: ['return new Harvest()', 'getTile(pos).fertility'],
    hints: [
      '这块土地的肥力是 10, 已经到达上限。',
      '紫云英是绿肥: 收获时恢复 4 点肥力, 而不是消耗肥力。',
      '肥力变为 14, 超过上限后土地会盐碱化。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  // TODO: 收获脚下的紫云英, 观察土地变化

  return null;
}
`,
    goal: { type: 'tileType', pos: [3, 3], tileType: TileType.Salt },
  },
  {
    id: 'intensive',
    title: '集约农业',
    chapter: '无人机能量',
    column: 4,
    row: 2,
    prerequisites: ['energy-charge'],
    maxTurns: 8,
    seed: 1009,
    map: openMap,
    objective: '用行或列操作种植 3 株草莓, 成熟后再用行或列操作全部收获。',
    newApis: ['return new PlantRow([...])', 'return new HarvestRow()', 'return new PlantCol([...])', 'return new HarvestCol()'],
    hints: [
      '范围种植消耗 3 点能量, 先用 new Charge() 充能。',
      '站在 (3, 3), 用 new PlantRow(["strawberry", "strawberry", "strawberry"]) 一次种下 3 株。',
      '草莓约 5 回合成熟; 成熟后再充能, 用 HarvestRow() 或 HarvestCol() 一次收获。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  const self = getSelf();

  // TODO: 用行/列操作种植 3 株草莓; 成熟后再用行/列操作收获

  return null;
}
`,
    goal: {
      type: 'all',
      goals: [
        { type: 'rowColPlantCount', min: 3, crop: CropType.Strawberry },
        { type: 'rowColHarvestCount', min: 3 },
      ],
    },
  },
  {
    id: 'terrain',
    title: '地形改造',
    chapter: '无人机能量',
    column: 4,
    row: 3,
    prerequisites: ['energy-charge'],
    maxTurns: 2,
    seed: 1014,
    map: [
      '.......',
      '.......',
      '.......',
      '..~....',
      '.......',
      '.......',
      '.......',
    ],
    objective: '先充能, 再把脚下的土地改造为水池。',
    newApis: ['return new Charge()', 'return new ChangeTile("water")', 'getTile(pos).type'],
    hints: [
      'ChangeTile 消耗 3 点能量, 而无人机的初始能量为 0。',
      'ChangeTile 要求上下左右至少有一个与目标类型相同的地块; 左侧 (2,3) 就是水池。',
      '先返回 new Charge(), 下一回合再返回 new ChangeTile("water")。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  // TODO: 先充能, 再把脚下土地改为水池

  return null;
}
`,
    goal: {
      type: 'all',
      goals: [
        { type: 'chargeCount', min: 1 },
        { type: 'tileType', pos: [3, 3], tileType: TileType.Water },
      ],
    },
  },
  {
    id: 'windbreak',
    title: '防风固沙',
    chapter: '土地与肥力',
    column: 6,
    row: 1,
    prerequisites: ['saline'],
    maxTurns: 24,
    seed: 1015,
    map: [
      '.......',
      '.......',
      '...s...',
      '.......',
      '...a...',
      '.......',
      '.......',
    ],
    initial: { money: 200 },
    objective: '在沙地和盐碱地上各种一株仙人掌, 成熟后收获, 让两块地都恢复为土地。',
    newApis: ['return new Plant("cactus")', 'return new Harvest()', 'getTile(pos).type'],
    hints: [
      '仙人掌只能种在沙地或盐碱地, 初始金钱足够种两株。',
      '仙人掌固定约 15 回合成熟, 且不需要浇水。',
      '成熟后分别站到两块地上收获, 仙人掌会把脚下地块变为土地。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  const self = getSelf();

  // TODO: 在沙地和盐碱地上种仙人掌, 成熟后收获, 把两块地恢复为土地

  return null;
}
`,
    goal: {
      type: 'all',
      goals: [
        { type: 'harvestCount', min: 2 },
        { type: 'tileType', pos: [3, 2], tileType: TileType.Soil },
        { type: 'tileType', pos: [3, 4], tileType: TileType.Soil },
      ],
    },
  },
  {
    id: 'final',
    title: '合格性测试',
    chapter: '综合经营',
    column: 7,
    row: 1,
    prerequisites: ['water-crop', 'windbreak', 'intensive'],
    maxTurns: 50,
    seed: 1013,
    map: [
      '.......',
      '.......',
      '.......',
      '..~.~..',
      '.......',
      '.......',
      '.......',
    ],
    initial: { money: 0, water: 0, energy: 0 },
    objective: '在 50 回合内赚取 100 金币。',
    newApis: ['return new Charge()', 'return new PlantCol([...])', 'return new HarvestCol()'],
    hints: [
      '草莓免费, 适合从零开始积累资金。',
      '出生点左右各有一格水; 站在 (3, 3) 使用列操作可以避开水池。',
      '范围种植/收获能显著提高效率, 注意用 Charge 补充能量。',
      '50 回合内让最终金钱达到 100 即可通过。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  const self = getSelf();

  // TODO: 在 50 回合内赚取 100 金币

  return null;
}
`,
    goal: { type: 'moneyAtLeast', min: 100 },
  },
  {
    id: 'lightspeed',
    title: '超越光速',
    chapter: '进阶挑战',
    column: 8,
    row: 0,
    prerequisites: ['final'],
    optional: true,
    maxTurns: 15,
    seed: 1016,
    map: openMap,
    initial: { energy: 0, money: 0 },
    plants: [
      { pos: [0, 0], crop: CropType.Strawberry, state: CropState.Grown },
      { pos: [6, 0], crop: CropType.Strawberry, state: CropState.Grown },
      { pos: [0, 6], crop: CropType.Strawberry, state: CropState.Grown },
      { pos: [6, 6], crop: CropType.Strawberry, state: CropState.Grown },
    ],
    objective: '在 15 回合内收获地图四个角落的全部 4 株成熟草莓。',
    newApis: ['return new Teleport([x, y])', 'return new Charge()', 'return new Harvest()'],
    hints: [
      '传送消耗 ceil(欧氏距离) 点能量, 从中心到任意角落约需 5 点。',
      '能量上限是 10; 在相邻角落之间传送距离为 6, 可以先充能两次。',
      '规划好四角顺序, 每次传送后站在草莓上收获即可。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  const self = getSelf();

  // TODO: 充能, 传送到四个角落并收获草莓

  return null;
}
`,
    goal: { type: 'harvestCount', min: 4 },
  },
  {
    id: 'multithread',
    title: '多线程',
    chapter: '进阶挑战',
    column: 8,
    row: 2,
    prerequisites: ['final'],
    optional: true,
    maxTurns: 5,
    seed: 1017,
    map: openMap,
    initial: { position: [3, 3], money: 4000, energy: 0 },
    plants: [
      { pos: [0, 0], crop: CropType.Strawberry, state: CropState.Grown },
      { pos: [6, 6], crop: CropType.Strawberry, state: CropState.Grown },
    ],
    objective: '在 5 回合内收获左上角和右下角的两株草莓。',
    newApis: ['return new NewDrone([x, y])', 'return new Harvest()', 'getSelf()'],
    hints: [
      'NewDrone 消耗 4000 金钱, 在指定位置部署第二架无人机。',
      '新无人机会在下一回合开始执行 run(droneId), 可以用 droneId 区分两架无人机。',
      '让新无人机去左上角收获, 初始无人机向右下移动并在最后一回合收获。',
    ],
    starterCode: `function run(droneId: number): DroneOperation | null {
  const self = getSelf();

  // TODO: 部署第二架无人机, 分头收获左上角和右下角的草莓

  return null;
}
`,
    goal: { type: 'harvestCount', min: 2 },
  },
];

export const TUTORIAL_LEVEL_MAP: Record<string, TutorialLevel> = Object.fromEntries(
  TUTORIAL_LEVELS.map((level) => [level.id, level])
);

export const MAIN_TUTORIAL_LEVELS = TUTORIAL_LEVELS.filter((level) => !level.optional);

export function tutorialLevel(id: string | null | undefined): TutorialLevel | null {
  return id ? (TUTORIAL_LEVEL_MAP[id] ?? null) : null;
}

/** 前置关卡是否全部完成 */
export function tutorialUnlocked(level: TutorialLevel, completed: ReadonlySet<string>): boolean {
  return level.prerequisites.every((id) => completed.has(id));
}

/** 下一个尚未完成的主线关卡 (按定义顺序; 不包含选修) */
export function nextMainTutorialLevel(
  id: string,
  completed: ReadonlySet<string> = new Set()
): TutorialLevel | null {
  const idx = MAIN_TUTORIAL_LEVELS.findIndex((level) => level.id === id);
  if (idx < 0) return null;
  return MAIN_TUTORIAL_LEVELS.slice(idx + 1).find((level) => !completed.has(level.id)) ?? null;
}

function countEvents(events: GameEvent[], type: 'plant' | 'harvest' | 'collect-water' | 'water' | 'fertilize', crop?: CropType): number {
  let count = 0;
  for (const e of events) {
    if (e.type !== type) continue;
    if (crop && e.type === 'plant' && e.crop !== crop) continue;
    count++;
  }
  return count;
}

function samePos(a: Position, b: Position): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function finalSnapshotOf(events: GameEvent[]): SnapshotState | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === 'snapshot') return e.state;
  }
  return null;
}

function goalLabel(goal: TutorialGoal): string {
  switch (goal.type) {
    case 'reach':
      return `移动到 (${goal.pos[0]}, ${goal.pos[1]})`;
    case 'plantCount':
      return goal.crop ? `种植至少 ${goal.min} 株该作物` : `种植至少 ${goal.min} 次`;
    case 'harvestCount':
      return `收获至少 ${goal.min} 次`;
    case 'rowColPlantCount':
      return `用行/列操作种植至少 ${goal.min} 株${goal.crop ? '目标作物' : '作物'}`;
    case 'rowColHarvestCount':
      return `用行/列操作收获至少 ${goal.min} 株作物`;
    case 'collectWaterCount':
      return `取水至少 ${goal.min} 次`;
    case 'waterCount':
      return `浇水至少 ${goal.min} 次`;
    case 'fertilizeCount':
      return `施肥至少 ${goal.min} 次`;
    case 'chargeCount':
      return `充能至少 ${goal.min} 次`;
    case 'energyAtLeast':
      return `能量达到 ${goal.min}`;
    case 'tileType':
      return `(${goal.pos[0]}, ${goal.pos[1]}) 变为${tileName(goal.tileType)}`;
    case 'moneyAtLeast':
      return `最终金钱达到 ${goal.min}`;
    case 'all':
      return '完成全部目标';
  }
}

function tileName(type: TileType): string {
  if (type === TileType.Soil) return '土地';
  if (type === TileType.Water) return '水池';
  if (type === TileType.Sand) return '沙地';
  return '盐碱地';
}

function checkGoal(goal: TutorialGoal, events: GameEvent[], snapshot: SnapshotState | null): boolean {
  switch (goal.type) {
    case 'reach': {
      const drone = snapshot?.drones[0];
      return !!drone && samePos(drone.position, goal.pos);
    }
    case 'plantCount':
      return countEvents(events, 'plant', goal.crop) >= goal.min;
    case 'harvestCount':
      return countEvents(events, 'harvest') >= goal.min;
    case 'rowColPlantCount':
      return events.filter((e) => e.type === 'plant' && e.via && (!goal.crop || e.crop === goal.crop)).length >= goal.min;
    case 'rowColHarvestCount':
      return events.filter((e) => e.type === 'harvest' && e.via).length >= goal.min;
    case 'collectWaterCount':
      return countEvents(events, 'collect-water') >= goal.min;
    case 'waterCount':
      return countEvents(events, 'water') >= goal.min;
    case 'fertilizeCount':
      return countEvents(events, 'fertilize') >= goal.min;
    case 'chargeCount':
      return events.filter((e) => e.type === 'charge').length >= goal.min;
    case 'energyAtLeast':
      return (snapshot?.drones[0]?.energy ?? 0) >= goal.min;
    case 'tileType':
      return snapshot?.map[goal.pos[1]]?.[goal.pos[0]]?.type === goal.tileType;
    case 'moneyAtLeast':
      return (snapshot?.players[0]?.money ?? 0) >= goal.min;
    case 'all':
      return goal.goals.every((g) => checkGoal(g, events, snapshot));
  }
}

export interface TutorialGoalResult {
  passed: boolean;
  label: string;
}

/** 判定教程目标; 返回总结果与各子目标结果 (用于失败弹窗展示) */
export function evaluateTutorialGoal(
  level: TutorialLevel,
  events: GameEvent[]
): { passed: boolean; results: TutorialGoalResult[] } {
  const snapshot = finalSnapshotOf(events);
  const goals = level.goal.type === 'all' ? level.goal.goals : [level.goal];
  const results = goals.map((goal) => ({ passed: checkGoal(goal, events, snapshot), label: goalLabel(goal) }));
  return { passed: results.every((r) => r.passed), results };
}
