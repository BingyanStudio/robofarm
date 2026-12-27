// 沙地: 种植时生长周期 ×3 (growthFactor 重写); 收获时易沙漠化 (引擎语义)。
import { TileType } from '../types';
import { BaseTile } from './base';

export class Sand extends BaseTile {
  readonly type = TileType.Sand;
  readonly description = '贫瘠的地块，只能种植少数耐旱作物；作物在这里的生长周期变为 3 倍。';
  readonly name = '沙地';
  readonly growthFactor = 3;
  readonly sprite = 'sand';
  readonly spriteWithCrop = 'sand_field';
  readonly color = '#d8c07c';
}
