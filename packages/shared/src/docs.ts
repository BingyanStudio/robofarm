// 游戏 API 文档的单一事实来源 (shared)。
// 前端右侧手册与后端 MCP 服务器都从这里生成内容, 保证两边一致。
import { CROPS, CHANGEABLE_TILE_TYPES, TILES, plantableTiles } from './registry';
import { TileType } from './types';
import {
  DRONE_LIMIT,
  MAX_ENERGY,
  MAX_WATER,
  CHARGE_GAIN,
  FERTILIZE_GAIN,
  NEW_DRONE_COST,
  START_MONEY,
  CHANGE_TILE_COST,
  INITIAL_TILE_FERTILITY,
  MAX_TILE_FERTILITY,
} from './config';

export type DocFactTone =
  'neutral' | 'muted' | 'green' | 'blue' | 'gold' | 'orange' | 'red' | 'purple';

export interface DocFactChip {
  label: string;
  /** crop / tile 代码, 用于加载对应贴图 */
  code?: string;
  kind?: 'crop' | 'tile';
  tone?: DocFactTone;
}

/** 作物/地块图鉴的结构化属性 (前端渲染为图标胶囊; 文本 params 由其生成) */
export interface DocFactMetric {
  label: string;
  value: string;
  icon?: string;
  tone?: DocFactTone;
}

export interface DocFact {
  key: string;
  /** 所属分类行 (同一 group 渲染在同一行) */
  group?: string;
  label: string;
  value?: string;
  icon?: string;
  tone?: DocFactTone;
  chips?: DocFactChip[];
  /** 紧凑指标行 (多阶段收获: 回合/收益/需水/肥力) */
  metrics?: DocFactMetric[];
  note?: string;
  wide?: boolean;
}

export interface DocEntry {
  /** 条目锚点 id (供前端文档内跳转) */
  id: string;
  name: string;
  /** 定义/签名 */
  def: string;
  /** 中文显示名 (操作类导航等使用, 如 Move → 移动) */
  label?: string;
  /** 代码名/地块代码 (导航使用, 如 CropType / TileType 的字符串值) */
  code?: string;
  /** 一句话摘要 (快速索引/目录使用) */
  summary?: string;
  /** 关联的示例场景 id (doc-scenes.ts) */
  sceneId?: string;
  /** 正式文字描述 (支持 `反引号代码` 与 [text](#ref) 链接) */
  desc: string;
  /** 参数列表 (每项支持反引号) */
  params?: string[];
  /** 结构化属性 (作物/地块图鉴使用; 前端渲染为图标胶囊) */
  facts?: DocFact[];
  /** 返回值说明 */
  returns?: string;
  example?: string;
}

export interface DocSection {
  id: string;
  title: string;
  entries: DocEntry[];
}

