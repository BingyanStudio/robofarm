// 生成主菜单封面演示回放 (packages/frontend/public/showcase.json)。
// 使用当前引擎与限时挑战地图/天气机制, 录制一局 500 回合的单人演示。
// 运行: bun run showcase
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const {
  GameController,
  ReplayRecorder,
  replayEvents,
  createSingleWorldFromMap,
  CROPS,
  GAME_VERSION,
} = require('../packages/shared/dist/index.js');

const MAX_TURNS = 500;
const PLAYER_NAME = '玩家';
const OUTPUT = join(__dirname, '../packages/frontend/public/showcase.json');

// 7x7 展示地图: 水池靠近出生点, 四周分布沙地与盐碱地, 中心 (3,3) 为土地。
const SHOWCASE_MAP = ['s.s....', '...~~..', '...~~aa', '.....a.', 's....a.', '.s.....', '....s..'];

// 平滑天气计划: 前 240 回合穿插 4 段恶劣天气, 其余晴朗。
const WEATHER_SEGMENTS = [
  ['clear', 28],
  ['rain', 35],
  ['clear', 20],
  ['heat', 40],
  ['clear', 20],
  ['dust', 35],
  ['clear', 22],
  ['rain', 40],
];

function buildWeather(maxTurns) {
  const schedule = [];
  for (const [weather, turns] of WEATHER_SEGMENTS) {
    for (let i = 0; i < turns && schedule.length < maxTurns; i++) schedule.push(weather);
  }
  while (schedule.length < maxTurns) schedule.push('clear');
  return schedule;
}

const SHOWCASE_CHALLENGE = {
  id: 'showcase',
  kind: 'special',
  title: '封面演示',
  description: '当前机制的 500 回合单人展示对局: 新作物、多阶段收获、天气与无人机协作。',
  startAt: 0,
  endAt: 0,
  maxTurns: MAX_TURNS,
  preset: '展示农场',
  map: SHOWCASE_MAP,
  weather: buildWeather(MAX_TURNS),
  source: 'imported',
};

const CROP_COST = {
  strawberry: 0,
  grape: 20,
  wheat: 30,
  lotus: 30,
  pumpkin: 300,
  melon: 1000,
  milk_vetch: 100,
  shiitake: 80,
  daffodil: 150,
  cactus: 80,
  coffee: 200,
  tea: 120,
  apple: 400,
};

/*
 * 展示农场的地块安排: 左半区由初始无人机打理, 攒够 4000 金钱后雇佣第二架无人机
 * 接管右半区。每块地指定首选作物; 地块类型改变 (沙尘/仙人掌) 时自动回退。
 */
const PLOTS = [
  // 左半区 (x <= 3)
  { x: 3, y: 3, crop: 'grape' },
  { x: 2, y: 3, crop: 'apple' },
  { x: 1, y: 4, crop: 'pumpkin' },
  { x: 0, y: 3, crop: 'wheat' },
  { x: 2, y: 2, crop: 'coffee' },
  { x: 2, y: 4, crop: 'milk_vetch' },
  { x: 0, y: 5, crop: 'grape' },
  { x: 1, y: 6, crop: 'shiitake' },
  { x: 2, y: 0, crop: 'cactus', after: 'coffee' },
  { x: 0, y: 4, crop: 'cactus', after: 'coffee' },
  { x: 3, y: 1, crop: 'lotus' },
  // 右半区 (x >= 4)
  { x: 4, y: 3, crop: 'apple' },
  { x: 4, y: 4, crop: 'coffee' },
  { x: 5, y: 5, crop: 'pumpkin' },
  { x: 6, y: 3, crop: 'wheat' },
  { x: 6, y: 4, crop: 'coffee' },
  { x: 4, y: 5, crop: 'grape' },
  { x: 5, y: 1, crop: 'grape' },
  { x: 6, y: 5, crop: 'shiitake' },
  { x: 5, y: 2, crop: 'cactus', after: 'coffee' },
  { x: 5, y: 3, crop: 'tea' },
  { x: 5, y: 4, crop: 'tea' },
  { x: 6, y: 2, crop: 'tea' },
  { x: 4, y: 6, crop: 'cactus', after: 'grape' },
  { x: 4, y: 2, crop: 'daffodil' },
];

function keyOf(x, y) {
  return `${x},${y}`;
}

function plotZone(plot) {
  return plot.x <= 3 ? 0 : 1;
}

const PLOT_MAP = new Map();
for (const plot of PLOTS) {
  const key = keyOf(plot.x, plot.y);
  if (!PLOT_MAP.has(key)) PLOT_MAP.set(key, plot);
}

const COLLECTION_WATER = [
  { x: 3, y: 2, zone: 0 },
  { x: 4, y: 1, zone: 1 },
];

const SPREAD_SHOWCASE = new Set(['1,6', '6,5']);

