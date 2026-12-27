// 生成主菜单封面演示回放 (packages/frontend/public/showcase.json)。
// 使用经典农场地图录制一局 500 回合的单人演示。
// 运行: bun run showcase
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const {
  GameController,
  ReplayRecorder,
  replayEvents,
  CROPS,
  GAME_VERSION,
} = require('../packages/shared/dist/index.js');

const MAX_TURNS = 500;
const PLAYER_NAME = '玩家';
const OUTPUT = join(__dirname, '../packages/frontend/public/showcase.json');

const CROP_COST = {
  strawberry: 0,
  grape: 20,
  wheat: 30,
};

/*
 * 经典农场 (7x7) 上的展示地块: 全部种植草莓 / 葡萄 / 小麦。
 */
const PLOTS = [
  // 左半区 (x <= 3)
  { x: 3, y: 3, crop: 'strawberry' },
  { x: 3, y: 2, crop: 'grape' },
  { x: 2, y: 4, crop: 'wheat' },
  { x: 3, y: 4, crop: 'grape' },
  { x: 1, y: 4, crop: 'strawberry' },
  { x: 3, y: 5, crop: 'wheat' },
  { x: 2, y: 5, crop: 'grape' },
  { x: 0, y: 5, crop: 'strawberry' },
  { x: 2, y: 6, crop: 'wheat' },
  { x: 1, y: 6, crop: 'grape' },
  { x: 0, y: 6, crop: 'strawberry' },
  // 右半区 (x >= 4)
  { x: 4, y: 3, crop: 'grape' },
  { x: 5, y: 3, crop: 'strawberry' },
  { x: 5, y: 2, crop: 'wheat' },
  { x: 6, y: 3, crop: 'strawberry' },
  { x: 6, y: 4, crop: 'wheat' },
  { x: 4, y: 6, crop: 'grape' },
  { x: 5, y: 6, crop: 'strawberry' },
  { x: 6, y: 6, crop: 'wheat' },
  { x: 6, y: 2, crop: 'grape' },
  { x: 4, y: 2, crop: 'strawberry' },
];

function keyOf(x, y) {
  return `${x},${y}`;
}

const PLOT_MAP = new Map();
for (const plot of PLOTS) {
  const key = keyOf(plot.x, plot.y);
  if (!PLOT_MAP.has(key)) PLOT_MAP.set(key, plot);
}

function inZone(zone, x) {
  if (zone === -1) return true;
  return zone === 0 ? x <= 3 : x >= 4;
}

function tileAtView(view, x, y) {
  return view.map.tiles[y]?.[x] ?? null;
}

function cropAtView(view, pos) {
  return tileAtView(view, pos[0], pos[1])?.crop ?? null;
}

function canPlantCrop(crop, tile) {
  if (!crop || !tile) return false;
  const tileObj = {
    type: tile.type,
    crop: null,
    ...(tile.type === 'soil' ? { fertility: tile.fertility ?? 0 } : {}),
  };
  return CROPS[crop].canPlant(tileObj);
}

function canTypePlant(crop, tileType) {
  const tileObj = {
    type: tileType,
    crop: null,
    ...(tileType === 'soil' ? { fertility: 5 } : {}),
  };
  return CROPS[crop].canPlant(tileObj);
}

function cropChoiceAt(x, y, tile, view) {
  const plot = PLOT_MAP.get(keyOf(x, y));
  if (!plot) return null;
  const target = plot.crop;
  if (canPlantCrop(target, tile) && CROP_COST[target] <= view.money) return target;
  if (canTypePlant(target, tile.type)) return null;
  return CROP_COST.strawberry <= view.money ? 'strawberry' : null;
}

function linePositions(center, axis, view, zone) {
  const width = view.map.width;
  const height = view.map.height;
  const out = [];
  const c = center[axis === 'row' ? 0 : 1];
  for (let i = c - 1; i <= c + 1; i++) {
    const pos = axis === 'row' ? [i, center[1]] : [center[0], i];
    const [x, y] = pos;
    if (x < 0 || x >= width || y < 0 || y >= height) continue;
    if (!inZone(zone, x)) continue;
    out.push(pos);
  }
  return out;
}

function countLineState(view, center, zone, cropState) {
  let row = 0;
  let col = 0;
  for (const pos of linePositions(center, 'row', view, zone)) {
    if (cropAtView(view, pos)?.state === cropState) row++;
  }
  for (const pos of linePositions(center, 'col', view, zone)) {
    if (cropAtView(view, pos)?.state === cropState) col++;
  }
  return { row, col };
}

