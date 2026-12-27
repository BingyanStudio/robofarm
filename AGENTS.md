# AGENTS.md

RoboFarm: 玩家编写 TypeScript 控制无人机的回合制农场游戏。设计文档在
[`agent/`](agent/AGENT.md) (游戏规则 / 前端 / 后端), 本文件补充实现层面的
非显而易见知识。

## 仓库结构 (Bun workspaces)

```
packages/shared   游戏核心, 纯 TS, 零平台依赖 (仅 esbuild-wasm)
packages/backend  Express + node:sqlite + ws
packages/frontend Vite + CodeMirror 6 + Canvas, 无框架 (原生 TS)
scripts/          verify-browser-sandbox.js 等开发辅助脚本
```

**构建顺序依赖**: frontend/backend 依赖 shared 的 dist (exports map: `.` 与
`./player` 两个入口)。开发 shared 时需 `bun run dev:shared` (tsc -w) 保持产物最新。
前端 vite.config.ts 将 `@robofarm/shared` 直接 alias 到 TS 源码 (无需重建 shared),
但 **backend 始终使用 shared 的 dist**, 改动 shared 后必须重新构建才能在后端生效。

## 命令

- `bun install` — 安装依赖 (唯一锁文件 `bun.lock`)。
- `bun run test` — shared + backend 的全部测试 (Bun test); backend 的 `test` 会先 build。
- `bun run build` — shared → backend (含 runner.worker.js 的 esbuild 打包) → frontend。
- `bun run package` — 构建 + 打包出独立部署目录 `release/` (见下文"发布版打包")。
  **每次修改完成后都要运行一次 `bun run package`**, 确认发布版构建未被改动破坏。
- `bun run dev:backend` (bun --watch, 端口 3001) / `bun run dev:frontend` (vite, 5173, 已代理 /auth /single /combat /ws)。
- 未配置 `GITHUB_CLIENT_ID` 时后端进入开发模式, 所有请求自动以 `local-dev` 登录。
- 工作区脚本统一用 `bun run --filter <pkg> <script>` 派发; `bun x --bun tsc/vite` 强制 CLI 也运行在 Bun 上。
- 不要重新引入 npm/package-lock 或 Node 运行时依赖 (项目工具链完全使用 Bun)。

## 发布版打包 (scripts/package.mjs)

`bun run package` 生成完全自包含的 `release/` (只需目标机安装 Bun, 无需 bun install):

- **server.cjs**: esbuild 把整个后端 (express + 全部服务) 打成单文件。
  关键技巧: `alias` 把 `esbuild-wasm` 指向其 **浏览器入口** (`lib/browser.js`),
  并以 `define` 注入 `process.env.ROBOFARM_EMBEDDED_WASM="1"`, 使
  `backend/src/index.ts` 用 `setWasmModule()` 在进程内加载 `release/esbuild.wasm`,
  不 spawn 子进程, 因此不需要 node_modules。
- **注意**: esbuild-wasm 浏览器入口在 Node 下需要 `globalThis.self` 垫片
  (index.ts 里设置) 且 `initialize({ wasmModule, worker: false })`
  (compile.ts 的 setWasmModule 分支)。
- **wasm 单独部署 (ESBUILD_WASM_URL)**: esbuild.wasm 过大时可放到另一台服务器,
  在 `.env` 配置 `ESBUILD_WASM_URL`。后端启动时 `loadCompilerWasm()` 从该 URL 下载
  并 `setWasmModule` (下载失败回退本地文件); `GET /config` 返回该 URL,
  前端 main.ts 启动时拉取并 `setWasmUrl()` (浏览器编译改从远程加载, 未配置保持同源
  /esbuild.wasm)。
- 其他文件: `runner/runner.worker.js` (沙箱, 经 node-program.ts 的
  `resolveWorkerPath()` 候选路径 `__dirname/runner/` 找到)、`public/` (前端产物,
  由 app.ts 的 `resolveFrontendDist()` 探测)、`start.sh`/`start.cmd`、`.env.example`。
- 改了打包逻辑后重新 `bun run package` 并启动 `release/start.sh` 冒烟验证
  (单人验证会走内嵌 wasm 编译路径, 竞技对战会走 release/runner/ 的 worker)。

