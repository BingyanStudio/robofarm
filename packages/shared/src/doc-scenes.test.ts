import { describe, expect, it } from 'bun:test';
import { DOC_SCENES, docSceneById, docSceneCodeFor, simulateDocScene } from './doc-scenes';
import { DOC_OPERATIONS, DOC_RULES, cropDocEntries } from './docs';

describe('doc-scenes: 手册示例场景', () => {
  it('场景 id 唯一, 且与文档条目双向引用一致', () => {
    const ids = DOC_SCENES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    const allDocs = [...DOC_OPERATIONS, ...cropDocEntries()];
    const ops = new Map(allDocs.map((e) => [e.id, e]));
    for (const scene of DOC_SCENES) {
      expect(scene.docIds.length).toBeGreaterThan(0);
      for (const id of scene.docIds) {
        if (id.startsWith('rule:')) {
          const rule = DOC_RULES.find((r) => r.title === id.slice(5));
          expect(rule).toBeDefined();
          expect(rule?.sceneId).toBe(scene.id);
          continue;
        }
        const entry = ops.get(id);
        expect(entry).toBeDefined();
        expect(entry?.sceneId).toBe(scene.id);
      }
    }
    for (const entry of allDocs) {
      if (!entry.sceneId) continue;
      const scene = docSceneById(entry.sceneId);
      expect(scene).not.toBeNull();
      expect(scene?.docIds).toContain(entry.id);
    }
    for (const rule of DOC_RULES) {
      if (!rule.sceneId) continue;
      const scene = docSceneById(rule.sceneId);
      expect(scene).not.toBeNull();
      expect(scene?.docIds).toContain(`rule:${rule.title}`);
    }
    expect(DOC_SCENES.length).toBeGreaterThanOrEqual(8);
  });

  it('所有场景均能确定性模拟且不会以错误结束', async () => {
    for (const scene of DOC_SCENES) {
      const a = await simulateDocScene(scene);
      const b = await simulateDocScene(scene);
      // 默认 3 行 x 3 列; 竞技模式地图需要偶数宽度以保持镜像半场对称 (4 列 x 3 行)
      expect(a.initial.map.length).toBe(3);
      expect(a.initial.map[0].length).toBe(scene.world.mode === 'combat' ? 4 : 3);
      expect(a.turns.length).toBeGreaterThan(0);
      const end = a.turns.flat().find((e) => e.type === 'end');
      expect(end?.type === 'end' && end.result.type).toBe('finished');
      expect(JSON.stringify(a.turns)).toBe(JSON.stringify(b.turns));
    }
  });

  it('Teleport 场景产出带 teleport 标记的移动事件', async () => {
    const scene = docSceneById('teleport')!;
    const sim = await simulateDocScene(scene);
    const move = sim.turns.flat().find((e) => e.type === 'move' && e.teleport);
    expect(move?.type === 'move' && move.teleport).toBe(true);
    expect(move?.type === 'move' && move.to).toEqual([2, 2]);
  });

  it('Intercept 场景中 P2 以本地坐标拦截成功', async () => {
    const scene = docSceneById('intercept')!;
    const sim = await simulateDocScene(scene);
    const events = sim.turns.flat();
    const hit = events.find((e) => e.type === 'intercept');
    expect(hit).toBeDefined();
    expect(events.some((e) => e.type === 'stash')).toBe(false);
  });
  it('操作场景有示例代码且高亮行号合法, 作物场景不展示代码框', () => {
    for (const scene of DOC_SCENES) {
      const snippet = docSceneCodeFor(scene, scene.docIds[0]);
      if (!snippet) {
        // 作物演示与规则内嵌场景不展示右侧代码框
        expect(scene.id.startsWith('crop-') || scene.id === 'fertility-cycle').toBe(true);
        continue;
      }
      const lineCount = snippet.code.split('\n').length;
      expect(snippet.code.length).toBeGreaterThan(0);
      expect(snippet.highlightLines.length).toBeGreaterThan(0);
      for (const n of snippet.highlightLines) {
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(lineCount);
      }
      for (const docId of scene.docIds) {
        const perDoc = docSceneCodeFor(scene, docId);
        expect(perDoc).not.toBeNull();
        if (!perDoc) continue;
        for (const n of perDoc.highlightLines)
          expect(n).toBeLessThanOrEqual(perDoc.code.split('\n').length);
      }
    }
  });

  it('每个无人机操作都关联了示例场景', () => {
    for (const entry of DOC_OPERATIONS) {
      expect(entry.sceneId).toBeTruthy();
      const scene = docSceneById(entry.sceneId);
      expect(scene).not.toBeNull();
      expect(scene?.docIds).toContain(entry.id);
    }
  });

  it('示例代码单行不过长, 且 if 分支的 return 换行缩进', () => {
    for (const scene of DOC_SCENES) {
      for (const docId of [undefined, ...scene.docIds]) {
        const snippet = docSceneCodeFor(scene, docId);
        if (!snippet) continue;
        for (const line of snippet.code.split('\n')) {
          expect(line.length).toBeLessThanOrEqual(64);
          expect(line).not.toMatch(/^\s*if\s*\(.*\)\s*return\b/);
        }
      }
    }
  });

  it('消耗能量的操作按 充能 → 移位 → 执行 的顺序演示', () => {
    const energyOps: [string, number][] = [
      ['teleport', 2],
      ['water-row', 3],
      ['water-col', 3],
      ['plant-row', 3],
      ['plant-col', 3],
      ['harvest-row', 4],
      ['harvest-col', 4],
      ['intercept-row', 6],
      ['intercept-col', 6],
      ['change-tile', 3],
      ['fertilize', 3],
      ['fertilize-row', 8],
      ['fertilize-col', 8],
    ];
    for (const [id, cost] of energyOps) {
      const scene = docSceneById(id)!;
      expect(scene.world.drones[0]?.energy ?? 0).toBe(0);
      expect(scene.code).toContain('return new Charge();');
      expect(scene.code).toContain(`self.energy < ${cost}`);
      expect(scene.code).toContain('return new Move([');
      const turns = scene.scripts ?? {};
      const ordered = Object.keys(turns)
        .map(Number)
        .sort((a, b) => a - b)
        .flatMap((turn) => Object.values(turns[turn]).flat())
        .filter((op): op is NonNullable<typeof op> => op != null);
      const chargeCount = ordered.filter((op) => op.type === 'charge').length;
      expect(chargeCount).toBe(cost > 5 ? 2 : 1);
      const moveIdx = ordered.findIndex((op) => op.type === 'move');
      expect(moveIdx).toBeGreaterThanOrEqual(chargeCount);
      expect(ordered.slice(0, moveIdx).every((op) => op.type === 'charge')).toBe(true);
      const last = ordered[ordered.length - 1];
      expect(last.type).not.toBe('charge');
      expect(last.type).not.toBe('move');
      expect(moveIdx).toBeLessThan(ordered.length - 1);
    }
  });

  it('单回合场景也演示 移位 → 执行操作', () => {
    for (const id of ['charge', 'clear', 'intercept']) {
      const scene = docSceneById(id)!;
      const turns = scene.scripts ?? {};
      const ordered = Object.keys(turns)
        .map(Number)
        .sort((a, b) => a - b)
        .flatMap((turn) => Object.values(turns[turn]).flat())
        .filter((op): op is NonNullable<typeof op> => op != null);
      expect(ordered[0]?.type).toBe('move');
      expect(ordered[ordered.length - 1]?.type).not.toBe('move');
    }
  });

  it('浇水场景: 小麦在中心 (1,1), 水池在左侧 (0,1)', () => {
    const scene = docSceneById('water-cycle')!;
    expect(scene.world.map[1]?.[0]).toBe('~');
    expect(scene.world.map[1]?.[1]).toBe('.');
    expect(scene.world.crops?.[0]?.pos).toEqual([1, 1]);
    expect(scene.world.drones[0]?.pos).toEqual([0, 1]);
  });

  it('NewDrone 场景演示按 droneId 分别控制两架无人机', async () => {
    const scene = docSceneById('new-drone')!;
    expect(scene.code).toContain('droneId === 0');
    expect(scene.code).toContain('droneId === 1');
    const sim = await simulateDocScene(scene);
    const events = sim.turns.flat();
    expect(events.filter((e) => e.type === 'new-drone')).toHaveLength(1);
    const moves = events.filter((e) => e.type === 'move');
    expect(moves.map((m) => [m.drone, m.to])).toEqual([
      [0, [1, 0]],
      [1, [1, 2]],
    ]);
  });
  it('特殊作物示例场景演示其机制', async () => {
    const shiitake = await simulateDocScene(docSceneById('crop-shiitake')!);
    expect(shiitake.turns.flat().filter((e) => e.type === 'plant')).toHaveLength(4);

    const daffodil = await simulateDocScene(docSceneById('crop-daffodil')!);
    expect(daffodil.turns.flat().some((e) => e.type === 'water')).toBe(true);

    const milk = await simulateDocScene(docSceneById('crop-milk_vetch')!);
    const milkLast = milk.turns
      .flat()
      .filter((e) => e.type === 'snapshot')
      .pop();
    const milkCrop = milkLast?.type === 'snapshot' ? milkLast.state.map[0][1].crop : null;
    expect(milkCrop?.state).toBe('grown');

    const cactus = await simulateDocScene(docSceneById('crop-cactus')!);
    const cactusEvents = cactus.turns.flat();
    expect(cactusEvents.some((e) => e.type === 'move' && e.drone === 0 && e.to[0] === 1)).toBe(
      true,
    );
    const cactusLast = cactus.turns
      .flat()
      .filter((e) => e.type === 'snapshot')
      .pop();
    const tile = cactusLast?.type === 'snapshot' ? cactusLast.state.map[1][1] : null;
    expect(tile?.type).toBe('soil');
    expect(tile?.fertility).toBe(2);
  });
  it('肥力规则场景: 无人机先向下移动到作物上再收割, 西瓜变沙地/紫云英变盐碱地', async () => {
    const scene = docSceneById('fertility-cycle')!;
    expect(scene.world.drones.map((d) => d.pos)).toEqual([
      [0, 0],
      [2, 0],
    ]);
    const sim = await simulateDocScene(scene);
    const flat = sim.turns.flat();
    expect(flat.filter((e) => e.type === 'move').map((e) => e.to)).toEqual([
      [0, 1],
      [2, 1],
    ]);
    const last = flat.filter((e) => e.type === 'snapshot').pop();
    const state = last?.type === 'snapshot' ? last.state : null;
    expect(state?.map[1][0].type).toBe('sand');
    expect(state?.map[1][2].type).toBe('salt');
  });
});