function zoneHasCrop(view, zone, state) {
  for (let y = 0; y < view.map.height; y++) {
    for (let x = 0; x < view.map.width; x++) {
      if (!inZone(zone, x)) continue;
      const crop = tileAtView(view, x, y)?.crop;
      if (!crop) continue;
      if (!state || crop.state === state) return true;
    }
  }
  return false;
}

function collectionWaterTiles(view, zone) {
  const out = [];
  for (let y = 0; y < view.map.height; y++) {
    for (let x = 0; x < view.map.width; x++) {
      if (!inZone(zone, x)) continue;
      const tile = tileAtView(view, x, y);
      if (tile?.type === 'water' && !tile.crop) out.push([x, y]);
    }
  }
  return out;
}

function bfsStep(view, from, to) {
  if (from[0] === to[0] && from[1] === to[1]) return null;
  const key = (x, y) => y * view.map.width + x;
  const prev = new Map();
  const queue = [from];
  prev.set(key(from[0], from[1]), null);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  while (queue.length > 0) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= view.map.width || ny >= view.map.height) continue;
      const k = key(nx, ny);
      if (prev.has(k)) continue;
      prev.set(k, [x, y]);
      if (nx === to[0] && ny === to[1]) {
        let cur = [nx, ny];
        while (true) {
          const p = prev.get(key(cur[0], cur[1]));
          if (!p) return null;
          if (p[0] === from[0] && p[1] === from[1]) return cur;
          cur = p;
        }
      }
      queue.push([nx, ny]);
    }
  }
  return null;
}

function createShowcaseProgram() {
  const lastServiced = new Map();

  return {
    async runTurn(_droneId, view) {
      const markServed = (positions) => {
        for (const [x, y] of positions) lastServiced.set(keyOf(x, y), view.turn);
      };

      const zone = -1;
      const self = view.self;
      const [cx, cy] = self.position;
      const tile = tileAtView(view, cx, cy);
      const money = view.money;

      const crop = tile?.crop ?? null;
      if (crop) {
        if (crop.state === 'grown') {
          const counts = countLineState(view, [cx, cy], zone, 'grown');
          const bestAxis = counts.row >= counts.col ? 'row' : 'col';
          const bestCount = Math.max(counts.row, counts.col);
          if (bestCount >= 2) {
            if (self.energy < 4) {
              return { operation: { type: 'charge' }, durationMs: 0, logs: [] };
            }
            const positions =
              bestAxis === 'row'
                ? linePositions([cx, cy], 'row', view, zone)
                : linePositions([cx, cy], 'col', view, zone);
            markServed(positions);
            return {
              operation: { type: bestAxis === 'row' ? 'harvestRow' : 'harvestCol' },
              durationMs: 0,
              logs: [],
            };
          }
          markServed([[cx, cy]]);
          return { operation: { type: 'harvest' }, durationMs: 0, logs: [] };
        }
        if (crop.state === 'thirsty' && self.water > 0) {
          const counts = countLineState(view, [cx, cy], zone, 'thirsty');
          const bestAxis = counts.row >= counts.col ? 'row' : 'col';
          const bestCount = Math.max(counts.row, counts.col);
          if (bestCount >= 2 && self.energy >= 3 && self.water >= 2) {
            const positions =
              bestAxis === 'row'
                ? linePositions([cx, cy], 'row', view, zone)
                : linePositions([cx, cy], 'col', view, zone);
            markServed(positions);
            return {
              operation: { type: bestAxis === 'row' ? 'waterRow' : 'waterCol' },
              durationMs: 0,
              logs: [],
            };
          }
          markServed([[cx, cy]]);
          return { operation: { type: 'water' }, durationMs: 0, logs: [] };
        }
      } else if (tile) {
        if (tile.type === 'water') {
          if (self.water < 5) {
            return { operation: { type: 'collectWater' }, durationMs: 0, logs: [] };
          }
        } else {
          if (tile.type === 'soil' && tile.fertility <= 2 && self.energy >= 3) {
            markServed([[cx, cy]]);
            return { operation: { type: 'fertilize' }, durationMs: 0, logs: [] };
          }
          const choice = cropChoiceAt(cx, cy, tile, view);
          if (choice && CROP_COST[choice] <= money) {
            if (self.energy >= 3) {
              for (const axis of ['row', 'col']) {
                const positions = linePositions([cx, cy], axis, view, zone);
                if (positions.length !== 3) continue;
                const centerIndex = positions.findIndex((p) => p[0] === cx && p[1] === cy);
                if (centerIndex !== 1) continue;
                let total = 0;
                const crops = [];
                let ok = true;
                for (const [x, y] of positions) {
                  const t = tileAtView(view, x, y);
                  if (!t || t.crop) {
                    ok = false;
                    break;
                  }
                  const c = cropChoiceAt(x, y, t, view);
                  if (!c || CROP_COST[c] > money - total) {
                    ok = false;
                    break;
                  }
                  total += CROP_COST[c];
                  crops.push(c);
                }
                if (ok) {
                  markServed(positions);
                  return {
                    operation: { type: axis === 'row' ? 'plantRow' : 'plantCol', plants: crops },
                    durationMs: 0,
                    logs: [],
                  };
                }
              }
            }
            markServed([[cx, cy]]);
            return { operation: { type: 'plant', crop: choice }, durationMs: 0, logs: [] };
          }
        }
      }

      const hasThirsty = zoneHasCrop(view, zone, 'thirsty');
      let goal = null;
      let goalPriority = Infinity;
      let goalLast = Infinity;
      let goalDist = Infinity;

      function consider(pos, priority) {
        if (!pos) return;
        if (pos[0] === cx && pos[1] === cy) return;
        const dist = Math.abs(pos[0] - cx) + Math.abs(pos[1] - cy);
        const last = lastServiced.get(keyOf(pos[0], pos[1])) ?? -Infinity;
        if (
          priority < goalPriority ||
          (priority === goalPriority && (last < goalLast || (last === goalLast && dist < goalDist)))
        ) {
          goal = pos;
          goalPriority = priority;
          goalLast = last;
          goalDist = dist;
        }
      }

      if (self.water === 0 && hasThirsty) {
        for (const pos of collectionWaterTiles(view, zone)) consider(pos, 1);
      }

      for (let y = 0; y < view.map.height; y++) {
        for (let x = 0; x < view.map.width; x++) {
          if (!inZone(zone, x)) continue;
          const t = tileAtView(view, x, y);
          if (!t) continue;
          const c = t.crop;
          if (c?.state === 'grown') {
            consider([x, y], 2);
          } else if (c?.state === 'thirsty' && self.water > 0) {
            consider([x, y], 3);
          } else if (!c) {
            const choice = cropChoiceAt(x, y, t, view);
            if (choice && CROP_COST[choice] <= money) consider([x, y], 4);
          }
        }
      }

      if (!goal && self.water < 5 && zoneHasCrop(view, zone)) {
        for (const pos of collectionWaterTiles(view, zone)) consider(pos, 6);
      }

      if (goal) {
        const step = bfsStep(view, [cx, cy], goal);
        if (step) {
          return { operation: { type: 'move', to: step }, durationMs: 0, logs: [] };
        }
      }

      if (self.energy < 10 && zoneHasCrop(view, zone)) {
        return { operation: { type: 'charge' }, durationMs: 0, logs: [] };
      }
      return { operation: null, durationMs: 0, logs: [] };
    },
    dispose() {},
  };
}