## 容器化 (Dockerfile)

- 多阶段构建: 构建与运行阶段均使用 `oven/bun:1-slim`; 构建阶段
  `bun install --frozen-lockfile && bun run package` 生成 `release/`, 运行阶段只拷贝
  `release/` 并用 `bun /app/server.cjs` 启动 (不依赖 Node, 无需 node_modules)。
  对外单端口 3001 暴露全部服务:
  前端页面 / 后端 API / MCP (POST /mcp) / WS 直播。`.dockerignore` 排除 node_modules /
  dist / release / .env / data.db。
- **数据卷**: 容器内 `/data` (UID 1000) 为挂载点, 启动 cwd=/data →
  `data.db` 与 `.env` 都落在卷内 (db.ts 的 startCwd 在模块加载时捕获, 不会被
  index.ts 的 chdir 切走), 挂载 `-v 卷:/data` 即可持久化/备份。bind mount 需宿主目录
  对 UID 1000 可写。
- server.cjs 按 `__dirname` 解析 esbuild.wasm / runner / public, 必须放在 /app。
- **start.sh 尊重 pwd**: 不再 cd 到脚本目录, `.env` 从当前目录读取, `data.db` 也存当前目录。
  实现关键: db.ts 在模块加载时捕获 `startCwd` (此时尚未被 index.ts 的 chdir 切走),
  `getDbPath()` 用 `resolve(startCwd, DB_PATH ?? 'data.db')` 解析 —— 改这块要小心顺序。

## 核心设计: 前后端执行一致性

玩家代码在前端 (Web Worker) 与后端 (worker_threads + vm) 执行, 必须结果一致。
实现方式:

1. **编译**: `shared/src/compile.ts` 用 esbuild-wasm 将玩家代码与导出桩
   (`export const __robofarm_run = run`) 打包为 IIFE (globalName `__ROBOFARM__`,
   platform `browser`)。前后端用同一份代码, 产物完全一致。
2. **沙箱**: `packages/frontend/src/player-worker.ts` 用 `new Function(...参数表, 代码)`
   执行, 参数表把注入的 API 与要屏蔽的危险全局 (fetch/setTimeout/process 等)
   作为形参遮蔽。`packages/backend/src/runner/runner.worker.ts` 用
   `vm.createContext` + `vm.runInContext` 执行。
   **后端沙箱为安全边界, 勿直接向上下文注入宿主对象**: 那会经
   `getSelf.constructor.constructor` 等 constructor 链泄漏主 realm 的 `Function`
   (→ `process` → RCE)。现改为在上下文内用 bootstrap 脚本定义 API / 操作类 /
   console / performance (上下文 realm 对象, 类型/字段由 `OP_CLASSES` 推导), 宿主
   实现仅经闭包持有, API 返回值深拷贝为上下文对象, 宿主异常转为上下文 Error;
   同时 `codeGeneration: { strings: false, wasm: false }` 禁止上下文内动态代码,
   上下文全局对象原型置空。
3. **API**: `shared/src/player-api.ts` 的 `playerApiFactory(getView)` 前后端共用,
   每回合宿主传入 PlayerView 快照, API 函数只读快照 → 天然一致。
4. **超时语义 (重要)**: 单次 run() 限 `TIMEOUT_MS = 400ms`。超时/报错/内存超限
   → **该玩家程序被判死, 整局游戏以 error 结果提前结束** (不是跳过回合)。
   前端靠宿主侧看门狗 terminate worker; 后端用 `microtaskMode: 'afterEvaluate'`
   让微任务排空并计入 timeout (覆盖异步/Promise 死循环), 另有每回合宿主看门狗
   在 `NodeProgram.runTurn` 兜底 terminate worker。

## 核心设计: 竞技模式坐标镜像

- 地图 14×7, 左半 = 单人地图, 右半为镜像 (地图构造保证关于 x=6.5 对称)。
- P1 frame=`normal`, P2 frame=`mirror`: 双方都用"自己半场在左"的本地坐标系编程。
- `shared/src/view.ts`: `buildPlayerView(world, player, drone, frame)` 负责
  本地坐标转换; `GameController` 按操作 `OpField.kind === 'position'` 元数据统一把
  所有操作坐标字段 (Move/Teleport/Intercept/NewDrone 等) 从本地映射回绝对坐标。
