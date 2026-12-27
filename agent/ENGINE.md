# Engine 与扩展机制

本文档记录游戏引擎语义、扩展机制与单人/教程实现要点 (实现层面的非显而易见知识)。
玩家程序执行与沙箱见 [EXECUTION.md](EXECUTION.md), 后端服务见 [BACKEND.md](BACKEND.md),
前端界面见 [FRONTEND.md](FRONTEND.md)。

## 核心设计: 竞技模式坐标镜像

- 地图 14×7, 左半 = 单人地图, 右半为镜像 (地图构造保证关于 x=6.5 对称)。
- P1 frame=`normal`, P2 frame=`mirror`: 双方都用"自己半场在左"的本地坐标系编程。
- `shared/src/view.ts`: `buildPlayerView(world, player, drone, frame)` 负责
  本地坐标转换; `GameController` 按操作 `OpField.kind === 'position'` 元数据统一把
  所有操作坐标字段 (Move/Teleport/Intercept/NewDrone 等) 从本地映射回绝对坐标。
- 前端渲染与回放一律使用**绝对坐标**; 观战/回放页可选 mirror 视角 (渲染器 `rx()`)。
- PlayerView 中无人机 id 在单局视图内唯一: 己方 0..N-1, 对方从 `droneLimit` 开始。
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
  操作字段规格 (`OpField.kind`) 同时驱动 `normalizeOp`、沙箱 bootstrap 校验与
  坐标映射; 操作执行语义共用 `ops/helpers.ts` 的收获/浇水/施肥/种植辅助函数。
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
  作物种植数据 (生长周期/缺水时机) 由 `registry.ts` 的 `createCropData` 统一生成,
  供玩家种植与香菇扩散复用。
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
  有作物的地块不可转换; 转为土地时肥力为 0; 合法目标由 `CHANGEABLE_TILE_TYPES`
  (soil / water / sand) 统一定义; 按操作类方式注册 (ops/change-tile.ts + ops/index.ts)。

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
- `GameRunner` 的 precompute 模式在全部回合模拟完后回调
  `onSimulated(result, events)` (教程据此提前判定通关并保存进度); `GameController`
  在程序报错的终止回合也会产出 `snapshot` 再产出 `end`, 保证 precompute 回放能播到结束。
  回合上限来自 `previewWorld().maxTurns`, 不要再写死 DEFAULT_MAX_TURNS。
- 教程/挑战页面离开时由路由 cleanup 销毁 `GameRunner` (释放 worker) 与编辑器。

## 引擎语义 (shared/src/engine.ts, 改前必读)

- 所有操作视为回合结束瞬间同时发生。移动冲突仲裁: 目标格被任何无人机的
  **最终位置**占据则失败, 按 (run() 实际执行耗时, 全局无人机 id) 升序认领。
  实时结果受执行环境影响 (前端本地模拟与服务端验证/对战可能不同, 以服务端为准);
  回放按 `ReplayRound.arbitration` 记录的每回合抢先顺序确定性重演。
  更旧的 `round.priority` (玩家级代码字节数优先级) 仍按旧规则兼容重放。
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
- Teleport 的位移事件带 `teleport: true` 标记, 前端渲染器据此播放 Blink 特效
  而非普通移动滑动动画。

## 测试

- shared: `engine.test.ts` (回合语义/仲裁/偷菜/拦截/作物与肥力/操作),
  `maps.test.ts` (镜像对称), `compile.test.ts`, `game-controller.test.ts`
  (视图坐标/回合编排/错误终止), `replay.test.ts` (录制与确定性重放),
  `doc-scenes.test.ts` (手册示例场景), `docs.test.ts`, `rng.test.ts`, `ops.test.ts`。
- 测试使用 Bun 内置 test runner (`bun:test`); 编译相关用例自带 30s 超时
  (esbuild-wasm 初始化较慢)。
- 改引擎/注册表/地图/文档数据后跑 `bun run test`; 改文档场景后跑
  `bun run --filter @robofarm/shared test`。
