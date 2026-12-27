// 香菇: 成熟后按 [上右下左] 顺序扩散 4 株, 生长周期固定 20 回合且无需浇水。
import { CropType, Position, Tile, TileType, WorldState } from '../types';
import type { GameEvent, GrownEffectContext, MaturityEffectContext } from '../types';
import { TILES, createCropData } from '../registry';
import { BaseCrop } from './base';

export class Shiitake extends BaseCrop {
  readonly type = CropType.Shiitake;
  readonly name = '香菇';
  readonly description = '成熟后向四周散播 4 株新香菇，少量恢复土地肥力，生长周期固定且无需浇水。';
  readonly plantCost = 80;
  readonly fertilityCost = -2;
  readonly value = 40;
  readonly growCyclesBase = 20;
  readonly thirstCountBase = 0; // 无需浇水
  readonly color = '#c0846a';

  canPlant(tile: Tile): boolean {
    return tile.type === TileType.Soil;
  }
  /** 种植条件描述 */
  readonly canPlantDesc = '土地';

  /** 成熟特效: 进入扩散期, 之后每回合按上右下左顺序扩散 1 株 (共 4 次) */
  onGrown({ crop }: MaturityEffectContext): void {
    crop.spreadLeft = 4;
  }

  /** 成熟后每回合按 上→右→下→左 顺序扩散 1 株小香菇, spreadLeft 到 0 停止 */
  grownUpdate({ world, pos, crop, events }: GrownEffectContext): void {
    if (!crop.spreadLeft || crop.spreadLeft <= 0) return;
    this.spawnShiitake(world, pos, 4 - crop.spreadLeft, events);
    crop.spreadLeft -= 1;
  }

  /**
   * 按方向序号 (0=上, 1=右, 2=下, 3=左) 在邻格种下一株新的香菇
   * (地块需为空且为土地; 越界或不可种植则放弃该方向)。
   */
  private spawnShiitake(
    world: WorldState,
    pos: Position,
    dirIndex: number,
    events: GameEvent[],
  ): void {
    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const;
    const [dx, dy] = dirs[dirIndex] ?? [0, 0];
    const nx = pos[0] + dx;
    const ny = pos[1] + dy;
    if (nx < 0 || nx >= world.map[0].length || ny < 0 || ny >= world.map.length) return;
    const tile = world.map[ny][nx];
    if (tile.crop || tile.type !== TileType.Soil) return;
    tile.crop = createCropData(world, tile, CropType.Shiitake);
    // 扩散种下同样触发地块的"作物种下"回调
    TILES[tile.type].onCropPlanted?.({ world, pos: [nx, ny], crop: tile.crop, events });
    events.push({ type: 'plant', drone: -1, pos: [nx, ny], crop: CropType.Shiitake });
  }
}