export const DOC_OPERATIONS: DocEntry[] = [
  {
    id: 'doc-Move',
    name: 'Move',
    label: '移动',
    summary: '向周围 8 格之一移动，参与移动冲突仲裁。',
    sceneId: 'move',
    def: 'class Move extends DroneOperation',
    desc: '使无人机在回合结束时移动到指定的相邻格。仅支持周围 8 格 (含斜向); 超出范围、目标越界或被其他无人机占据时操作无效并报错。',
    params: ['`to`: `[number, number]` — 目标坐标 (x, y)'],
    example: 'return new Move([2, 3]);',
  },
  {
    id: 'doc-Teleport',
    name: 'Teleport',
    label: '传送',
    summary: '消耗能量瞬移到任意位置，竞技模式仅限己方半场。',
    sceneId: 'teleport',
    def: 'class Teleport extends DroneOperation',
    desc: '传送到指定位置 (任意距离), 消耗 ceil(欧氏距离) 点能量; 越界/非法目标不扣能量, 目标被占据导致移动仲裁失败时能量不退还。竞技模式只能从我方半场传送到我方半场。',
    params: ['`to`: `[number, number]` — 目标坐标 (x, y)'],
    example: 'return new Teleport([6, 3]);',
  },
  {
    id: 'doc-Plant',
    name: 'Plant',
    label: '种植',
    summary: '在脚下种植作物，立即扣除种植成本。',
    sceneId: 'plant-harvest',
    def: 'class Plant extends DroneOperation',
    desc: '在无人机当前所在格种植作物, 立即扣除成本。目标格需为空且可种植; 竞技模式下可在对方半场种植 (占用对方地块)。',
    params: ['`crop`: `CropType` — 作物类型, 可用作物见作物文档'],
    example: "return new Plant('strawberry');",
  },
  {
    id: 'doc-CollectWater',
    name: 'CollectWater',
    label: '取水',
    summary: '在水池上取满 5 格水。',
    sceneId: 'water-cycle',
    def: 'class CollectWater extends DroneOperation',
    desc: '在池塘上取水, 一次取满 (上限 5 格)。不在池塘上或已满时操作无效。',
    example: 'return new CollectWater();',
  },
  {
    id: 'doc-Water',
    name: 'Water',
    label: '浇水',
    summary: '为脚下缺水作物浇水，使其恢复生长。',
    sceneId: 'water-cycle',
    def: 'class Water extends DroneOperation',
    desc: '给当前格的缺水作物浇水, 消耗 1 格水, 作物恢复生长。当前格没有缺水作物或无水可用时操作无效。',
    example: 'return new Water();',
  },
  {
    id: 'doc-WaterRow',
    name: 'WaterRow',
    label: '行浇水',
    summary: '消耗 3 能量，给所在行 3 格内缺水作物浇水。',
    sceneId: 'water-row',
    def: 'class WaterRow extends DroneOperation',
    desc: '给以无人机为中心的行内 3 格作物从左到右浇水, 直到储水耗尽为止, 跳过不需要浇水的作物, 消耗 3 能量。',
    example: 'return new WaterRow();',
  },
  {
    id: 'doc-PlantRow',
    name: 'PlantRow',
    label: '行种植',
    summary: '消耗 3 能量，按顺序在所在行 3 格内种植。',
    sceneId: 'plant-row',
    def: 'class PlantRow extends DroneOperation',
    desc: '在以无人机为中心的行内 3 格从左到右按 plants 数组顺序种植, 跳过无法种植的格子 (地块不适配 / 已有作物 / 金钱不足), 消耗 3 能量。',
    params: ['`plants`: `CropType[]` — 作物类型数组 (非空), 按顺序逐个种植'],
    example: "return new PlantRow(['strawberry', 'grape', 'pumpkin']);",
  },
  {
    id: 'doc-PlantCol',
    name: 'PlantCol',
    label: '列种植',
    summary: '消耗 3 能量，按顺序在所在列 3 格内种植。',
    sceneId: 'plant-col',
    def: 'class PlantCol extends DroneOperation',
    desc: '在以无人机为中心的列内 3 格从上到下按 plants 数组顺序种植, 跳过无法种植的格子 (地块不适配 / 已有作物 / 金钱不足), 消耗 3 能量。',
    params: ['`plants`: `CropType[]` — 作物类型数组 (非空), 按顺序逐个种植'],
    example: "return new PlantCol(['strawberry', 'strawberry']);",
  },
  {
    id: 'doc-WaterCol',
    name: 'WaterCol',
    label: '列浇水',
    summary: '消耗 3 能量，给所在列 3 格内缺水作物浇水。',
    sceneId: 'water-col',
    def: 'class WaterCol extends DroneOperation',
    desc: '给所在列作物从上到下浇水, 直到储水耗尽为止, 跳过不需要浇水的作物, 消耗 3 能量。',
    example: 'return new WaterCol();',
  },
  {
    id: 'doc-Harvest',
    name: 'Harvest',
    label: '收获',
    summary: '收获脚下成熟作物；竞技模式在对方半场可偷菜。',
    sceneId: 'plant-harvest',
    def: 'class Harvest extends DroneOperation',
    desc: '收获当前格已成熟的作物, 获得其价值。竞技模式下在对方半场收获会进入无人机临时资金池 (偷菜)。',
    example: 'return new Harvest();',
  },
  {
    id: 'doc-HarvestRow',
    name: 'HarvestRow',
    label: '行收割',
    summary: '消耗 4 能量，收割所在行 3 格内成熟作物。',
    sceneId: 'harvest-row',
    def: 'class HarvestRow extends DroneOperation',
    desc: '一次性收获以无人机为中心的行内 3 格全部成熟作物, 消耗 4 能量。竞技模式仅收割自己半场的作物 (不产生偷菜)。',
    example: 'return new HarvestRow();',
  },
  {
    id: 'doc-HarvestCol',
    name: 'HarvestCol',
    label: '列收割',
    summary: '消耗 4 能量，收割所在列 3 格内成熟作物。',
    sceneId: 'harvest-col',
    def: 'class HarvestCol extends DroneOperation',
    desc: '一次性收获以无人机为中心的列内 3 格全部成熟作物, 消耗 4 能量。竞技模式仅收割自己半场的作物 (不产生偷菜)。',
    example: 'return new HarvestCol();',
  },
  {
    id: 'doc-Clear',
    name: 'Clear',
    label: '铲除',
    summary: '铲除脚下作物，竞技模式仅限己方半场。',
    sceneId: 'clear',
    def: 'class Clear extends DroneOperation',
    desc: '铲除当前格作物。竞技模式下仅限己方半场。',
    example: 'return new Clear();',
  },
  {
    id: 'doc-Intercept',
    name: 'Intercept',
    label: '拦截',
    summary: '竞技模式：拦截指定格内携带赃款的对方无人机。',
    sceneId: 'intercept',
    def: 'class Intercept extends DroneOperation',
    desc: '竞技模式专用: 指定一个拦截格, 若对方携带偷菜资金的无人机在该回合结束时位于该格, 则其资金池清空并返还给你。',
    params: ['`at`: `[number, number]` — 拦截目标坐标 (x, y)'],
    example: 'return new Intercept([5, 3]);',
  },
  {
    id: 'doc-InterceptRow',
    name: 'InterceptRow',
    label: '行拦截',
    summary: '消耗 6 能量，范围拦截所在行 3 格内的偷菜者。',
    sceneId: 'intercept-row',
    def: 'class InterceptRow extends DroneOperation',
    desc: '竞技模式专用: 回合结束时拦截以施法点为中心的行内 3 格中全部携带偷菜资金的对方无人机, 消耗 6 能量。',
    example: 'return new InterceptRow();',
  },
  {
    id: 'doc-InterceptCol',
    name: 'InterceptCol',
    label: '列拦截',
    summary: '消耗 6 能量，范围拦截所在列 3 格内的偷菜者。',
    sceneId: 'intercept-col',
    def: 'class InterceptCol extends DroneOperation',
    desc: '竞技模式专用: 回合结束时拦截以施法点为中心的列内 3 格中全部携带偷菜资金的对方无人机, 消耗 6 能量。',
    example: 'return new InterceptCol();',
  },
  {
    id: 'doc-NewDrone',
    name: 'NewDrone',
    label: '新无人机',
    summary: '消耗 4000 金钱部署一架新无人机。',
    sceneId: 'new-drone',
    def: 'class NewDrone extends DroneOperation',
    desc: `花费 ${NEW_DRONE_COST} 金钱在指定位置创建一架新的无人机 (该无人机下一回合开始执行代码)。前提: 金钱足够 / 无人机数量未达上限 (单人 ${DRONE_LIMIT.single} / 竞技 ${DRONE_LIMIT.combat}, 见 getGame().droneLimit) / 指定位置没有无人机。`,
    params: ['`at`: `[number, number]` — 创建位置坐标 (x, y)'],
    example: 'return new NewDrone([6, 3]);',
  },
  {
    id: 'doc-Charge',
    name: 'Charge',
    label: '充能',
    summary: '原地充能，能量 +5（上限 10）。',
    sceneId: 'charge',
    def: 'class Charge extends DroneOperation',
    desc: '充能: 本回合原地不动, 能量 +5 (上限 10)。能量用于行/列范围操作。',
    example: 'return new Charge();',
  },
  {
    id: 'doc-ChangeTile',
    name: 'ChangeTile',
    label: '改造地块',
    summary: '消耗 3 能量改变脚下地块类型。',
    sceneId: 'change-tile',
    def: 'class ChangeTile extends DroneOperation',
    desc: `将脚下地块转换为指定类型 (${CHANGEABLE_TILE_TYPES.map((t) => `${t}(${TILES[t].name})`).join(' / ')}), 消耗 ${CHANGE_TILE_COST} 能量; 转为土地时肥力为 0。前提: 上下左右必须有至少一个与目标类型相同的地块, 不允许凭空创造; 有作物的地块不能转换。`,
    params: [
      `\`tileType\`: ${CHANGEABLE_TILE_TYPES.map((t) => `\`'${t}'\``).join(' | ')} — 目标地块类型`,
    ],
    example: "return new ChangeTile('water');",
  },
  {
    id: 'doc-Fertilize',
    name: 'Fertilize',
    label: '施肥',
    summary: '消耗 3 能量，给脚下土地 +3 肥力。',
    sceneId: 'fertilize',
    def: 'class Fertilize extends DroneOperation',
    desc: '给脚下土地施肥 (肥力 +3), 消耗 3 能量; 若不是土地则失败且不扣能量。',
    params: [],
    example: 'return new Fertilize();',
  },
  {
    id: 'doc-FertilizeRow',
    name: 'FertilizeRow',
    label: '行施肥',
    summary: '消耗 8 能量，给所在行 3 格内土地施肥。',
    sceneId: 'fertilize-row',
    def: 'class FertilizeRow extends DroneOperation',
    desc: '给以自己为中心的行 3 格内土地施肥 (肥力 +3), 非土地格子跳过 (不返还能量), 消耗 8 能量。',
    params: [],
    example: 'return new FertilizeRow();',
  },
  {
    id: 'doc-FertilizeCol',
    name: 'FertilizeCol',
    label: '列施肥',
    summary: '消耗 8 能量，给所在列 3 格内土地施肥。',
    sceneId: 'fertilize-col',
    def: 'class FertilizeCol extends DroneOperation',
    desc: '给以自己为中心的列 3 格内土地施肥 (肥力 +3), 非土地格子跳过 (不返还能量), 消耗 8 能量。',
    params: [],
    example: 'return new FertilizeCol();',
  },
];

export const DOC_FUNCTIONS: DocEntry[] = [
  {
    id: 'doc-getSelf',
    name: 'getSelf()',
    def: 'getSelf(): DroneInfo',
    desc: '返回当前由 `run(droneId)` 控制的无人机信息, 包括本地编号、位置、储水量与归属。',
    returns: '`DroneInfo` — 字段说明见 [DroneInfo](#doc-DroneInfo)',
    example: 'const self = getSelf();\nif (self.water === 0) return new CollectWater();',
  },
  {
    id: 'doc-getGame',
    name: 'getGame()',
    def: 'getGame(): GameInfo',
    desc: '返回游戏模式、当前回合、总回合数与自己的金钱, 用于编写策略分支。',
    returns: '`GameInfo` — 字段说明见 [GameInfo](#doc-GameInfo)',
    example: "const g = getGame();\nif (g.turn === 1) return new Plant('strawberry');",
  },
  {
    id: 'doc-getMap',
    name: 'getMap()',
    def: 'getMap(): { width: number; height: number }',
    desc: '返回地图尺寸, 用于坐标越界判断。',
    example: 'const m = getMap();\nif (x < m.width) ...',
  },
  {
    id: 'doc-getTile',
    name: 'getTile([x, y])',
    def: 'getTile(position: Position): TileInfo | null',
    desc: '返回指定格的地块信息 (土地/水池、是否有作物及作物详情)。坐标越界返回 `null`。',
    params: ['`position`: `[number, number]` — 格子的坐标 (x, y)'],
    returns: '`TileInfo | null` — 字段说明见 [TileInfo](#doc-TileInfo)',
    example: "const t = getTile([1, 1]);\nif (t?.type === 'water') return new CollectWater();",
  },
  {
    id: 'doc-getCrop',
    name: 'getCrop([x, y])',
    def: 'getCrop(position: Position): CropInfo | null',
    desc: '返回指定格的作物信息; 无作物或越界返回 `null`。',
    params: ['`position`: `[number, number]` — 格子的坐标 (x, y)'],
    returns: '`CropInfo | null` — 字段说明见 [CropInfo](#doc-CropInfo)',
    example: "const c = getCrop([3, 3]);\nif (c?.state === 'grown') return new Harvest();",
  },
  {
    id: 'doc-getDrone',
    name: 'getDrone([x, y])',
    def: 'getDrone(position: Position): DroneInfo | null',
    desc: '返回指定格上的无人机信息 (含对方无人机), 用于侦察与避让。',
    params: ['`position`: `[number, number]` — 格子的坐标 (x, y)'],
    returns: '`DroneInfo | null` — 字段说明见 [DroneInfo](#doc-DroneInfo)',
    example: 'const d = getDrone([2, 2]);\nif (d) return null; // 被占, 本回合不动',
  },
  {
    id: 'doc-getWeather',
    name: 'getWeather()',
    def: 'getWeather(): WeatherInfo',
    desc: '返回当前回合天气与完整的限时挑战预报。经典农场中恒为晴朗。',
    returns: '`WeatherInfo` — `{ current, forecast }`, forecast 下标 0 对应第 1 回合',
    example: "const w = getWeather();\nif (w.current === 'rain') return new Plant('wheat');",
  },
  {
    id: 'doc-console',
    name: 'console.log(...)',
    def: 'console.log(...args: unknown[]): void',
    desc: '输出日志到界面日志面板, 用于调试; 每回合日志有数量上限。',
    params: ['`...args`: `unknown[]` — 任意个数的输出值'],
    example: "console.log('money', getGame().money);",
  },
];

/** CropType 枚举条目 (数据来自注册表, 新增作物自动列出) */
function cropTypeDocEntry(): DocEntry {
  return {
    id: 'doc-CropType',
    name: 'CropType',
    def: 'enum CropType',
    desc: '作物类型枚举, 作为 `Plant` 的参数与 `CropInfo.type` 的值。完整属性见作物文档。',
    params: Object.values(CROPS).map((c) => {
      const stages = c.harvestStages();
      const mult =
        stages.length > 1 || c.repeatHarvest
          ? `可收获 ${c.repeatHarvest ? '无限' : stages.length} 次 (${stages
              .map((st, i) => `第${i + 1}次 ${st.cycles} 回合/收益 ${st.value}`)
              .join('，')})`
          : `收获 ${c.value}，${c.growCyclesBase} 回合成熟`;
      return (
        `\`${c.type}\`: ${c.name} — 成本 ${c.plantCost}, ${mult}, ` +
        `${c.thirstCountBase === 0 ? '无需浇水' : `总缺水 ${c.thirstCountBase} 次`}`
      );
    }),
  };
}