async function main() {
  const recorder = new ReplayRecorder();
  const controller = new GameController({
    mode: 'single',
    maxTurns: MAX_TURNS,
    players: [
      {
        name: PLAYER_NAME,
        frame: 'normal',
        program: recorder.wrap(createShowcaseProgram(), 0),
      },
    ],
  });

  while (!controller.over) {
    const events = await controller.step();
    const end = events.find((e) => e.type === 'end');
    if (end && end.result.type === 'error') {
      throw new Error(`演示程序执行出错: ${end.result.message}`);
    }
    recorder.afterStep(events, controller.world.turn, controller.lastArbitration);
  }

  const money = controller.world.players[0].money;
  const file = recorder.buildFile({
    mode: 'single',
    maxTurns: MAX_TURNS,
    players: [PLAYER_NAME],
    result: { type: 'finished', money: [money] },
  });

  const replayEventsAll = await replayEvents(file);
  const lastSnapshot = replayEventsAll.filter((e) => e.type === 'snapshot').pop();
  const replayedMoney =
    lastSnapshot?.type === 'snapshot' ? lastSnapshot.state.players[0].money : null;
  if (replayedMoney !== money) {
    throw new Error(`回放校验失败: 录制 ${money}, 重放 ${replayedMoney}`);
  }
  const errors = replayEventsAll.filter((e) => e.type === 'end' && e.result.type === 'error');
  if (errors.length > 0) {
    throw new Error(`回放包含错误结束事件: ${JSON.stringify(errors)}`);
  }

  writeFileSync(OUTPUT, JSON.stringify(file, null, 2) + '\n');
  console.log(
    `showcase 已生成: version=${GAME_VERSION} 回合=${file.rounds.length} 最终金钱=${money} 文件=${OUTPUT}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
