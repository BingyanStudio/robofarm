// 地块与作物的数据注册表。地块配置按"每种地块一个文件"放在 tiles/ 目录
// (继承 BaseTile, 见下); 作物配置按"每种作物一个文件"放在 crops/ 目录
// (继承 BaseCrop, 见下), 这里只做汇总。
import {
  CropData,
  CropState,
  CropType,
  GrownEffectContext,
  GrowthEffectContext,
  HarvestEffectContext,
  MaturityEffectContext,
  Tile,
  TileCropEventContext,
  TileType,
  WorldState,
} from './types';
import { INITIAL_TILE_FERTILITY, MAX_TILE_FERTILITY } from './config';
import { thirstSchedule } from './thirst';
import { weatherAt } from './weather';
import { Soil } from './tiles/soil';
import { Water } from './tiles/water';
import { Sand } from './tiles/sand';
import { Salt } from './tiles/salt';
import { Strawberry } from './crops/strawberry';
import { Grape } from './crops/grape';
import { Wheat } from './crops/wheat';
import { Lotus } from './crops/lotus';
import { Pumpkin } from './crops/pumpkin';
import { Melon } from './crops/melon';
import { MilkVetch } from './crops/milk-vetch';
import { Shiitake } from './crops/shiitake';
import { Daffodil } from './crops/daffodil';
import { Cactus } from './crops/cactus';
import { Coffee } from './crops/coffee';
import { Tea } from './crops/tea';
import { Apple } from './crops/apple';

export { BaseTile } from './tiles/base';
export { BaseCrop } from './crops/base';

export interface TileTypeConfig {
  type: TileType;
  name: string;
  /** 地块简介 (手册/文档展示用) */
  description: string;
  /** 无人机能否在该地块取水 */
  canCollectWater: boolean;
  /** 种植在该地块上时的生长周期倍率 (沙地 ×3 / 盐碱地 ×1.5, 由 BaseCrop.growCycles() 消费) */
  growthFactor: number;
  /** 种植在该地块上时的浇水次数倍率 (盐碱地 ×2, 由 BaseCrop.thirstCount() 消费) */
  thirstFactor: number;
  /** 无作物时的地块贴图名 (public/sprites/<name>.svg) */
  sprite: string;
  /** 有作物时的地块贴图名; 无则与 sprite 相同 */
  spriteWithCrop: string;
  /** 无贴图时程序化绘制的底色 */
  color: string;
  /**
   * 作物种下时执行: 引擎在作物种到该地块上后调用 (包括范围种植与香菇扩散)。
   * 多数地块不声明 (无特效)。
   */
  onCropPlanted?: (ctx: TileCropEventContext) => void;
  /**
   * 作物浇水时执行: 引擎在给该地块上的缺水作物浇水后调用 (包括行/列浇水与
   * 水仙的自动浇水)。多数地块不声明 (无特效)。
   */
  onCropWatered?: (ctx: TileCropEventContext) => void;
  /**
   * 作物收获时执行: 引擎在收获该地块上的作物后调用 (包括行/列收割)。
   * 如土地的沙漠化 (tiles/soil.ts)。多数地块不声明 (无特效)。
   */
  onCropHarvested?: (ctx: TileCropEventContext) => void;
}

/**
 * 地块注册表。每种地块是 tiles/<type>.ts 里的一个类 (继承 BaseTile),
 * 这里统一实例化; 通用默认值 (canCollectWater=false, growthFactor=1, thirstFactor=1)
 * 放在基类, 特殊地块重写 (水池取水 / 沙地 ×3 / 盐碱地 ×1.5 且浇水 ×2)。
 */
export const CHANGEABLE_TILE_TYPES: readonly TileType[] = [
  TileType.Soil,
  TileType.Water,
  TileType.Sand,
];

export function isChangeableTileType(v: unknown): v is TileType {
  return typeof v === 'string' && (CHANGEABLE_TILE_TYPES as readonly string[]).includes(v);
}

export const TILES: Record<TileType, TileTypeConfig> = {
  [TileType.Soil]: new Soil(),
  [TileType.Water]: new Water(),
  [TileType.Sand]: new Sand(),
  [TileType.Salt]: new Salt(),
};