export const DOC_TYPES: DocEntry[] = [
  {
    id: 'doc-DroneInfo',
    name: 'DroneInfo',
    def: 'interface DroneInfo',
    desc: '无人机的运行时信息。`id` 在单局视图中唯一: 自己的无人机编号为 0..N-1, 对方无人机从 droneLimit 开始 (仅用于区分, 不保证等于全局 id); `isOpponent` 区分敌我; `bounty` 为对方无人机携带的偷菜资金。',
    params: [
      '`id`: `number` — 视图内唯一的无人机编号 (己方 0..N-1, 对方从 droneLimit 开始)',
      '`position`: `[number, number]` — 当前坐标',
      `\`water\`: \`number\` — 储水量 (0..${MAX_WATER})`,
      `\`energy\`: \`number\` — 能量 (0..${MAX_ENERGY}, 经 Charge 补充, 供行/列范围操作消耗)`,
      '`isOpponent`: `boolean` — 是否为对方无人机',
      '`bounty`: `number` — 偷菜资金池 (仅对方无人机有意义)',
    ],
  },
  {
    id: 'doc-TileInfo',
    name: 'TileInfo',
    def: 'interface TileInfo',
    desc: '地块信息: `type` 为土地/水池/沙地/盐碱地, `crop` 为该格作物 (无作物时为 `null`), 土地另有 `fertility` 肥力。',
    params: [
      "`type`: `'soil' | 'water' | 'sand' | 'salt'` — 地块类型 (沙地生长周期 ×3; 盐碱地生长周期 ×1.5 且浇水次数 ×2)",
      '`hasCrop`: `boolean` — 是否有作物',
      '`crop`: `CropInfo | null` — 作物信息',
      '`fertility`: `number | undefined` — 土地肥力 (仅 soil 有值)',
    ],
  },
  cropTypeDocEntry(),
  {
    id: 'doc-CropState',
    name: 'CropState',
    def: 'enum CropState',
    desc: '作物状态: `growing` 生长中 / `thirsty` 缺水 (不浇水则长期保持, 生长暂停, 不枯萎) / `grown` 成熟可收获。',
    params: [
      '`growing`: 正在生长, `cyclesToGrown` 为剩余回合数',
      '`thirsty`: 缺水, `cyclesToGrown` 为暂停时的剩余回合数, 浇水后继续生长',
      '`grown`: 成熟, 可收获',
    ],
  },
  {
    id: 'doc-CropInfo',
    name: 'CropInfo',
    def: 'interface CropInfo',
    desc: '作物信息: `state` 为生长/缺水/成熟; `cyclesToGrown` 为剩余回合数 (成熟时为 0); 多阶段作物会给出已收获次数与剩余次数。',
    params: [
      '`type`: `CropType` — 作物类型, 见 [CropType](#doc-CropType)',
      "`state`: `'growing' | 'thirsty' | 'grown'` — 作物状态, 见 [CropState](#doc-CropState)",
      '`cyclesToGrown`: `number` — 剩余成熟回合数 (grown 为 0)',
      '`harvestsDone`: `number` — 已完成的收获次数 (0 = 尚未收获)',
      '`harvestsRemaining`: `number | null` — 剩余可收获次数 (包含当前阶段); null 表示无限收获',
    ],
  },
  {
    id: 'doc-WeatherInfo',
    name: 'WeatherInfo',
    def: 'interface WeatherInfo',
    desc: '当前天气与完整预报: 晴朗 clear / 下雨 rain / 烈日 heat / 沙尘 dust。',
    params: [
      "`current`: `'clear' | 'rain' | 'heat' | 'dust'` — 当前回合天气",
      '`forecast`: `WeatherType[]` — 完整天气预报, 下标 0 对应第 1 回合',
    ],
  },
  {
    id: 'doc-GameInfo',
    name: 'GameInfo',
    def: 'interface GameInfo',
    desc: '对局全局信息: `mode` 为单人或竞技, `money` 为自己的金钱, `droneLimit` 为己方无人机数量上限。',
    params: [
      "`mode`: `'single' | 'combat'` — 游戏模式",
      '`turn`: `number` — 当前回合',
      '`maxTurns`: `number` — 总回合数',
      `\`money\`: \`number\` — 自己的金钱 (初始 ${START_MONEY})`,
      `\`droneLimit\`: \`number\` — 己方无人机数量上限 (单人 ${DRONE_LIMIT.single} / 竞技 ${DRONE_LIMIT.combat})`,
    ],
  },
];

