// 操作语义共用的辅助函数 (从 engine.ts 迁出, 供各操作类使用)。
import {
  CropState,
  CropType,
  DroneState,
  GameEvent,
  Position,
  TileType,
  WorldState,
} from '../types';
import { TILES, cropConfig, createCropData } from '../registry';
import { inBounds, isOwnHalfAt, orthNeighbors } from '../maps';

/** 以无人机为中心的行/列 3 格范围 (越界跳过) */
export function lineRangePositions(
  center: Position,
  axis: 'row' | 'col',
  world: WorldState,
): Position[] {
  const out: Position[] = [];
  const c = center[axis === 'row' ? 0 : 1];
  for (let i = c - 1; i <= c + 1; i++) {
    const pos: Position = axis === 'row' ? [i, center[1]] : [center[0], i];
    if (inBounds(world, pos)) out.push(pos);
  }
  return out;
}

/**
 * 间作: 若作物的四方向邻格至少有 2 个不同于自己种类的作物, 收获收益 +20% (向下取整)。
 */
export function intercroppingValue(
  world: WorldState,
  pos: Position,
  cropType: CropType,
  base: number,
): number {
  let diff = 0;
  for (const [nx, ny] of orthNeighbors(pos, world)) {
    const nb = world.map[ny][nx].crop;
    if (nb && nb.type !== cropType) diff++;
  }
  return diff >= 2 ? Math.floor(base * 1.2) : base;
}

/**
 * 尝试在指定格种植作物 (与单格 Plant 相同的判定: 地块适配 / 无作物 / 金钱足够)。
 * 成功时扣除成本并写入作物数据, 返回 true; 任一条件不满足则不改动任何状态, 返回 false。
 * 实际生长周期由作物自己的 growCycles(tile, world) 计算 (基类默认按地块倍率,
 * 特殊作物重写, 如香菇按场上数量)。
 * 种下后触发该地块的 onCropPlanted 回调。
 */
export function tryPlantAt(
  world: WorldState,
  drone: DroneState,
  pos: Position,
  crop: CropType,
  events: GameEvent[],
): boolean {
  const cfg = cropConfig(crop);
  const tile = world.map[pos[1]][pos[0]];
  if (!cfg.canPlant(tile)) return false;
  if (tile.crop) return false;
  const player = world.players[drone.player];
  if (player.money < cfg.plantCost) return false;
  player.money -= cfg.plantCost;
  // 实际周期 = 作物 growCycles(tile, world) (基类默认按地块倍率 (沙地 ×3) 向下取整);
  // 缺水次数 = 作物 thirstCount(tile, world) (基类默认按周期/间隔 × 地块浇水倍率);
  // 缺水时机 = 种植时确定性随机选取 (thirstAt, 保证回放一致)
  tile.crop = createCropData(world, tile, crop, pos, drone.player);
  // 地块的"作物种下"回调
  TILES[tile.type].onCropPlanted?.({ world, pos, crop: tile.crop, events });
  return true;
}

/** 收获指定格的成熟作物 (单格 Harvest 与行/列收割共用)。 */
export function harvestCropAt(
  world: WorldState,
  drone: DroneState,
  pos: Position,
  opts: { via?: 'row' | 'col'; requireOwnHalf?: boolean; events: GameEvent[] },
): { value: number; stole: boolean } | null {
  const tile = world.map[pos[1]][pos[0]];
  const crop = tile.crop;
  if (!crop || crop.state !== CropState.Grown) return null;
  const ownHalf = isOwnHalfAt(world, drone.player, pos);
  if (opts.requireOwnHalf && world.mode === 'combat' && !ownHalf) return null;
  const cfg = cropConfig(crop.type);
  const value = intercroppingValue(world, pos, crop.type, cfg.value);
  tile.crop = null;
  const stole = !opts.via && world.mode === 'combat' && !ownHalf;
  if (stole) drone.bounty += value;
  else world.players[drone.player].money += value;
  TILES[tile.type].onCropHarvested?.({ world, pos, crop, events: opts.events });
  cfg.onHarvested?.({ world, pos, crop, events: opts.events });
  opts.events.push({
    type: 'harvest',
    drone: drone.id,
    pos: [pos[0], pos[1]],
    value,
    stole,
    ...(opts.via ? { via: opts.via } : {}),
  });
  return { value, stole };
}

/** 给指定格缺水作物浇水 (单格/范围浇水与水仙自动浇水共用); 成功返回 true。 */
export function waterCropAt(
  world: WorldState,
  pos: Position,
  events: GameEvent[],
  droneId: number,
): boolean {
  const tile = world.map[pos[1]][pos[0]];
  const crop = tile.crop;
  if (!crop || crop.state !== CropState.Thirsty) return false;
  crop.state = CropState.Growing;
  TILES[tile.type].onCropWatered?.({ world, pos, crop, events });
  events.push({ type: 'water', drone: droneId, pos: [pos[0], pos[1]] });
  return true;
}

/** 给指定格土地施肥; 非土地返回 false。 */
export function fertilizeAt(
  world: WorldState,
  pos: Position,
  events: GameEvent[],
  droneId: number,
  gain: number,
): boolean {
  const tile = world.map[pos[1]][pos[0]];
  if (tile.type !== TileType.Soil) return false;
  tile.fertility = (tile.fertility ?? 0) + gain;
  events.push({ type: 'fertilize', drone: droneId, pos: [pos[0], pos[1]] });
  return true;
}