- 前端渲染与回放一律使用**绝对坐标**; 观战/回放页可选 mirror 视角 (渲染器 `rx()`)。
- **不要破坏镜像对称**: 改地图 (maps.ts) 或新增水/地分布时, 竞技地图必须保持对称。

## 核心设计: 扩展机制 (禁止 if 硬编码特例)

- 地块/作物: `shared/src/registry.ts` 数据注册表 (`TILES` / `CROPS`)。
  地块配置: 每种地块一个 class (继承 `tiles/base.ts` 的 `BaseTile`), 字段:
  name、canCollectWater (基类默认 false, 水池重写为 true)、
  **growthFactor** (基类默认 1, 沙地重写 3 / 盐碱地 1.5, 作物基类
  `BaseCrop.growCycles()` 默认按它计算实际周期并向下取整)、
  **thirstFactor** (基类默认 1, 盐碱地重写 2 → 浇水次数 ×2, `BaseCrop.thirstCount()`
  消费)、sprite/spriteWithCrop (前端贴图名, 有作物时用 _field 变体)、
  color (程序化绘制兜底)、
  作物生命周期回调 (可选, 引擎在对应时机直接调用, 不 if 硬编码):
  **onCropPlanted** (种下, 含范围种植与香菇扩散) / **onCropWatered** (浇水,
  含行/列浇水与水仙自动浇水) / **onCropHarvested** (收获, 含行/列收割;
  如土地根据肥力判定沙漠化/盐碱化)。
  **土地肥力**: 仅土地持有 `Tile.fertility` (初始 INITIAL_TILE_FERTILITY=5,
  上限 MAX_TILE_FERTILITY=10), 可经 `getTile().fertility` 查询;
  收获作物时扣除该作物的 **fertilityCost** (负数 = 恢复肥力, 如紫云英 -4):
  肥力 < 0 → **沙漠化** (转沙地), 肥力 > 上限 → **盐碱化** (转盐碱地, 生长 ×1.5
  且浇水 ×2)。
  作物配置: 每种作物一个 class (继承 `crops/base.ts` 的 `BaseCrop`), 字段:
  **`canPlant(tile)`** (是否可种在该地块, 替代原 habitats, 基类不判断、子类实现,
  可检查肥力等)、`fertilityCost` (肥力消耗, 基类默认 0)、plantCost、value、
  `growCyclesBase` (基准周期, 前端贴图进度也用)、
  **`growCycles(tile, world)`** (实际周期: 基类默认按地块 growthFactor, 沙地 ×3;
  特殊作物重写, 如香菇 = growCyclesBase + 2×场上香菇数)、
  **`thirstCount(tile, world)`** (总缺水次数: 基类默认 thirstCountBase × 地块
  thirstFactor; 子类可重写, 如香菇随动态周期增减)、`thirstCountBase`
  (**基准总缺水次数, 0 = 无需浇水**, 如草莓)。
  **缺水机制**: 作物进入 Thirsty 后长期保持该状态、生长不推进,
  **不枯萎** (GAME.md 已取消枯萎设定), 浇水后从剩余进度继续生长。
  缺水次数在种植时按 thirstCount 动态计算 (CropData.thirstAt.length),
  **缺水时机 = 种植时随机选取** (rng.ts 的 pickThirstPoints): 基础随机性来自
  **游戏开始时随机取得的种子** (WorldState.rngSeed, 对玩家不可预测, 防止把随机
  机制硬编码进代码), 叠加 玩家/位置/作物/回合 使同局内各次种植互不相同;
  种子计入回放文件 (ReplayFile.seed), 回放用同一种子重推演, 保证一致。
  沙地 (周期 ×3) / 盐碱地 (×1.5 且浇水 ×2) 等调整过周期的作物缺水次数同步增加。
  当前地块: 土地 / 水池 / 沙地 / 盐碱地。