/** 拥有特殊机制的作物 → 示例场景 id */
const CROP_SCENES: Record<string, string> = {
  shiitake: 'crop-shiitake',
  milk_vetch: 'crop-milk_vetch',
  daffodil: 'crop-daffodil',
  cactus: 'crop-cactus',
};

function factParams(facts: DocFact[]): string[] {
  return facts.map((fact) => {
    if (fact.chips) {
      const labels = fact.chips.map((c) => c.label).join(' / ');
      return `${fact.label}: ${labels || '无'}`;
    }
    if (fact.metrics) {
      return `${fact.label}: ${fact.metrics.map((m) => `${m.label} ${m.value}`).join(' / ')}`;
    }
    return `${fact.label}: ${fact.value ?? ''}`;
  });
}

function tileTone(type: TileType): DocFactTone {
  if (type === TileType.Soil) return 'green';
  if (type === TileType.Water) return 'blue';
  if (type === TileType.Sand) return 'gold';
  return 'purple';
}

function stageMetrics(
  cfg: (typeof CROPS)[keyof typeof CROPS],
  stage: ReturnType<(typeof CROPS)[keyof typeof CROPS]['harvestStages']>[number],
  stageIndex: number,
): DocFactMetric[] {
  const thirst = stage.thirstCount ?? cfg.thirstCountBase;
  const metrics: DocFactMetric[] = [
    { label: '回合', value: String(stage.cycles), icon: 'clock', tone: 'blue' },
    { label: '收益', value: String(stage.value), icon: 'coin', tone: 'green' },
  ];
  if (thirst > 0) {
    metrics.push({ label: '需水', value: `${thirst} 次`, icon: 'drop', tone: 'blue' });
  }
  const fertilityCost = cfg.stageFertilityCost(stageIndex);
  if (fertilityCost !== 0) {
    metrics.push({
      label: '肥力',
      value: fertilityCost < 0 ? `恢复 ${-fertilityCost}` : `消耗 ${fertilityCost}`,
      icon: 'leaf',
      tone: fertilityCost < 0 ? 'green' : 'orange',
    });
  }
  return metrics;
}

