// 完整手册中嵌入的小型示例场景: 用真实 GameController/引擎确定性模拟,
// 前端手册页只需循环播放产出的事件流, 不另写一套动画规则。
import { GameController } from './game-controller';
import { INITIAL_TILE_FERTILITY, START_MONEY } from './config';
import {
  CropState,
  CropType,
  DroneState,
  GameEvent,
  GameMode,
  InternalOperation,
  PlayerState,
  Position,
  SnapshotState,
  Tile,
  TileType,
  WorldState,
} from './types';
import { snapshotOf } from './view';

export interface DocSceneCrop {
  pos: Position;
  type: CropType;
  state: CropState;
  growthRemaining?: number;
  thirstAt?: number[];
  thirstsDone?: number;
  /** 香菇: 成熟后剩余扩散次数 */
  spreadLeft?: number;
}

export interface DocSceneDrone {
  player: number;
  pos: Position;
  water?: number;
  energy?: number;
  bounty?: number;
}

export interface DocSceneWorldSpec {
  mode: GameMode;
  /** ASCII 小地图: . 土地 ~ 水池 s 沙地 a 盐碱地 */
  map: string[];
  drones: DocSceneDrone[];
  money?: number[];
  crops?: DocSceneCrop[];
  /** 指定坐标初始肥力 (仅土地): "x,y": fertility */
  fertility?: Record<string, number>;
  seed?: number;
}

export interface DocSceneSnippet {
  /** 展示在场景右侧的示例代码 */
  code: string;
  /** 高亮行号 (1-based) */
  highlightLines: number[];
}

export interface DocScene {
  id: string;
  title: string;
  /** 场景说明 (展示在画布下方) */
  caption: string;
  /** 默认示例代码与高亮行号 (缺省表示该场景不展示右侧代码框, 如作物演示) */
  code?: string;
  highlightLines?: number[];
  /** 同一场景被多个文档条目共用时, 可按文档条目覆盖代码/高亮 */
  docSnippets?: Record<string, Partial<DocSceneSnippet>>;
  /** 关联的文档条目 id (用于测试/反查) */
  docIds: string[];
  maxTurns: number;
  world: DocSceneWorldSpec;
  /**
   * 每回合脚本操作: scripts[turn][player][droneIndex] = 操作。
   * 缺省/null 表示本回合不操作。
   */
  scripts?: Record<number, Record<number, (InternalOperation | null)[]>>;
}