- 无人机操作: 玩家侧为**操作类** API (`Move` / `Teleport` / `Plant` / `CollectWater` /
  `Water` / `Harvest` / `Clear` / `Intercept` / `Charge` / `HarvestRow` / `HarvestCol` /
  `WaterRow` / `WaterCol` / `InterceptRow` / `InterceptCol` / `PlantRow` / `PlantCol` /
  `ChangeTile` / `Fertilize` / `FertilizeRow` / `FertilizeCol`,
  均继承 `DroneOperation`, 参数经构造函数传入),
  每个操作一个文件在 `shared/src/ops/` (继承 + 重写静态 `apply()` 实现语义),
  引擎按实例的 **`type` 字段**识别操作; 内部传输/引擎仍用判别联合 `InternalOperation`
  (`types.ts`), 由 `ops/index.ts` 的 `normalizeOp` 把类实例统一转换为纯对象
  (同时兼容 `{ type: ... }` 旧写法)。
  新增操作 = 在 `ops/` 新建操作类 (声明 `type` + 静态 `fields` + 重写静态 `apply`)
  + 在 `ops/index.ts` 的 `OP_CLASSES` 登记, 共两处, 引擎零改动。
- **能量机制**: DroneState.energy (上限 MAX_ENERGY=10, 初始 0), Charge 原地 +5;
  行/列范围操作消耗能量 (收割 4 / 浇灌 3 / 种植 3 / 拦截 6 / 施肥 8, 常量在 config.ts);
  Fertilize 消耗 FERTILIZE_COST=3 (非土地失败且不扣能量), 施肥 +FERTILIZE_GAIN=3 肥力;
  Teleport 消耗 ceil(欧氏距离) 能量 (尝试时即扣除, 仲裁失败不退还; 竞技模式只能
  在我方半场内传送, 与移动同走仲裁); ChangeTile 消耗 CHANGE_TILE_COST=3;
  NewDrone 消耗 NEW_DRONE_COST=4000 金钱 (上限 DRONE_LIMIT: 单人 2 / 竞技 3,
  GameInfo.droneLimit 可查)。
  行/列范围操作覆盖以无人机为中心的 3 格 (interceptZone 记录施法点 center);
  行/列收割仅限己方半场; 行/列拦截在回合结束结算。
  行/列种植 (PlantRow/PlantCol) 按 plants 数组顺序在 3 格内种植,
  跳过无法种植的格子 (地块不适配/已有作物/金钱不足) (PlantRow/PlantCol 静态
  `fields` 的 `crops` 字段 kind 校验)。
- 当前作物: 草莓 / 葡萄 / 小麦 (需水) / 荷花 (水生) / 南瓜 (需水) /
  西瓜 (成本 1000/收获 2000/80 周期) /
  紫云英 (成本 100/收获 120/30 周期, 每回合加速 1 株邻格, 收获恢复 4 点肥力) /
  香菇 (基础 20 周期, 实际周期 = 20 + 2×场上香菇数, 需水, 成熟后分 4 回合按上右下左扩散 onGrown) /
  水仙 (生长自动浇水 growUpdate) /
  仙人掌 (沙地/盐碱地, 15 周期且不受环境 debuff, 收获把脚下转为土地),
  完整属性见 agent/CROP.md, 数据在 `shared/src/crops/` (每种作物一个文件,
  基本属性 / 特殊效果 / 统计配色 `color` 都写在自己文件里), 由 registry.ts 汇总进 `CROPS`
  (改文档或加地块/作物 = 新建 tiles/ 或 crops/ 文件 + registry.ts 登记, 只改这两处)。
- **沙漠化 / 盐碱化 / 间作**: 收获作物时, 土地按扣除该作物 fertilityCost 后的
  肥力判定: < 0 → 沙漠化转沙地, > 上限 → 盐碱化转盐碱地 (作为**土地地块的
  `onCropHarvested` 回调** 实现, 见 tiles/soil.ts);
  若作物的四方向邻格有 ≥2 个不同种类作物,
  收获收益 +20% (向下取整, ops/helpers.ts `intercroppingValue`)。