function cropFacts(cfg: (typeof CROPS)[keyof typeof CROPS]): DocFact[] {
  const stages = cfg.harvestStages();
  const multiStage = stages.length > 1 || cfg.repeatHarvest;
  const facts: DocFact[] = [
    {
      key: 'cost',
      group: 'economy',
      label: '成本',
      value: String(cfg.plantCost),
      icon: 'coin',
      tone: 'gold',
    },
  ];
  if (multiStage) {
    facts.push({
      key: 'harvestCount',
      group: 'economy',
      label: '可收获次数',
      value: cfg.repeatHarvest ? '无限' : `${stages.length} 次`,
      icon: 'trophy',
      tone: 'green',
    });
    const first = stages[0]!;
    const later = stages[stages.length - 1]!;
    facts.push(
      {
        key: 'firstHarvest',
        group: 'stages',
        label: '第一次收获',
        metrics: stageMetrics(cfg, first, 0),
        wide: true,
      },
      {
        key: 'laterHarvest',
        group: 'stages',
        label: '后续收获',
        metrics: stageMetrics(cfg, later, stages.length - 1),
        wide: true,
      },
    );
  } else {
    facts.push(
      {
        key: 'value',
        group: 'economy',
        label: '收获收益',
        value: String(cfg.value),
        icon: 'coin',
        tone: 'green',
      },
      {
        key: 'grow',
        group: 'growth',
        label: '成熟周期',
        value: `${cfg.growCyclesBase} 回合`,
        icon: 'clock',
        tone: 'blue',
      },
    );
  }
  if (!multiStage) {
    facts.push({
      key: 'thirst',
      group: 'growth',
      label: '需水',
      value: cfg.thirstCountBase === 0 ? '无需浇水' : `${cfg.thirstCountBase} 次`,
      icon: 'drop',
      tone: cfg.thirstCountBase === 0 ? 'muted' : 'blue',
    });
    if (cfg.fertilityCost !== 0) {
      facts.push({
        key: 'fertility',
        group: 'growth',
        label: '肥力',
        value: cfg.fertilityCost < 0 ? `恢复 ${-cfg.fertilityCost}` : `消耗 ${cfg.fertilityCost}`,
        icon: 'leaf',
        tone: cfg.fertilityCost < 0 ? 'green' : 'orange',
      });
    }
  }
  if (cfg.harvestEnergyGain > 0) {
    facts.push({
      key: 'harvestEnergy',
      group: 'economy',
      label: '每次收获回能',
      value: `${cfg.harvestEnergyGain} 能量`,
      icon: 'bolt',
      tone: 'gold',
    });
  }
  const plantableDesc = cfg.canPlantDesc.split('/').map((part) => part.trim());
  facts.push({
    key: 'tiles',
    group: 'planting',
    label: '可种在',
    chips: plantableTiles(cfg).map((tt) => {
      const baseName = TILES[tt].name;
      const label = plantableDesc.find((part) => part.startsWith(baseName)) ?? baseName;
      return { label, code: tt, kind: 'tile' as const, tone: tileTone(tt) };
    }),
  });
  return facts;
}

