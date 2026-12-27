import { describe, expect, it } from 'bun:test';
import { DOC_OPERATIONS, DOC_TYPES, DOC_RULES, cropDocEntries, tileDocEntries } from './docs';
import { OP_CLASSES, OPS, opApiName } from './ops';
import { CHANGE_TILE_COST, NEW_DRONE_COST } from './config';

describe('docs: 文档与操作注册表/配置一致', () => {
  it('每个已注册操作都有对应文档条目, 且文档不包含未知操作', () => {
    const documented = new Set(DOC_OPERATIONS.map((e) => e.name));
    for (const type of Object.keys(OP_CLASSES)) {
      expect(documented.has(opApiName(type))).toBe(true);
    }
    for (const name of documented) {
      expect(name in OPS).toBe(true);
    }
  });

  it('数值型说明从配置读取 (ChangeTile / NewDrone)', () => {
    const changeTile = DOC_OPERATIONS.find((e) => e.name === 'ChangeTile')!;
    expect(changeTile.desc).toContain(String(CHANGE_TILE_COST));
    expect(changeTile.desc).toContain('soil');
    expect(changeTile.desc).toContain('water');
    expect(changeTile.desc).toContain('sand');
    expect(changeTile.desc).not.toContain('salt');
    const newDrone = DOC_OPERATIONS.find((e) => e.name === 'NewDrone')!;
    expect(newDrone.desc).toContain(String(NEW_DRONE_COST));
  });

  it('类型与规则文档覆盖当前机制 (4 种地块 / 肥力 / 超时判死 / 执行耗时仲裁)', () => {
    const tileInfo = DOC_TYPES.find((e) => e.id === 'doc-TileInfo')!;
    expect(tileInfo.params?.join('\n')).toContain('fertility');
    expect(tileInfo.params?.join('\n')).toContain('salt');
    const rules = DOC_RULES.flatMap((s) => s.paragraphs).join('\n');
    expect(rules).toContain('盐碱地');
    expect(rules).toContain('肥力');
    expect(rules).toContain('执行耗时');
    expect(rules).toContain('抢先顺序');
    expect(rules).not.toContain('跳过回合');
  });
  it('4 种地块都有文档条目', () => {
    const tiles = tileDocEntries();
    expect(tiles.map((t) => t.id).sort()).toEqual([
      'tile-salt',
      'tile-sand',
      'tile-soil',
      'tile-water',
    ]);
    for (const t of tiles) {
      expect(t.desc.length).toBeGreaterThan(0);
      expect(t.params?.some((p) => p.startsWith('可种作物:'))).toBe(true);
      expect(t.facts?.length).toBeGreaterThanOrEqual(4);
      expect(t.facts?.some((f) => f.key === 'crops' && f.chips)).toBe(true);
    }
  });
  it('所有作物都有结构化属性与胶囊数据', () => {
    const crops = cropDocEntries();
    expect(crops.length).toBeGreaterThan(0);
    for (const c of crops) {
      expect(c.facts?.length).toBeGreaterThanOrEqual(5);
      expect(c.facts?.some((f) => f.key === 'cost' && f.icon === 'coin')).toBe(true);
      expect(c.facts?.some((f) => f.key === 'tiles' && (f.chips?.length ?? 0) > 0)).toBe(true);
      expect(c.params?.some((p) => p.startsWith('可种在:'))).toBe(true);
    }
    const grape = crops.find((c) => c.code === 'grape')!;
    expect(grape.facts?.find((f) => f.key === 'harvestCount')?.value).toBe('2 次');
    const first = grape.facts?.find((f) => f.key === 'firstHarvest');
    const later = grape.facts?.find((f) => f.key === 'laterHarvest');
    expect(first?.label).toBe('第一次收获');
    expect(later?.label).toBe('后续收获');
    expect(first?.metrics?.find((m) => m.label === '回合')?.value).toContain('15');
    expect(first?.metrics?.find((m) => m.label === '收益')?.value).toBe('20');
    expect(later?.metrics?.find((m) => m.label === '回合')?.value).toContain('10');
    expect(later?.metrics?.find((m) => m.label === '收益')?.value).toBe('40');
    expect(first?.metrics?.some((m) => m.label === '需水')).toBe(false); // 无需浇水时不显示需水指标
    // 西瓜可种在土地(肥力 > 5)与盐碱地, 不能遗漏带条件的土地
    const melon = crops.find((c) => c.code === 'melon')!;
    const melonTiles = melon.facts?.find((f) => f.key === 'tiles')?.chips ?? [];
    expect(melonTiles.map((c) => c.code)).toEqual(['soil', 'salt']);
    expect(melonTiles[0].label).toBe('土地(肥力 > 5)');
    const pumpkin = crops.find((c) => c.code === 'pumpkin')!;
    expect(pumpkin.facts?.find((f) => f.key === 'tiles')?.chips?.[0].label).toBe('土地(肥力 > 2)');
    const apple = crops.find((c) => c.code === 'apple')!;
    expect(apple.facts?.find((f) => f.key === 'harvestCount')?.value).toBe('8 次');
    const appleLater = apple.facts?.find((f) => f.key === 'laterHarvest');
    expect(appleLater?.metrics?.find((m) => m.label === '收益')?.value).toBe('200');
    expect(appleLater?.metrics?.find((m) => m.label === '肥力')?.value).toBe('消耗 1');
    const coffee = crops.find((c) => c.code === 'coffee')!;
    expect(coffee.facts?.find((f) => f.key === 'tiles')?.chips?.map((c) => c.code)).toEqual([
      'soil',
      'sand',
      'salt',
    ]);
  });
});