- **成熟特效 (onGrown)**: 每种作物成熟时都会执行其挂接的特效 (多数作物不声明)。
  特效是作物配置上的**函数** (`crops/<type>.ts` 的 `onGrown` 字段), 引擎直接调用,
  无需按 id 查表 (原 engine.ts 的 `MATURITY_EFFECTS` 字典已移除)。
- **成熟后每回合特效 (grownUpdate)**: 作物处于 Grown 状态时每个回合都会执行
  (多数作物不声明)。香菇的扩散整体在 crops/shiitake.ts 实现: `onGrown` 设置
  `spreadLeft=4`, `grownUpdate` 每回合按上右下左扩散 1 株 (私有 spawnShiitake 在邻格
  种下新香菇, CropData.spreadLeft 字段到 0 停止)。
- **生长特效 (growUpdate)**: 与 onGrown 同构, 每个生长回合执行 (如 Daffodil 的自动浇水,
  每 3 周期按 上→右→下→左 给邻格缺水作物浇水, 一次/回合, 成熟失效), 处理器同样
  定义在各作物自己的文件里 (原 engine.ts 的 `GROWTH_EFFECTS` 字典已移除)。
- **收获特效 (onHarvested)**: 作物被收获时执行 (单格与行/列收割都触发),
  如仙人掌把脚下沙地/盐碱地转为土地 (肥力 2)。
- **动态生长周期**: 作物在 `growCycles(tile, world)` 里重写即可自定义实际周期
  (基类默认按地块 growthFactor, 沙地 ×3; 覆盖则忽略地块倍率), 如香菇的
  growCyclesBase + 2×场上香菇数 (engine/helpers 的 `tryPlantAt` 与香菇扩散都走它)。
- **ChangeTile**: 消耗 CHANGE_TILE_COST=3, 需上下左右有同类型地块 (orthNeighbors 检查),
  有作物的地块不可转换; 转为土地时肥力为 0; 按操作类方式注册
  (ops/change-tile.ts + ops/index.ts)。

## 核心设计: 单人模式 / 农业入门

- 路由: `#/single` 是二级菜单 (`screens/single-menu.ts`), `#/single/challenge`
  是原单人挑战 (`screens/single.ts`), `#/single/learn` 是关卡树,
  `#/single/learn?level=<id>` 是具体教程 (`screens/tutorial.ts`)。
- **挑战地图抽象**: `shared/src/single-challenge.ts` 的 `SINGLE_CHALLENGE`
  (id/name/maxTurns/createWorld) 是前后端共用地图来源; 后端验证也必须用它。
  未来换图 = 新增 challenge 并登记 `SINGLE_CHALLENGES`, 提升游戏版本;
  `ReplayFile.challengeId` (可选, 旧回放缺省 classic) 保证旧回放用录制地图重推演。
- **教程关卡**: `shared/src/tutorials.ts` 存放全部关卡 (ASCII 7x7 地图、
  初始无人机/肥力/预种植作物、固定 seed、目标、提示、初始代码)。目标判定是
  纯函数 `evaluateTutorialGoal(level, events)` (事件计数 + 最终快照)。
  新增关卡 = 在 `TUTORIAL_LEVELS` 加一项并设好 `prerequisites/column/row`;
  主线/选修由 `optional` 区分, 最终关只依赖主线。
- 自定义世界通过 `GameControllerOptions.worldFactory` 注入, 引擎语义不变。
- 教程进度仅存 localStorage (`frontend/src/core/tutorial-progress.ts`:
  `robofarm.tutorial.completed` 与每关代码 `robofarm.tutorial.code.<id>`)。
- `GameRunner` 的 precompute 模式现在会触发 `onTurn`, 并在全部回合模拟完后
  回调 `onSimulated(result, events)` (教程据此提前判定通关并保存进度; 同时
  修复了本地单人回放 rounds 为空的问题)。回合上限来自 `previewWorld().maxTurns`,
  不要再写死 DEFAULT_MAX_TURNS。
- 教程/挑战页面离开时需 `runner.stopGame()` 释放 worker (tutorial.ts 已监听
  路由 cleanup 释放资源; 新页面应返回 cleanup 函数)。

## 引擎语义 (shared/src/engine.ts, 改前必读)