function tileFacts(
  cfg: (typeof TILES)[keyof typeof TILES],
  crops: (typeof CROPS)[keyof typeof CROPS][],
): DocFact[] {
  const facts: DocFact[] = [
    {
      key: 'growth',
      group: 'environment',
      label: '生长周期倍率',
      value: `×${cfg.growthFactor}`,
      icon: 'sprout',
      tone: cfg.growthFactor > 1 ? 'orange' : 'neutral',
    },
    {
      key: 'thirstFactor',
      group: 'environment',
      label: '浇水次数倍率',
      value: `×${cfg.thirstFactor}`,
      icon: 'drop',
      tone: cfg.thirstFactor > 1 ? 'orange' : 'neutral',
    },
    {
      key: 'water',
      group: 'environment',
      label: '可取水',
      value: cfg.canCollectWater ? '可以' : '不可以',
      icon: 'drop',
      tone: cfg.canCollectWater ? 'blue' : 'muted',
    },
  ];
  if (cfg.type === TileType.Soil) {
    facts.push(
      {
        key: 'fertility',
        group: 'land',
        label: '肥力',
        value: `${INITIAL_TILE_FERTILITY} / ${MAX_TILE_FERTILITY}`,
        icon: 'leaf',
        tone: 'green',
      },
      {
        key: 'transform',
        group: 'land',
        label: '转化',
        value: '肥力 < 0 → 沙地；肥力 > 上限 → 盐碱地',
        icon: 'layers',
        tone: 'orange',
        wide: true,
      },
    );
  }
  if (cfg.type === TileType.Sand) {
    facts.push({
      key: 'source',
      group: 'land',
      label: '来源',
      value: '土地肥力过低时沙漠化形成',
      icon: 'arrow',
      tone: 'gold',
      wide: true,
    });
  }
  if (cfg.type === TileType.Salt) {
    facts.push({
      key: 'source',
      group: 'land',
      label: '来源',
      value: '土地肥力过高时盐碱化形成',
      icon: 'arrow',
      tone: 'purple',
      wide: true,
    });
  }
  const plantable = crops.filter((c) => plantableTiles(c).includes(cfg.type));
  facts.push({
    key: 'crops',
    group: 'planting',
    label: '可种作物',
    chips: plantable.map((c) => ({
      label: c.name,
      code: c.type,
      kind: 'crop' as const,
      tone: 'green' as const,
    })),
  });
  return facts;
}