function inZone(zone, x) {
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

function fallbackByTile(tile, view) {
  const money = view.money;
  if (tile.type === 'sand') {
    if (CROP_COST.cactus <= money) return 'cactus';
    return CROP_COST.grape <= money ? 'grape' : 'strawberry';
  }
  if (tile.type === 'soil') {
    if (CROP_COST.grape <= money) return 'grape';
    return 'strawberry';
  }
  return null;
}

function cropChoiceAt(x, y, tile, view, saving, zone) {
  if (saving) return null;
  const money = view.money;
  const plot = PLOT_MAP.get(keyOf(x, y));
  if (!plot) return null;
  if (plotZone(plot) !== zone) return null;
  const target = plot.crop;
  if (canPlantCrop(target, tile) && CROP_COST[target] <= money) return target;
  if (plot.after && canPlantCrop(plot.after, tile) && CROP_COST[plot.after] <= money) {
    return plot.after;
  }
  if (canTypePlant(target, tile.type)) return null;
  if (plot.after && canTypePlant(plot.after, tile.type)) return null;
  return fallbackByTile(tile, view);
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

function isHarvestReady(crop, key, view, shiitakeSeen) {
  if (crop.state !== 'grown') return false;
  if (crop.type !== 'shiitake' || !SPREAD_SHOWCASE.has(key)) return true;
  const firstSeen = shiitakeSeen.get(key);
  if (firstSeen === undefined) {
    shiitakeSeen.set(key, view.turn);
    return false;
  }
  return view.turn - firstSeen >= 5;
}

function countLineState(view, center, zone, cropState, shiitakeSeen, excludeShiitake) {
  let row = 0;
  let col = 0;
  let rowHasShiitake = false;
  let colHasShiitake = false;
  for (const pos of linePositions(center, 'row', view, zone)) {
    const crop = cropAtView(view, pos);
    if (!crop) continue;
    if (excludeShiitake && crop.type === 'shiitake') {
      rowHasShiitake = true;
      continue;
    }
    if (cropState === 'grown') {
      if (isHarvestReady(crop, keyOf(pos[0], pos[1]), view, shiitakeSeen)) row++;
    } else if (crop.state === cropState) {
      row++;
    }
  }
  for (const pos of linePositions(center, 'col', view, zone)) {
    const crop = cropAtView(view, pos);
    if (!crop) continue;
    if (excludeShiitake && crop.type === 'shiitake') {
      colHasShiitake = true;
      continue;
    }
    if (cropState === 'grown') {
      if (isHarvestReady(crop, keyOf(pos[0], pos[1]), view, shiitakeSeen)) col++;
    } else if (crop.state === cropState) {
      col++;
    }
  }
  return {
    row: rowHasShiitake ? 0 : row,
    col: colHasShiitake ? 0 : col,
  };
}

function zoneHasThirstyCrop(view, zone) {
  for (let y = 0; y < view.map.height; y++) {
    for (let x = 0; x < view.map.width; x++) {
      if (!inZone(zone, x)) continue;
      if (tileAtView(view, x, y)?.crop?.state === 'thirsty') return true;
    }
  }
  return false;
}

function zoneHasCrop(view, zone) {
  for (let y = 0; y < view.map.height; y++) {
    for (let x = 0; x < view.map.width; x++) {
      if (!inZone(zone, x)) continue;
      if (tileAtView(view, x, y)?.crop) return true;
    }
  }
  return false;
}

function collectionWaterTiles(view, zone) {
  const out = [];
  for (const spot of COLLECTION_WATER) {
    if (spot.zone !== zone) continue;
    const tile = tileAtView(view, spot.x, spot.y);
    if (tile?.type === 'water' && !tile.crop) out.push([spot.x, spot.y]);
  }
  return out;
}

function findNewDroneSpot(view) {
  const candidates = [
    [4, 0],
    [5, 0],
    [6, 0],
    [4, 5],
    [6, 6],
    [5, 6],
  ];
  const occupied = new Set(view.drones.map((d) => keyOf(d.position[0], d.position[1])));
  for (const [x, y] of candidates) {
    const tile = tileAtView(view, x, y);
    if (!tile || tile.crop || occupied.has(keyOf(x, y))) continue;
    if (tile.type === 'water') continue;
    return [x, y];
  }
  for (let y = 0; y < view.map.height; y++) {
    for (let x = 4; x < view.map.width; x++) {
      const tile = tileAtView(view, x, y);
      if (!tile || tile.crop || occupied.has(keyOf(x, y))) continue;
      if (tile.type !== 'water') return [x, y];
    }
  }
  return null;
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
  let requestedSecondDrone = false;
  const shiitakeSeen = new Map();
  // 前 320 回合扩张左半区农场并攒钱, 之后暂停种植直到买下第二架无人机。
  const saveFromTurn = 320;

  return {
    async runTurn(droneId, view) {
      const hasSecond = view.drones.length >= 2;
      const zone = hasSecond ? (droneId === 0 ? 0 : 1) : 0;
      const self = view.self;
      const [cx, cy] = self.position;
      const tile = tileAtView(view, cx, cy);
      const money = view.money;

      if (droneId === 0 && !hasSecond && !requestedSecondDrone && money >= 4000) {
        const spot = findNewDroneSpot(view);
        if (spot) {
          requestedSecondDrone = true;
          return { operation: { type: 'newDrone', at: spot }, durationMs: 0, logs: [] };
        }
      }
      const saving = !hasSecond && view.turn >= saveFromTurn;

      const crop = tile?.crop ?? null;
      if (crop) {
        const key = keyOf(cx, cy);
        if (crop.state === 'grown') {
          if (!isHarvestReady(crop, key, view, shiitakeSeen)) {
            // 让展示用香菇成熟后停留几回合完成扩散
          } else {
            const counts = countLineState(view, [cx, cy], zone, 'grown', shiitakeSeen, true);
            const bestAxis = counts.row >= counts.col ? 'row' : 'col';
            const bestCount = Math.max(counts.row, counts.col);
            if (bestCount >= 2) {
              if (self.energy < 4) {
                return { operation: { type: 'charge' }, durationMs: 0, logs: [] };
              }
              return {
                operation: { type: bestAxis === 'row' ? 'harvestRow' : 'harvestCol' },
                durationMs: 0,
                logs: [],
              };
            }
            if (crop.type === 'shiitake' && SPREAD_SHOWCASE.has(key)) {
              shiitakeSeen.delete(key);
            }
            return { operation: { type: 'harvest' }, durationMs: 0, logs: [] };
          }
        } else if (crop.state === 'thirsty' && self.water > 0) {
          const counts = countLineState(view, [cx, cy], zone, 'thirsty', shiitakeSeen, true);
          const bestAxis = counts.row >= counts.col ? 'row' : 'col';
          const bestCount = Math.max(counts.row, counts.col);
          if (bestCount >= 2 && self.energy >= 3 && self.water >= 2) {
            return {
              operation: { type: bestAxis === 'row' ? 'waterRow' : 'waterCol' },
              durationMs: 0,
              logs: [],
            };
          }
          return { operation: { type: 'water' }, durationMs: 0, logs: [] };
        }
      } else if (tile) {
        if (tile.type === 'water') {
          const waterCrop = cropChoiceAt(cx, cy, tile, view, saving, zone);
          if (waterCrop && CROP_COST[waterCrop] <= money) {
            return { operation: { type: 'plant', crop: waterCrop }, durationMs: 0, logs: [] };
          }
          if (self.water < 5) {
            return { operation: { type: 'collectWater' }, durationMs: 0, logs: [] };
          }
        } else {
          if (tile.type === 'soil' && tile.fertility <= 2 && self.energy >= 3) {
            return { operation: { type: 'fertilize' }, durationMs: 0, logs: [] };
          }
          const choice = cropChoiceAt(cx, cy, tile, view, saving, zone);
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
                  const c = cropChoiceAt(x, y, t, view, saving, zone);
                  if (!c || CROP_COST[c] > money - total) {
                    ok = false;
                    break;
                  }
                  total += CROP_COST[c];
                  crops.push(c);
                }
                if (ok) {
                  return {
                    operation: { type: axis === 'row' ? 'plantRow' : 'plantCol', plants: crops },
                    durationMs: 0,
                    logs: [],
                  };
                }
              }
            }
            return { operation: { type: 'plant', crop: choice }, durationMs: 0, logs: [] };
          }
        }
      }

      const hasThirsty = zoneHasThirstyCrop(view, zone);
      let goal = null;
      let goalScore = Infinity;

      function consider(pos, priority) {
        if (!pos) return;
        if (pos[0] === cx && pos[1] === cy) return;
        const dist = Math.abs(pos[0] - cx) + Math.abs(pos[1] - cy);
        const score = priority * 1000 + dist;
        if (score < goalScore) {
          goalScore = score;
          goal = pos;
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
            if (isHarvestReady(c, keyOf(x, y), view, shiitakeSeen)) consider([x, y], 2);
          } else if (c?.state === 'thirsty' && self.water > 0) {
            consider([x, y], 3);
          } else if (!c) {
            const choice = cropChoiceAt(x, y, t, view, saving, zone);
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
    worldFactory: () =>
      createSingleWorldFromMap(
        SHOWCASE_CHALLENGE.map,
        SHOWCASE_CHALLENGE.maxTurns,
        SHOWCASE_CHALLENGE.weather,
      ),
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
    challenge: SHOWCASE_CHALLENGE,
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