- 所有操作视为回合结束瞬间同时发生。移动冲突仲裁: 目标格被任何无人机的
  **最终位置**占据则失败, 按 (代码 UTF-8 字节数, 全局无人机 id) 升序认领。
  代码字节数由游戏运行时根据提交代码计算, 与机器执行速度无关; 回放按录制的
  每回合 `round.priority` 重演仲裁 (旧回放缺失时退化为全局 id)。
  静止无人机占据其所在格; 因此**相邻互换会被阻止** (双方目标都是对方
  回合开始时所在格), 但移入"另一架无人机正在离开的空格"是允许的。
- **移动范围限制**: 只能移动到周围 8 格 (相邻格), 超出或原地不动都会
  产生 invalid-op 错误信息 (前端日志面板会显示), 无人机不移动。
- 回合内结算顺序: 非移动操作 → 移动仲裁 → 拦截 → 偷菜资金带回 → 作物生长。
  (偷菜无人机回到己方半场的**同一回合**结束时就 stash, 拦截也先于 stash 结算。)
- 偷菜: 对方半场收获 → 进入无人机 bounty; 回到己方半场 → 入账;
  被 intercept 命中 (回合结束时在拦截格) → bounty 清零, 资金返还受害方。
- 种植回合算作第 1 个生长周期: 草莓 5 回合成熟 = 种植回合 + 4 次生长。
- 事件流: 每回合 = `turn` → 操作事件 → `snapshot` (全量世界快照, 渲染/回放
  的**唯一数据来源**) → (可选) `end`。action 事件仅供日志/动画。

## 平台执行细节与坑

- **backend worker 路径**: `node-program.ts` 的 `resolveWorkerPath()` 探测多个
  候选路径, 因为 Bun test 下 `__dirname` 指向 test/ 而非 dist/runner/。改路径逻辑要小心。
- **runner.worker.ts 被排除在 tsc 之外**, 由 `scripts/build-worker.mjs` (esbuild)
  单独打包到 dist/runner/runner.worker.js。改了 worker 必须重新 build backend,
  否则测试/运行仍在用旧产物 (本仓库踩过这个坑)。
- **esbuild-wasm 在 Node 下不能用 wasmURL**: 常规运行自动使用包内磁盘 wasm
  (`node_modules/esbuild-wasm/bin/esbuild`), 发布版用其**浏览器入口 + wasmModule**
  进程内编译 (见上文"发布版打包")。compile.ts 通过
  `typeof globalThis.location !== 'undefined'` 区分浏览器/Node。
  Node 侧 (`backend/src/index.ts`, 测试) 需调用 `setWasmUrl(file://...esbuild.wasm)`
  或 `setWasmModule(...)`。
- **esbuild 不做类型检查**, 只剥离类型。玩家代码的类型错误要等运行时暴露。
- **未使用的 import 会被 tree-shake 掉**: 玩家代码 `import x from "./helper"` 若
  从不使用 x, esbuild 不会报解析错误; 用了才会报 "Could not resolve"。
- vm 超时错误是普通 `Error` (message 含 "timed out"), name/code 不可靠,
  worker 里按 message 匹配。
- Node 24 的 `node:sqlite` (DatabaseSync) 会打印 ExperimentalWarning, 无害。
- 数据库 `getDb()` 惰性初始化: 首次请求才建表。测试直接改 DB 文件前,
  先请求一次 `/auth/me` 或调用 getDb()。
- 前端 `public/esbuild.wasm` 由 `scripts/copy-wasm.mjs` 从 node_modules 复制
  (gitignore 了它), 改了 esbuild-wasm 版本要重新跑 dev/build。

## 前端要点

- 无框架, hash 路由在 `main.ts`; 布局辅助在 `ui.ts` / `game-layout.ts`。
- 编辑器: CodeMirror 6, `editor.ts`; 切换 tab 用 `EditorHandle.dom` 重新挂载
  (不要重建 EditorView); 动态只读用 StateField + readOnlyEffect (游戏进行中锁定)。