/** 单次收获阶段配置 (多阶段/无限收获作物使用) */
export interface HarvestStage {
  /** 本阶段基础生长周期 */
  cycles: number;
  /** 本次收获收益 */
  value: number;
  /** 本次收获的肥力消耗 (省略时沿用作物 fertilityCost; 负数恢复肥力) */
  fertilityCost?: number;
  /**
   * 本阶段基础缺水次数 (土地上的次数, 受地块浇水倍率影响);
   * 省略时沿用作物 thirstCountBase / thirstCount。
   */
  thirstCount?: number;
  /**
   * 本阶段生长/缺水期间固定使用的贴图阶段 (1-based 文件序号, 如葡萄第二茬用 3 表示 grape_3);
   * 成熟时仍显示最终贴图。
   */
  growSprite?: number;
}

export interface CropTypeConfig {
  type: CropType;
  name: string;
  /** 作物简介 (API 手册展示用) */
  description: string;
  /**
   * 是否可以种植在指定地块上 (替代原 habitats): 由子类实现, 检查 Tile 类型
   * (如 Lotus 只种在水池) 以及需要时的肥力等条件, 基类不判断。
   */
  canPlant(tile: Tile): boolean;
  /**
   * 种植条件的人类可读描述 (如 "土地 / 沙地"、"仅土地"、"土地 (肥力 < 6)"),
   * 与 canPlant 保持一致; API 手册 (cropDocEntries) 用它拼接作物的可种描述。
   */
  canPlantDesc: string;
  /**
   * 肥力消耗: 收获时若脚下是土地则扣除该值 (负数 = 为土地恢复肥力)。
   * 基类默认 0。
   */
  fertilityCost: number;
  /** 种植成本 */
  plantCost: number;
  /** 成熟后收获所得 */
  value: number;
  /** 基准生长周期 (土地上的回合数; 前端贴图进度也用它) */
  growCyclesBase: number;
  /**
   * 实际生长周期: 返回种植在指定地块上的实际生长回合数。
   * 默认实现 (BaseCrop) 按地块 growthFactor 计算 (沙地 ×3 向下取整),
   * 需要特殊周期计算的作物可重写此函数。
   */
  growCycles(tile: Tile, world: WorldState): number;
  /**
   * 总缺水次数: 默认 thirstCountBase × 地块浇水倍率 (盐碱地 ×2), 由 BaseCrop
   * 实现, 子类可按需重写。
   */
  thirstCount(tile: Tile, world: WorldState): number;
  /**
   * 基准总缺水次数 (土地上的次数): 整个生长周期内总共需要浇水的次数,
   * 0 表示无需浇水。缺水时机在种植时按周期与次数确定性排布 (见 thirst.ts)。
   */
  thirstCountBase: number;
  /**
   * 统计图表语义色 (饼图 / 进度条 / 图例共用, 由前端消费)。
   * 原前端 stats.ts 的 CROP_COLORS 迁入各作物自己的文件。
   */
  color: string;
  /** 是否无限重复最后收获阶段 */
  repeatHarvest: boolean;
  /** 每次收获为操作无人机恢复的能量 (0 = 无) */
  harvestEnergyGain: number;
  harvestStages(): readonly HarvestStage[];
  stageCycles(stageIndex: number, tile: Tile, world: WorldState): number;
  stageThirstCount(stageIndex: number, tile: Tile, world: WorldState): number;
  harvestValue(stageIndex: number): number;
  stageFertilityCost(stageIndex: number): number;
  nextHarvestStage(stageIndex: number): number | null;
  harvestsRemaining(stageIndex: number): number | null;
  /**
   * 成熟特效: 作物成熟时执行的函数 (定义在作物自己的文件里, 引擎直接调用)。
   * 多数作物不声明 (无特效)。
   */
  onGrown?: (ctx: MaturityEffectContext) => void;
  /**
   * 成熟后每回合特效: 作物处于 Grown 状态时每个回合都会执行的函数
   * (定义在作物自己的文件里, 引擎直接调用)。如香菇的扩散。
   * 多数作物不声明 (无特效)。
   */
  grownUpdate?: (ctx: GrownEffectContext) => void;
  /**
   * 生长特效: 作物生长中的每个回合都会执行的函数 (定义在作物自己的文件里, 引擎直接调用)。
   * 多数作物不声明 (无特效)。
   */
  growUpdate?: (ctx: GrowthEffectContext) => void;
  /**
   * 收获特效: 作物被收获时执行的函数 (定义在作物自己的文件里, 引擎直接调用)。
   * 如仙人掌: 收获后把脚下地块转为土地。多数作物不声明 (无特效)。
   */
  onHarvested?: (ctx: HarvestEffectContext) => void;
}