const TILE_CHARS: Record<string, TileType> = {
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

function buildWorld(scene: DocScene): WorldState {
  const spec = scene.world;
  const width = spec.map[0]?.length ?? 0;
  const map: Tile[][] = spec.map.map((row, y) => {
    if (row.length !== width) throw new Error(`场景 ${scene.id} 第 ${y + 1} 行长度不一致`);
    return [...row].map((ch, x) => {
      const type = TILE_CHARS[ch];
      if (!type) throw new Error(`场景 ${scene.id} 存在未知地图字符: ${ch}`);
      return makeTile(type, spec.fertility?.[`${x},${y}`]);
    });
  });
  for (const c of spec.crops ?? []) {
    const tile = map[c.pos[1]]?.[c.pos[0]];
    if (!tile) throw new Error(`场景 ${scene.id} 预置作物越界`);
    const grown = c.state === CropState.Grown;
    tile.crop = {
      type: c.type,
      state: c.state,
      growthRemaining: grown ? 0 : (c.growthRemaining ?? 1),
      thirstAt: c.thirstAt ?? [],
      thirstsDone: c.thirstsDone ?? (c.state === CropState.Thirsty ? 1 : 0),
      ...(c.spreadLeft !== undefined ? { spreadLeft: c.spreadLeft } : {}),
    };
  }
  const drones: DroneState[] = spec.drones.map((d, i) => ({
    id: i,
    player: d.player,
    position: [d.pos[0], d.pos[1]],
    water: d.water ?? 0,
    energy: d.energy ?? 0,
    bounty: d.bounty ?? 0,
    interceptTarget: null,
    interceptZone: null,
  }));
  const playerCount = spec.mode === 'combat' ? 2 : 1;
  const players: PlayerState[] = Array.from({ length: playerCount }, (_, i) => ({
    id: i,
    money: spec.money?.[i] ?? START_MONEY,
    alive: true,
  }));
  return {
    mode: spec.mode,
    map,
    drones,
    players,
    turn: 0,
    maxTurns: scene.maxTurns,
    rngSeed: spec.seed ?? 1,
  };
}

/** 模拟产出: 初始快照 + 每回合事件流 (供手册场景播放器循环播放) */
export interface SimulatedDocScene {
  scene: DocScene;
  initial: SnapshotState;
  turns: GameEvent[][];
}

export async function simulateDocScene(scene: DocScene): Promise<SimulatedDocScene> {
  const playerCount = scene.world.mode === 'combat' ? 2 : 1;
  const controller = new GameController({
    mode: scene.world.mode,
    players: Array.from({ length: playerCount }, (_, pi) => ({
      name: pi === 0 ? '你' : '对手',
      frame: scene.world.mode === 'combat' && pi === 1 ? 'mirror' : 'normal',
      program: {
        async runTurn(droneId, view) {
          const op = scene.scripts?.[view.turn]?.[pi]?.[droneId] ?? null;
          return { operation: op, durationMs: 0, logs: [] };
        },
        dispose: () => undefined,
      },
    })),
    maxTurns: scene.maxTurns,
    seed: scene.world.seed ?? 1,
    worldFactory: () => buildWorld(scene),
  });
  const initial = snapshotOf(controller.world);
  const turns: GameEvent[][] = [];
  while (!controller.over) turns.push(await controller.step());
  return { scene, initial, turns };
}

export const DOC_SCENES: DocScene[] = [
  {
    id: 'move',
    title: 'Move: 逐格移动',
    caption: '无人机每回合向相邻格移动一次，回合结束时结算位置。',
    docIds: ['doc-Move'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.position[0] < 2) {
    const nextX = self.position[0] + 1;
    return new Move([nextX, 1]);
  }
  return null;
}`,
    highlightLines: [5],
    maxTurns: 2,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 1] }],
    },
    scripts: {
      1: { 0: [{ type: 'move', to: [1, 1] }] },
      2: { 0: [{ type: 'move', to: [2, 1] }] },
    },
  },
  {
    id: 'teleport',
    title: 'Teleport: 充能、就位并瞬移',
    caption: '第 1 回合 Charge；第 2 回合移动到 (1,1)；第 3 回合消耗 2 能量瞬移到 (2,2)。',
    docIds: ['doc-Teleport'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 2) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new Teleport([2, 2]);
}`,
    highlightLines: [9],
    maxTurns: 3,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], energy: 0 }],
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'move', to: [1, 1] }] },
      3: { 0: [{ type: 'teleport', to: [2, 2] }] },
    },
  },
  {
    id: 'plant-harvest',
    title: 'Plant → Harvest: 草莓生长周期',
    caption: '第 1 回合种下草莓，经过 5 个生长周期后成熟，第 6 回合收获获得 5 金钱。',
    docIds: ['doc-Plant', 'doc-Harvest'],
    code: `function run(droneId: number) {
  const self = getSelf();
  const crop = getCrop(self.position);
  if (crop?.state === 'grown') {
    return new Harvest();
  }
  if (!crop) {
    return new Plant('strawberry');
  }
  return null;
}`,
    highlightLines: [8],
    docSnippets: {
      'doc-Harvest': { highlightLines: [5] },
    },
    maxTurns: 6,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [1, 1] }],
    },
    scripts: {
      1: { 0: [{ type: 'plant', crop: CropType.Strawberry }] },
      6: { 0: [{ type: 'harvest' }] },
    },
  },
  {
    id: 'charge',
    title: 'Charge: 移动到中心并充能',
    caption: '第 1 回合移动到 (1,1)，第 2 回合原地充能获得 5 点能量 (上限 10)。',
    docIds: ['doc-Charge'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new Charge();
}`,
    highlightLines: [6],
    maxTurns: 2,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], energy: 0 }],
    },
    scripts: {
      1: { 0: [{ type: 'move', to: [1, 1] }] },
      2: { 0: [{ type: 'charge' }] },
    },
  },
  {
    id: 'water-cycle',
    title: 'CollectWater → Water: 取水与浇水',
    caption: '水池位于小麦左侧 (0,1)，小麦在中心 (1,1)。先取水，再移动到小麦上浇水。',
    docIds: ['doc-CollectWater', 'doc-Water', 'rule:灌溉'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.water === 0) {
    return new CollectWater();
  }
  if (self.position[0] === 0) {
    return new Move([1, 1]);
  }
  if (getCrop(self.position)?.state === 'thirsty') {
    return new Water();
  }
  return null;
}`,
    highlightLines: [4],
    docSnippets: {
      'doc-Water': { highlightLines: [10] },
    },
    maxTurns: 4,
    world: {
      mode: 'single',
      map: ['...', '~..', '...'],
      drones: [{ player: 0, pos: [0, 1] }],
      crops: [{ pos: [1, 1], type: CropType.Wheat, state: CropState.Thirsty, growthRemaining: 2 }],
    },
    scripts: {
      1: { 0: [{ type: 'collectWater' }] },
      2: { 0: [{ type: 'move', to: [1, 1] }] },
      3: { 0: [{ type: 'water' }] },
    },
  },
  {
    id: 'water-row',
    title: 'WaterRow: 充能、就位并浇灌整行',
    caption: '先在 (0,0) 充能，再移动到中心 (1,1)，最后消耗 3 能量给行内 3 格浇水。',
    docIds: ['doc-WaterRow'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 3) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new WaterRow();
}`,
    highlightLines: [9],
    maxTurns: 3,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], water: 5, energy: 0 }],
      crops: [
        { pos: [0, 1], type: CropType.Wheat, state: CropState.Thirsty, growthRemaining: 2 },
        { pos: [1, 1], type: CropType.Wheat, state: CropState.Thirsty, growthRemaining: 2 },
        { pos: [2, 1], type: CropType.Wheat, state: CropState.Thirsty, growthRemaining: 2 },
      ],
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'move', to: [1, 1] }] },
      3: { 0: [{ type: 'waterRow' }] },
    },
  },
  {
    id: 'water-col',
    title: 'WaterCol: 充能、就位并浇灌整列',
    caption: '先在 (0,0) 充能，再移动到中心 (1,1)，最后消耗 3 能量给列内 3 格浇水。',
    docIds: ['doc-WaterCol'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 3) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new WaterCol();
}`,
    highlightLines: [9],
    maxTurns: 3,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], water: 5, energy: 0 }],
      crops: [
        { pos: [1, 0], type: CropType.Wheat, state: CropState.Thirsty, growthRemaining: 2 },
        { pos: [1, 1], type: CropType.Wheat, state: CropState.Thirsty, growthRemaining: 2 },
        { pos: [1, 2], type: CropType.Wheat, state: CropState.Thirsty, growthRemaining: 2 },
      ],
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'move', to: [1, 1] }] },
      3: { 0: [{ type: 'waterCol' }] },
    },
  },
  {
    id: 'plant-row',
    title: 'PlantRow: 充能、就位并种植整行',
    caption: '先在 (0,0) 充能，再移动到中心 (1,1)，最后消耗 3 能量按顺序种下 3 株草莓。',
    docIds: ['doc-PlantRow'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 3) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  const crops = [
    'strawberry',
    'strawberry',
    'strawberry',
  ];
  return new PlantRow(crops);
}`,
    highlightLines: [14],
    maxTurns: 3,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], energy: 0 }],
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'move', to: [1, 1] }] },
      3: {
        0: [
          {
            type: 'plantRow',
            plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry],
          },
        ],
      },
    },
  },
  {
    id: 'plant-col',
    title: 'PlantCol: 充能、就位并种植整列',
    caption: '先在 (0,0) 充能，再移动到中心 (1,1)，最后消耗 3 能量按顺序种下 3 株草莓。',
    docIds: ['doc-PlantCol'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 3) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  const crops = [
    'strawberry',
    'strawberry',
    'strawberry',
  ];
  return new PlantCol(crops);
}`,
    highlightLines: [14],
    maxTurns: 3,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], energy: 0 }],
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'move', to: [1, 1] }] },
      3: {
        0: [
          {
            type: 'plantCol',
            plants: [CropType.Strawberry, CropType.Strawberry, CropType.Strawberry],
          },
        ],
      },
    },
  },
  {
    id: 'harvest-row',
    title: 'HarvestRow: 充能、就位并收割整行',
    caption: '先在 (0,0) 充能，再移动到中心 (1,1)，最后消耗 4 能量收割行内 3 格成熟作物。',
    docIds: ['doc-HarvestRow', 'rule:能量'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 4) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new HarvestRow();
}`,
    highlightLines: [9],
    maxTurns: 3,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], energy: 0 }],
      crops: [
        { pos: [0, 1], type: CropType.Strawberry, state: CropState.Grown },
        { pos: [1, 1], type: CropType.Strawberry, state: CropState.Grown },
        { pos: [2, 1], type: CropType.Strawberry, state: CropState.Grown },
      ],
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'move', to: [1, 1] }] },
      3: { 0: [{ type: 'harvestRow' }] },
    },
  },
  {
    id: 'harvest-col',
    title: 'HarvestCol: 充能、就位并收割整列',
    caption: '先在 (0,0) 充能，再移动到中心 (1,1)，最后消耗 4 能量收割列内 3 格成熟作物。',
    docIds: ['doc-HarvestCol'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 4) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new HarvestCol();
}`,
    highlightLines: [9],
    maxTurns: 3,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], energy: 0 }],
      crops: [
        { pos: [1, 0], type: CropType.Strawberry, state: CropState.Grown },
        { pos: [1, 1], type: CropType.Strawberry, state: CropState.Grown },
        { pos: [1, 2], type: CropType.Strawberry, state: CropState.Grown },
      ],
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'move', to: [1, 1] }] },
      3: { 0: [{ type: 'harvestCol' }] },
    },
  },
  {
    id: 'clear',
    title: 'Clear: 移动到作物上并铲除',
    caption: '第 1 回合移动到中心 (1,1) 的作物上，第 2 回合将其清除。',
    docIds: ['doc-Clear'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new Clear();
}`,
    highlightLines: [6],
    maxTurns: 2,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0] }],
      crops: [
        { pos: [1, 1], type: CropType.Strawberry, state: CropState.Growing, growthRemaining: 3 },
      ],
    },
    scripts: {
      1: { 0: [{ type: 'move', to: [1, 1] }] },
      2: { 0: [{ type: 'clear' }] },
    },
  },
  {
    id: 'intercept',
    title: 'Intercept: 移动到拦截位并拦截',
    caption: '第 1 回合移动到释放位置；第 2 回合在本地坐标 (1,1) 拦截停在绝对坐标 (2,1) 的偷菜者。',
    docIds: ['doc-Intercept'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.position[0] !== 0 || self.position[1] !== 1) {
    return new Move([0, 1]);
  }
  // P2 本地坐标 (1, 1) → 绝对坐标 (2, 1)
  return new Intercept([1, 1]);
}`,
    highlightLines: [7],
    maxTurns: 2,
    world: {
      mode: 'combat',
      map: ['....', '....', '....'],
      drones: [
        { player: 0, pos: [2, 1], bounty: 5 },
        { player: 1, pos: [3, 0] },
      ],
    },
    scripts: {
      1: { 1: [{ type: 'move', to: [0, 1] }] },
      2: { 1: [{ type: 'intercept', at: [1, 1] }] },
    },
  },
  {
    id: 'intercept-row',
    title: 'InterceptRow: 充能、就位并范围拦截整行',
    caption: '两次 Charge 攒够 6 能量，移动到释放位置后，在第 4 回合释放行内范围拦截。',
    docIds: ['doc-InterceptRow'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 6) {
    return new Charge();
  }
  if (self.position[0] !== 0 || self.position[1] !== 1) {
    return new Move([0, 1]);
  }
  return new InterceptRow();
}`,
    highlightLines: [9],
    maxTurns: 4,
    world: {
      mode: 'combat',
      map: ['....', '....', '....'],
      drones: [
        { player: 0, pos: [2, 1], bounty: 5 },
        { player: 1, pos: [3, 0], energy: 0 },
      ],
    },
    scripts: {
      1: { 1: [{ type: 'charge' }] },
      2: { 1: [{ type: 'charge' }] },
      3: { 1: [{ type: 'move', to: [0, 1] }] },
      4: { 1: [{ type: 'interceptRow' }] },
    },
  },
  {
    id: 'intercept-col',
    title: 'InterceptCol: 充能、就位并范围拦截整列',
    caption: '两次 Charge 攒够 6 能量，移动到释放位置后，在第 4 回合释放列内范围拦截。',
    docIds: ['doc-InterceptCol'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 6) {
    return new Charge();
  }
  if (self.position[0] !== 0 || self.position[1] !== 1) {
    return new Move([0, 1]);
  }
  return new InterceptCol();
}`,
    highlightLines: [9],
    maxTurns: 4,
    world: {
      mode: 'combat',
      map: ['....', '....', '....'],
      drones: [
        { player: 0, pos: [3, 0], bounty: 5 },
        { player: 1, pos: [2, 2], energy: 0 },
      ],
    },
    scripts: {
      1: { 1: [{ type: 'charge' }] },
      2: { 1: [{ type: 'charge' }] },
      3: { 1: [{ type: 'move', to: [0, 1] }] },
      4: { 1: [{ type: 'interceptCol' }] },
    },
  },
  {
    id: 'new-drone',
    title: 'NewDrone: 部署并分别控制两架无人机',
    caption: '第 1 回合部署新无人机，之后按 droneId 分流：0 号向左上移动，1 号向左下移动。',
    docIds: ['doc-NewDrone'],
    code: `function run(droneId: number) {
  if (getGame().turn === 1) {
    return new NewDrone([2, 2]);
  }
  if (droneId === 0) {
    return new Move([1, 0]);
  }
  if (droneId === 1) {
    return new Move([1, 2]);
  }
  return null;
}`,
    highlightLines: [3, 6, 9],
    maxTurns: 2,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0] }],
      money: [5000],
    },
    scripts: {
      1: { 0: [{ type: 'newDrone', at: [2, 2] }] },
      2: {
        0: [
          { type: 'move', to: [1, 0] },
          { type: 'move', to: [1, 2] },
        ],
      },
    },
  },
  {
    id: 'change-tile',
    title: 'ChangeTile: 充能、就位并引水改造地块',
    caption: '先在 (0,0) 充能，再移动到中心 (1,1)，最后消耗 3 能量把脚下土地转换为水池。',
    docIds: ['doc-ChangeTile'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 3) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new ChangeTile('water');
}`,
    highlightLines: [9],
    maxTurns: 3,
    world: {
      mode: 'single',
      map: ['...', '~..', '...'],
      drones: [{ player: 0, pos: [0, 0], energy: 0 }],
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'move', to: [1, 1] }] },
      3: { 0: [{ type: 'changeTile', tileType: TileType.Water }] },
    },
  },
  {
    id: 'fertilize',
    title: 'Fertilize: 充能、就位并给土地施肥',
    caption: '先在 (0,0) 充能，再移动到中心 (1,1)，最后消耗 3 能量使土地肥力 +3。',
    docIds: ['doc-Fertilize'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 3) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new Fertilize();
}`,
    highlightLines: [9],
    maxTurns: 3,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], energy: 0 }],
      fertility: { '1,1': 5 },
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'move', to: [1, 1] }] },
      3: { 0: [{ type: 'fertilize' }] },
    },
  },
  {
    id: 'fertilize-row',
    title: 'FertilizeRow: 充能、就位并给整行土地施肥',
    caption: '两次 Charge 攒够 8 能量，移动到中心后，第 4 回合给行内 3 格土地各 +3 肥力。',
    docIds: ['doc-FertilizeRow'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 8) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new FertilizeRow();
}`,
    highlightLines: [9],
    maxTurns: 4,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], energy: 0 }],
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'charge' }] },
      3: { 0: [{ type: 'move', to: [1, 1] }] },
      4: { 0: [{ type: 'fertilizeRow' }] },
    },
  },
  {
    id: 'fertilize-col',
    title: 'FertilizeCol: 充能、就位并给整列土地施肥',
    caption: '两次 Charge 攒够 8 能量，移动到中心后，第 4 回合给列内 3 格土地各 +3 肥力。',
    docIds: ['doc-FertilizeCol'],
    code: `function run(droneId: number) {
  const self = getSelf();
  if (self.energy < 8) {
    return new Charge();
  }
  if (self.position[0] !== 1 || self.position[1] !== 1) {
    return new Move([1, 1]);
  }
  return new FertilizeCol();
}`,
    highlightLines: [9],
    maxTurns: 4,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [{ player: 0, pos: [0, 0], energy: 0 }],
    },
    scripts: {
      1: { 0: [{ type: 'charge' }] },
      2: { 0: [{ type: 'charge' }] },
      3: { 0: [{ type: 'move', to: [1, 1] }] },
      4: { 0: [{ type: 'fertilizeCol' }] },
    },
  },
  {
    id: 'crop-shiitake',
    title: '香菇: 成熟后自动扩散',
    caption: '成熟的香菇每回合按 上→右→下→左 顺序向邻格扩散 1 株，共扩散 4 回合。',
    docIds: ['crop-shiitake'],
    maxTurns: 4,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [],
      crops: [{ pos: [1, 1], type: CropType.Shiitake, state: CropState.Grown, spreadLeft: 4 }],
    },
  },
  {
    id: 'crop-milk_vetch',
    title: '紫云英: 加速邻格作物生长',
    caption: '紫云英生长时每回合加速 1 株邻格作物（不缺水且距成熟至少 2 周期）；小麦因此提前成熟。',
    docIds: ['crop-milk_vetch'],
    maxTurns: 2,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [],
      crops: [
        { pos: [1, 1], type: CropType.MilkVetch, state: CropState.Growing, growthRemaining: 30 },
        { pos: [1, 0], type: CropType.Strawberry, state: CropState.Growing, growthRemaining: 3 },
      ],
    },
  },
  {
    id: 'crop-daffodil',
    title: '水仙: 自动为邻格作物浇水',
    caption: '水仙生长时会按 上→右→下→左 检查周围，若邻格作物缺水则自动浇水一次。',
    docIds: ['crop-daffodil'],
    maxTurns: 2,
    world: {
      mode: 'single',
      map: ['...', '.~.', '...'],
      drones: [],
      crops: [
        { pos: [1, 1], type: CropType.Daffodil, state: CropState.Growing, growthRemaining: 80 },
        { pos: [1, 0], type: CropType.Wheat, state: CropState.Thirsty, growthRemaining: 2 },
      ],
    },
  },
  {
    id: 'crop-cactus',
    title: '仙人掌: 移动到仙人掌上收割并改良土地',
    caption: '第 1 回合移动到仙人掌上，第 2 回合收割；收获后脚下的沙地变为土地（肥力 2）。',
    docIds: ['crop-cactus'],
    maxTurns: 2,
    world: {
      mode: 'single',
      map: ['...', '.s.', '...'],
      drones: [{ player: 0, pos: [0, 0] }],
      crops: [{ pos: [1, 1], type: CropType.Cactus, state: CropState.Grown }],
    },
    scripts: {
      1: { 0: [{ type: 'move', to: [1, 1] }] },
      2: { 0: [{ type: 'harvest' }] },
    },
  },
  {
    id: 'fertility-cycle',
    title: '肥力: 西瓜耗尽土地，紫云英使土地盐碱化',
    caption:
      '两架无人机从上方移动到作物上后收割：左侧西瓜初始肥力 5，收获后 -1 变为沙地；右侧紫云英初始肥力 7，收获后 +4 超过上限变为盐碱地。',
    docIds: ['rule:肥力'],
    maxTurns: 2,
    world: {
      mode: 'single',
      map: ['...', '...', '...'],
      drones: [
        { player: 0, pos: [0, 0] },
        { player: 0, pos: [2, 0] },
      ],
      crops: [
        { pos: [0, 1], type: CropType.Melon, state: CropState.Grown },
        { pos: [2, 1], type: CropType.MilkVetch, state: CropState.Grown },
      ],
      fertility: { '0,1': 5, '2,1': 7 },
    },
    scripts: {
      1: {
        0: [
          { type: 'move', to: [0, 1] },
          { type: 'move', to: [2, 1] },
        ],
      },
      2: { 0: [{ type: 'harvest' }, { type: 'harvest' }] },
    },
  },
];

const SCENE_MAP = new Map(DOC_SCENES.map((s) => [s.id, s]));

export function docSceneById(id: string | undefined): DocScene | null {
  return id ? (SCENE_MAP.get(id) ?? null) : null;
}

/** 某文档条目应展示的示例代码与高亮行 (default 或按 docId 覆盖) */
export function docSceneCodeFor(scene: DocScene, docId?: string): DocSceneSnippet | null {
  const base = docId ? scene.docSnippets?.[docId] : undefined;
  const code = base?.code ?? scene.code;
  if (!code) return null;
  return {
    code,
    highlightLines: base?.highlightLines ?? scene.highlightLines ?? [],
  };
}