- 渲染: `renderer.ts` 纯 Canvas, 快照驱动; 首次渲染自动 fit, 之后保留缩放/平移。
- **贴图**: `public/sprites/` (规范见 agent/SPRITE.md)。`sprites.ts` 负责加载
  (模块级缓存, 缺图不阻塞), `renderer.ts` 优先贴图、失败回退程序化绘制:
  - 地块: grass.svg (无作物) / field.svg (有作物) / water.svg
  - 无人机: drone.svg / drone_enemy.svg (机身+螺旋桨, 机身区域为图片坐标
    (149,143)-(383,324), 中心 (266,233.5)); 编号画在额头 (机身上半部),
    眼睛 drone_eyes.svg 画在机身中心、移动时向移动方向偏移 (动画插值)。
    调整渲染位置: `drawDroneSprite` 里的 BODY_* 常量与眼睛 kE/偏移参数。
  - 作物: `crop/<type>_<n>.avif` 正方形铺满一格, 生长阶段由
    `cropStageIndex()` (进度 = 1 - 剩余/总生长) 均匀映射。
- 本地执行: `BrowserProgram` (看门狗超时) + `player-worker.ts` (new Function 沙箱)。
- **GameRunner** (`game-runner.ts`): 单人种植 / 模拟竞技共用的回合循环
  (编译→开始→步进/暂停/调速→结束, 含首次编译下载日志与编译锁)。
  屏幕只注入 buildGame (编译+构建控制器) / setEditorLocked / gameStartLog / onEnd,
  不要在两个 screen 里重复实现开始/暂停/步进逻辑。
- localStorage 键: `robofarm.single`、`robofarm.simulate.me` (与多人匹配页同步)、
  `robofarm.simulate.enemy`、`robofarm.log-height`。
- **head 注入**: `WEBSITE_EXTRA_HEADER` 环境变量 (来自 shell 或 `packages/frontend/.env`,
  vite.config.ts 用 loadEnv 读取) 在构建时经插件 `inject-extra-header` 注入 `</head>` 前,
  未设置则 HTML 不变。

## MCP 服务器 (游戏 API 文档)

- **内容单一来源**: `shared/src/docs.ts` 存放全部 API 文档数据
  (操作类/函数/类型/作物/规则), 前端完整手册 (`docs/manual-catalog.ts` +
  `screens/manual.ts`)、右侧快速索引 (`docs/quick-index.ts`) 与后端 MCP 服务器
  (`backend/src/mcp/server.ts`) 都从它生成, 改文档只改一处。
- **示例场景**: `shared/src/doc-scenes.ts` 定义手册内嵌小场景, 用真实 GameController
  确定性模拟; 前端 `docs/scene-player.ts` 循环播放。改场景/新增场景需与
  `DocEntry.sceneId` / `DOC_SCENES` 双向对应 (有测试校验)。
- **传输 (仅 HTTP)**: streamable HTTP, Express `POST /mcp`
  (app.ts 的 mountMcp, 会话按 `Mcp-Session-Id` 管理,
  `onsessioninitialized` 时注册到 map —— 改会话逻辑小心)。
  前端展示的地址默认同源 `/mcp` (vite 代理已转发), 可用前端 env
  `VITE_MCP_BASE` 覆盖。
- **内容**: 资源 `robofarm://docs/{overview|operations|functions|types|crops|rules|all}`;
  文档工具 `list_docs` / `get_doc(section)` / `get_crop(crop)` / `get_map(mode)`;
  认证 `login_start` / `login_finish` (**无状态**: login_finish 返回 token,
  需要鉴权的工具每次调用以 `token` 参数携带, 不绑定会话, 服务端不存会话态);
  通用代理 `api_call` (同样以 `token` 参数鉴权);
  后端 API 封装工具 (按路由逐个添加): 单人 `single_validate` / `single_validate_status` /
  `single_history` / `single_leaderboard` (公开, token 可选标记 me) / `single_replay(id)`,
  竞技 `combat_state` / `combat_upload` / `combat_list` / `combat_start(opponentId)` /
  `combat_room` (公开) / `combat_history` / `combat_replay(id)`; Prompt `write_player_code`。