/**
 * 作物注册表 (与 agent/CROP.md 对应)。
 * 注意: 作物代码名 (CropType) 与贴图名一致 (public/sprites/crop/<type>_<n>.avif)。
 * 每种作物是 crops/<type>.ts 里的一个类 (继承 BaseCrop), 这里统一实例化。
 */
export const CROPS: Record<CropType, CropTypeConfig> = {
  [CropType.Strawberry]: new Strawberry(),
  [CropType.Grape]: new Grape(),
  [CropType.Wheat]: new Wheat(),
  [CropType.Lotus]: new Lotus(),
  [CropType.Pumpkin]: new Pumpkin(),
  [CropType.Melon]: new Melon(),
  [CropType.MilkVetch]: new MilkVetch(),
  [CropType.Shiitake]: new Shiitake(),
  [CropType.Daffodil]: new Daffodil(),
  [CropType.Cactus]: new Cactus(),
  [CropType.Coffee]: new Coffee(),
  [CropType.Tea]: new Tea(),
  [CropType.Apple]: new Apple(),
};

export function isCropType(v: unknown): v is CropType {
  return typeof v === 'string' && v in CROPS;
}

export function cropConfig(type: CropType): CropTypeConfig {
  return CROPS[type];
}

/**
 * 作物可种植的地块类型 (由 canPlant 对每种地块逐一探测得出, 供文档/MCP 展示)。
 * 探测时土地按初始肥力计算。
 */
export function plantableTiles(cfg: CropTypeConfig): TileType[] {
  return Object.values(TileType).filter((tt) => {
    if (tt !== TileType.Soil) {
      return cfg.canPlant({ type: tt, crop: null });
    }
    // 土地允许带肥力条件 (如西瓜要求肥力 > 5), 只要存在可种植肥力就视为可种在土地
    for (let fertility = 0; fertility <= MAX_TILE_FERTILITY; fertility++) {
      if (cfg.canPlant({ type: tt, crop: null, fertility })) return true;
    }
    return cfg.canPlant({ type: tt, crop: null, fertility: INITIAL_TILE_FERTILITY });
  });
}

/**
 * 初始化/重置作物某一收获阶段的生长状态。
 * 首阶段 (initial=true) 应用种植天气: 下雨周期 75% 向上取整, 烈日缺水次数 +1 (并保留到后续阶段);
 * 后续阶段只按地块倍率计算阶段周期, 不重复套用种植天气。
 */
export function initializeCropStage(
  crop: CropData,
  world: WorldState,
  tile: Tile,
  stageIndex: number,
  initial: boolean,
): void {
  const cfg = cropConfig(crop.type);
  const weather = weatherAt(world.weather, world.turn + 1);
  let cycles = cfg.stageCycles(stageIndex, tile, world);
  if (initial && weather === 'rain') cycles = Math.ceil(cycles * 0.75);
  if (initial) crop.thirstBonus = weather === 'heat' ? 1 : 0;
  const thirstCount = cfg.stageThirstCount(stageIndex, tile, world) + (crop.thirstBonus ?? 0);
  crop.harvestStage = stageIndex;
  crop.state = CropState.Growing;
  crop.growthRemaining = cycles;
  crop.thirstAt = thirstSchedule(cycles, thirstCount);
  crop.thirstsDone = 0;
}

/** 按作物配置生成种植数据 (生长周期与缺水时机); 玩家种植与香菇扩散共用。 */
export function createCropData(world: WorldState, tile: Tile, crop: CropType): CropData {
  const data: CropData = {
    type: crop,
    state: CropState.Growing,
    growthRemaining: 0,
  };
  initializeCropStage(data, world, tile, 0, true);
  return data;
}

/** 作物在某一时刻对外暴露的计数 (Grown 为 0, Growing/Thirsty 为剩余回合数) */
export function cropInfo(
  type: CropType,
  state: CropState,
  growthRemaining: number,
  harvestStage = 0,
) {
  const cfg = cropConfig(type);
  return {
    type,
    state,
    cyclesToGrown: state === CropState.Grown ? 0 : Math.max(0, growthRemaining),
    harvestsDone: Math.max(0, harvestStage),
    harvestsRemaining: cfg.harvestsRemaining(Math.max(0, harvestStage)),
  };
}