/** 作物图鉴条目 (数据来自注册表, 供前端手册与 MCP 共用) */
export function cropDocEntries(): DocEntry[] {
  return Object.values(CROPS).map((cfg) => {
    const sceneId = CROP_SCENES[cfg.type];
    const facts = cropFacts(cfg);
    return {
      id: `crop-${cfg.type}`,
      name: cfg.name,
      code: cfg.type,
      summary: cfg.description,
      ...(sceneId ? { sceneId } : {}),
      def: cfg.type,
      desc: cfg.description,
      facts,
      params: factParams(facts),
    };
  });
}

/** 地块图鉴条目 (类似作物图鉴; 供前端手册共用) */
export function tileDocEntries(): DocEntry[] {
  const crops = Object.values(CROPS);
  return Object.values(TILES).map((cfg) => {
    const facts = tileFacts(cfg, crops);
    return {
      id: `tile-${cfg.type}`,
      name: cfg.name,
      code: cfg.type,
      summary: cfg.description,
      def: cfg.type,
      desc: cfg.description,
      facts,
      params: factParams(facts),
    };
  });
}

export interface DocParagraphSection {
  title: string;
  paragraphs: string[];
  /** 关联的示例场景 id (位于 rules 页章节下方) */
  sceneId?: string;
}

/** 规则/机制说明 (Markdown 段落, 面向玩家) */
export const DOC_RULES: DocParagraphSection[] = [
  {
    title: '回合制',
    paragraphs: [
      '游戏按 *回合* 推进：每个回合，你会为场上的每架无人机各执行一次 `run(droneId)`，它返回本回合要执行的**一个操作**。',
      '所有无人机的操作在**回合结束时同时生效**，你需要提前规划好走位与行动顺序。',
      '如果多架无人机争抢同一格，则**执行耗时更短**的无人机抢先；耗时相同则按无人机编号决定。回放会按当时的**抢先顺序**重演。',
      '每回合的代码需要在 **0.4 秒**内完成。**超时、报错或内存超限**都会导致本局提前结束。',
    ],
  },
  {
    title: '无人机',
    paragraphs: [
      '无人机是你通过代码控制的**农业单位**，可以移动、种植、浇水、收获、施肥和改造地块，具体操作见「无人机操作」章节。',
      `单人模式初始拥有 **1 架**无人机，竞技模式初始拥有 **2 架**。花费 **${NEW_DRONE_COST} 金钱**可以部署一架新无人机（单人最多 ${DRONE_LIMIT.single} 架，竞技最多 ${DRONE_LIMIT.combat} 架），**新无人机下一回合开始行动**。`,
      '每架无人机都有自己的**位置、储水量和能量**。你可以用 `droneId` 区分当前正在控制的无人机，为它们编写不同的分工。',
    ],
  },
  {
    title: '灌溉',
    sceneId: 'water-cycle',
    paragraphs: [
      '作物在**固定时刻需要浇水**，缺水时机在种下时按生长周期与缺水次数确定。缺水时作物**停止生长，但不会枯萎**。',
      '发现作物缺水后，用 `Water` 系操作给它浇水：每次消耗 **1 格水**，作物会从暂停时的进度继续生长。',
      `无人机最多储存 **${MAX_WATER} 格水**，初始为 0；停在水池上时可以执行 \`CollectWater\` **一次补满**。`,
      '缺水时机可以在种下时提前规划；`getCrop` 可随时查询作物是否缺水及剩余生长回合。',
      '服务器验证会按当前规则完整执行一局，结果完全确定且可复现，与本地试玩一致。',
    ],
  },
  {
    title: '能量',
    sceneId: 'harvest-row',
    paragraphs: [
      `无人机能量**上限为 ${MAX_ENERGY}，初始为 0**。执行 \`Charge\` 可以原地获得 **${CHARGE_GAIN} 点能量**。`,
      '行/列范围操作和部分特殊操作会消耗能量：行/列收割 **4**、行/列浇水 **3**、行/列种植 **3**、行/列拦截 **6**、行/列施肥 **8**；单格施肥 **3**，`ChangeTile` **3**，`Teleport` 按传送距离消耗。',
      '**能量不足时操作会失败**。部分操作（例如传送、改造地块）在尝试时就会消耗能量，规划时要留出余量。',
      '合理利用充能，可以**一次处理多格地块**，大幅提高每回合的效率。',
    ],
  },
  {
    title: '肥力',
    sceneId: 'fertility-cycle',
    paragraphs: [
      `**土地** 拥有肥力，**初始为 ${INITIAL_TILE_FERTILITY}，上限为 ${MAX_TILE_FERTILITY}**。用 \`Fertilize\` / \`FertilizeRow\` / \`FertilizeCol\` 可以主动施肥，每次增加 **${FERTILIZE_GAIN} 点肥力**。`,
      '多数作物在收获时会**消耗**土地肥力，如西瓜、南瓜；紫云英、香菇等少数作物反而会**恢复**肥力。',
      '当土地肥力降到 **0 以下**时，会沙漠化为 **沙地**；当肥力**超过上限**时，会盐碱化为 **盐碱地**。可以用 `ChangeTile` 改造地块（需要相邻有同类型地块，且地块上没有作物）。',
      '沙地和盐碱地会拖慢作物生长、增加浇水次数，具体差异见「土地」章节。',
    ],
  },
  {
    title: '天气',
    paragraphs: [
      '限时挑战中天气会随回合变化：**晴朗**、**下雨**、**烈日**、**沙尘**；经典农场始终晴朗。',
      '**下雨**：此时种下的作物生长周期缩短为 **75%（向上取整）**；下雨持续期间，所有缺水作物都会被立刻浇水。',
      '**烈日**：此时种下的作物缺水次数 **+1**。',
      '**沙尘**：在土地上收获作物时，土地会立即变成 **沙地**。',
      '可以用 `getWeather()` 获取当前天气与完整预报，提前规划种植和收获。',
    ],
  },
];