- **坑**: McpServer 的 zod 泛型在部分 zod 版本下会触发
  "Type instantiation is excessively deep" —— 实现用底层 `Server` API +
  原生 JSON Schema, 不依赖 zod 类型推断。
- 发布版已内嵌 MCP (esbuild 打包 SDK)。
- `src/mcp-cli.ts` / `bun run mcp` 保留为 stdio 开发工具 (不对外文档化)。

## 后端 API 速览

- `GET /auth/me`, `GET /auth/github[/callback]` (OAuth, 未配置时 dev 模式)
- 单人: `GET/POST /single/validate` (busy/progress/score/error/runs; 服务器对
  **固定的 5 个随机种子**各完整执行一局, score = 平均分 (向上取整), runs 为各局得分,
  回放每局一份入库; 全局并发上限
  `SINGLE_MAX_CONCURRENT` 默认按 CPU 核心数 (上限 32, 可用 env 覆盖), 超限 409"服务器繁忙"; 每用户限流预留:
  `SINGLE_SUBMIT_LIMIT_PER_MIN` 默认 0 不限流, 超限 429), `GET /single/history`
  (id/score/error/runs/has_replay/created_at, 不携带完整回放), `GET /single/replay/:id?run=N`
  (取第 N 局回放, 0 起, 旧单局记录兼容), `GET /single/leaderboard` (无参数返回前 50 名 (登录用户带 me 标记);
  `?user=<用户名>` 查询个人最高分与全榜名次)
- 竞技: `GET /combat/state`, `POST /combat/upload` (清空胜败),
  `GET /combat/list`, `POST /combat/start {id}` → roomId,
  `GET /combat/room` (观战列表), `GET /combat/history`,
  `GET /combat/replay/:id` (仅对局双方), `WS /ws/combat/room/:roomId`

## 大版本迁移 (db.ts 的 applyV100Migrations)

- 每次大版本更新在 `getDb()` 首次初始化时执行一次 (meta 表记录, 幂等):
  1. 清空 `combat_codes` (所有人恢复"未上传代码"状态)
  2. 冻结当前排行榜为上一大版本快照 (`leaderboard_snapshots` 表,
     标签见 `PREV_LEADERBOARD_VERSION`), 之后以 Tab 展示
  3. 清空 `single_submissions` (旧成绩已冻结进快照, 新版本排行榜从空开始;
     注意快照必须先于清空执行)
- 当前大版本标签: `LEADERBOARD_VERSION` (db.ts), 改版本号时同步改这两个常量。
- 排行榜 (v1.0.2): Tab 按大版本展示前 50 名; 登录玩家排名经 `?user=` 查询
  (db.ts `userRank`) 固定吸附弹窗底端, 在前 50 名内则原位高亮。
- 排行榜 (v2.1.0): 只统计**新式多局验证** (固定 5 种子) 的提交 —— db.ts 的
  `NEW_VALIDATION_FILTER` 按 replay 列载荷格式过滤 (`{"scores":` 前缀), 旧式单局验证数据不计入。
- WS 协议: `match-start` / `replay-buffer` (迟到观众回放) / `turn {turn, events}` /
  `match-end {matchId, result}` / `error`。对局在服务器按 `TURN_INTERVAL_MS` 节奏推演。
- 对战推演用 `services/combat.ts` 的 runMatch: 编译双方代码 → 两个 NodeProgram →
  GameController 循环 → 广播 + 回放入库。房间 10 分钟后清理。

## 测试

- shared: `engine.test.ts` (回合语义/仲裁/偷菜/拦截), `maps.test.ts` (镜像对称),
  `compile.test.ts`, `game-controller.test.ts` (视图坐标/回合编排)。
- backend: `test/runner.test.ts` (沙箱: 执行/日志/超时/加载错误/Node 全局隔离)。
- 测试使用 Bun 内置 test runner (`bun:test`); 编译相关用例自带 30s 超时 (esbuild-wasm 初始化较慢)。
- 改引擎/注册表/地图后跑 `bun run test`; 改前端后至少 `bun run --filter @robofarm/frontend build`。

## Bug

所有 Bug 均会写入 agent/BUGS.md, 若用户要求，请检查该文件，修复后将对应行打钩, 并简述修复方式