export const DOC_OVERVIEW: DocParagraphSection = {
  title: '游戏概览',
  paragraphs: [
    '`RoboFarm` 是一个以 **玩家编程** 为核心的农场经营游戏。',
    '你需要编写 `Typescript` 控制农业无人机，在限定的场地和回合数内，通过合理种植农作物，并利用农作物的布局与特殊性质来实现最大化收益。',
  ],
};

// ---------------------------------------------------------------------------
// Markdown 渲染 (MCP / AI 使用)
// ---------------------------------------------------------------------------

function plain(text: string): string {
  // 去掉文档内锚点链接, 保留反引号
  return text.replace(/\[([^\]]*)\]\(#[^)]*\)/g, '$1');
}

function entryMarkdown(e: DocEntry, heading: string): string {
  const lines: string[] = [];
  lines.push(`${heading} ${e.name}`);
  lines.push('');
  lines.push(`- 定义: \`${e.def}\``);
  lines.push(`- 描述: ${plain(e.desc)}`);
  if (e.params) {
    for (const p of e.params) lines.push(`- 参数: ${plain(p)}`);
  }
  if (e.returns) lines.push(`- 返回: ${plain(e.returns)}`);
  if (e.example) {
    lines.push('  示例:');
    lines.push('  ```typescript');
    lines.push(...e.example.split('\n').map((l) => '  ' + l));
    lines.push('  ```');
  }
  lines.push('');
  return lines.join('\n');
}

export function sectionMarkdown(section: string): string {
  const out: string[] = [];
  switch (section) {
    case 'overview':
      out.push(`# ${DOC_OVERVIEW.title}`, '');
      out.push(...DOC_OVERVIEW.paragraphs.map((p) => plain(p)), '');
      break;
    case 'operations':
      out.push('# 无人机操作', '');
      out.push(
        '所有操作继承自 `DroneOperation`, 引擎按操作实例的 `type` 字段识别; `run()` 返回 null 表示本回合不动。',
        '',
      );
      for (const e of DOC_OPERATIONS) out.push(entryMarkdown(e, '##'));
      break;
    case 'functions':
      out.push('# API 函数', '');
      for (const e of DOC_FUNCTIONS) out.push(entryMarkdown(e, '##'));
      break;
    case 'types':
      out.push('# 数据类型', '');
      for (const e of DOC_TYPES) out.push(entryMarkdown(e, '##'));
      break;
    case 'crops':
      out.push('# 作物一览', '');
      for (const e of cropDocEntries()) out.push(entryMarkdown(e, '##'));
      break;
    case 'rules':
      out.push('# 规则', '');
      for (const s of DOC_RULES) {
        out.push(`## ${s.title}`, '');
        out.push(...s.paragraphs.map((p) => plain(p)), '');
      }
      break;
    case 'all':
      out.push(sectionMarkdown('overview'));
      out.push(sectionMarkdown('operations'));
      out.push(sectionMarkdown('functions'));
      out.push(sectionMarkdown('types'));
      out.push(sectionMarkdown('crops'));
      out.push(sectionMarkdown('rules'));
      break;
    default:
      throw new Error(`未知文档章节: ${section}`);
  }
  return out.join('\n');
}

/** 可用的文档章节 id */
export const DOC_SECTIONS = [
  'overview',
  'operations',
  'functions',
  'types',
  'crops',
  'rules',
  'all',
] as const;
export type DocSectionId = (typeof DOC_SECTIONS)[number];
