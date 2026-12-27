# Backend

本文档描述游戏后端的结构与功能

## 全局

1. 使用 Sqlite 作为数据库存储一切数据
2. 使用 Typescript 开发


## 1. 登录鉴权

支持 GitHub OAuth2 与 HUSTAPP OIDC 两种登录方式; 两者均未配置时进入开发模式 (自动登录 local-dev)。
账号按 provider + subject 独立建号 (不自动合并), 登录成功后写入统一会话 Cookie (`robofarm_session`)。
`GET /auth/providers` 返回各登录方式配置与可用性; GitHub 可用性来自后台连通性探测,
不可达时前端禁用 GitHub 登录、MCP 提示改用 HUSTAPP。MCP 通过无状态 token (`login_finish`) 鉴权。



## 2. 单人排行榜

- `GET /single/history`: 返回当前账号历史成绩数组
- `POST /single/validate`: 
    1. 接收前端上传的代码
    2. 检查当前是否有正在运行的验证，如果有则反馈错误码
    3. 如果没有，则执行验证
- `GET /single/validate`: 获取当前是否有正在运行的单人种植分数验证
    1. `busy`: boolean, 确认当前是否正在执行
    2. `progress`: number, 如果正在执行，返回执行的进度，否则返回 1.00
    3. `score`: number, 如果执行完毕, 返回执行的分数结果，否则返回 0
- `GET /single/leaderboard`: 获取当前排行榜，包含玩家名和分数


## 3. 多人模式

- `GET /combat/state`: 返回本用户的出战代码情况 (是否有出战代码，出战代码内容，胜败数量)
- `POST /combat/upload`: 上传出战代码，上传时会清空胜败数量
- `GET /combat/list`: 返回当前可对战的列表，包括用户名、胜败数量、id，需要排除本用户的代码
- `POST /combat/start`: 指定一个 id, 将当前用户的出战代码与指定 id 的代码启动一个对战，返回一个 Room ID 指定对战房间号
- `WS /combat/room/<id>`: 以 websocket 接入这个对战房间 
- `GET /combat/room`: 获取当前全部的对战房间 (用于观战)
- `GET /combat/history`: 返回当前用户的历史对战数据 (包括主动挑战其他人，和其他人挑战当前用户)，包含对局回放数据与结果
---

# 实现说明

以下为后端实现层面的非显而易见知识; 引擎规则见 [ENGINE.md](ENGINE.md), 玩家程序执行与
沙箱见 [EXECUTION.md](EXECUTION.md), 前端见 [FRONTEND.md](FRONTEND.md)。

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
  认证 `login_status` / `login_start(provider=github|hustapp)` / `login_finish`
  (**无状态**: login_finish 返回 token, 需要鉴权的工具每次调用以 `token` 参数携带,
  不绑定会话, 服务端不存会话态)。`ListTools` 的 `login_start` 描述与 `login_start`
  返回结果会根据 `githubHealthStatus()` 实时给出 GitHub 是否可用 (检测中/不可用原因),
  并提示在不可用时改用 HUSTAPP; `login_status` 返回 `getAuthProviders()` 的完整状态。
  HUSTAPP 的 MCP 登录使用数据库 `hustapp_login_transactions` 暂存 PKCE 事务,
  `/auth/hustapp/callback` 无 Cookie 时也能取回 verifier/nonce 并 `setLoginToken`。
  通用代理 `api_call` (同样以 `token` 参数鉴权);
  后端 API 封装工具 (按路由逐个添加): 单人 `single_validate` / `single_validate_status` /
  `single_history` / `single_leaderboard` (公开, token 可选标记 me) / `single_replay(id)`,
  限时挑战 `limited_current` / `limited_validate(code)` / `limited_validate_status(season?)` /
  `limited_leaderboard(season?, token?)` / `limited_history(season?, token)` /
  `limited_replay(id, run?)`,
  竞技 `combat_state` / `combat_upload` / `combat_list` / `combat_start(opponentId)` /
  `combat_room` (公开) / `combat_history` / `combat_replay(id)`; Prompt `write_player_code`。
- **HTTP 与 MCP 共用调度**: `services/api.ts` 的 `dispatchApi(method, path, user, body)`
  同时服务 Express 路由与 MCP `callBackend`, 新增 API 只需在一处登记路径匹配。
- **坑**: McpServer 的 zod 泛型在部分 zod 版本下会触发
  "Type instantiation is excessively deep" —— 实现用底层 `Server` API +
  原生 JSON Schema, 不依赖 zod 类型推断。
- 发布版已内嵌 MCP (esbuild 打包 SDK)。
- `src/mcp-cli.ts` / `bun run mcp` 保留为 stdio 开发工具 (不对外文档化)。

## 后端 API 速览

- `GET /limited/current`, `POST/GET /limited/validate`, `GET /limited/leaderboard`, `GET /limited/history?season=` (本人限时提交历史含记录 id), `GET /limited/replay/:id?run=` (仅本人且 challenge_id=limited) — 限时挑战 (每周挑战/特殊活动, 统一抽象; 调度/事件导入/结算见 services/limited-*.ts)
- `GET /profile` (个人信息: 用户资料、单人挑战当前最佳/排名/奖牌/历史归档、多人胜负与胜率; 需登录)
- `GET /auth/me`, `GET /auth/providers`, `GET /auth/github[/callback]`, `GET /auth/hustapp[/callback]`
  (GitHub OAuth + HUSTAPP OIDC; 两者均未配置时 dev 模式)。GitHub 后台定期探测可达性, `/auth/providers`
  暴露状态; 不可达时前端禁用 GitHub 登录, MCP `login_start` 描述/返回与 `login_status` 同步提示。
  登录身份按 provider + subject 独立建号, GitHub/HUSTAPP 不合并。MCP HUSTAPP 登录不依赖 Cookie:
  `hustapp_login_transactions` 表按 state 暂存 PKCE 事务供回调领取, 回调后仍写入 `login_tokens` 供 `login_finish`。
- 单人: `GET/POST /single/validate` (busy/progress/score/error/runs; 规则完全确定,
  服务器只完整执行一局, score 即该局得分, runs 只有 1 项, 回放一份入库; 沿用
  scores/replays 数组载荷兼容排行榜筛选与历史多局记录; 全局并发上限
  `SINGLE_MAX_CONCURRENT` 默认按 CPU 核心数 (上限 32, 可用 env 覆盖), 超限 409"服务器繁忙"; 每用户限流预留:
  `SINGLE_SUBMIT_LIMIT_PER_MIN` 默认 0 不限流, 超限 429), `GET /single/history`
  (id/score/error/runs/has_replay/created_at, 不携带完整回放), `GET /single/replay/:id?run=N`
  (取第 N 局回放, 0 起, 旧单局记录兼容), `GET /single/leaderboard` (无参数返回前 50 名 (登录用户带 me 标记);
  `?user=<用户名>` 查询个人最高分与全榜名次)
- 竞技: `GET /combat/state`, `POST /combat/upload` (清空胜败),
  `GET /combat/list`, `POST /combat/start {id}` → roomId,
  `GET /combat/room` (观战列表), `GET /combat/history`,
  `GET /combat/replay/:id` (仅对局双方), `WS /ws/combat/room/:roomId`
- `GET /config` 返回运行时配置 (如 `esbuildWasmUrl`); `GET /llms.txt` 与
  `GET /api-docs` 提供 Markdown 文档。
- 单人验证与竞技对战共用 `services/match-runner.ts` 的 `runMatch` (构建
  GameController/ReplayRecorder → 逐回合 step → 回调进度/广播 → 汇总结果);
  `services/api.ts` 的 `dispatchApi` 统一 HTTP 与 MCP 调度。

## 大版本迁移 (db.ts)

- 每次大版本更新在 `getDb()` 首次初始化时执行一次 (meta 表记录, 幂等):
  - v1/v2: 清空 `combat_codes` (所有人恢复"未上传代码"状态), 冻结当前排行榜为上一大版本快照
    (`leaderboard_snapshots` 表, 标签见 `PREV_LEADERBOARD_VERSION`), 再清空 `single_submissions`
    (旧成绩已冻结进快照, 新版本排行榜从空开始; 注意快照必须先于清空执行)
  - v3.0.0: 将 2.x 时代经典单人排行榜冻结为 `v2.x` 快照, 清空 `single_submissions`
    开启全新 `v3.x` 榜, 同时清空 2.x 时代的 `combat_codes` (多人对战提交重置为未提交)
- 迁移步骤集中在 db.ts 的 `VERSION_MIGRATIONS` 表 (按条目标记 clearCombatCodes / snapshotLabel /
  clearSingleSubmissions), 由 `applyVersionMigrations()` 按顺序执行。
- 当前大版本标签: `LEADERBOARD_VERSION` (db.ts), 改版本号时同步改相关常量。
- 排行榜 (v1.0.2): Tab 按大版本展示前 50 名; 登录玩家排名经 `?user=` 查询
  (db.ts `userRank`) 固定吸附弹窗底端, 在前 50 名内则原位高亮。
- 排行榜 (v2.1.0): 只统计**新式多局验证** (固定 5 种子) 的提交 —— db.ts 的
  `NEW_VALIDATION_FILTER` 按 replay 列载荷格式过滤 (`{"scores":` 前缀), 旧式单局验证数据不计入。
- WS 协议: `match-start` / `replay-buffer` (迟到观众回放) / `turn {turn, events}` /
  `match-end {matchId, result}` / `error`。对局在服务器按 `TURN_INTERVAL_MS` 节奏推演。
- 对战推演用 `services/combat.ts` 的 `runRoomMatch`: 编译双方代码 → 两个 NodeProgram →
  GameController 循环 → 广播 + 回放入库。房间 10 分钟后清理。

## 平台细节与坑

- Node 24 的 `node:sqlite` (DatabaseSync) 会打印 ExperimentalWarning, 无害。
- 数据库 `getDb()` 惰性初始化: 首次请求才建表。测试直接改 DB 文件前,
  先请求一次 `/auth/me` 或调用 getDb()。
- 后端测试: `backend/test/runner.test.ts` (沙箱: 执行/日志/超时/加载错误/Node 全局隔离)、
  `backend/test/combat-replay.test.ts` (新旧回放格式兼容)。`bun run test` 会先构建 backend
  (tsc + `scripts/build-worker.mjs`)。

## 发布版打包与容器部署 (scripts/package.mjs / Dockerfile)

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

容器化 (Dockerfile):

- 多阶段构建: 构建与运行阶段均使用 `oven/bun:1-slim`; 构建阶段
  `bun install --frozen-lockfile && bun run package` 生成 `release/`, 运行阶段只拷贝
  `release/` 并用 `bun /app/server.cjs` 启动 (不依赖 Node, 无需 node_modules)。
  对外单端口 3001 暴露全部服务: 前端页面 / 后端 API / MCP (POST /mcp) / WS 直播。
- **数据卷**: 容器内 `/data` (UID 1000) 为挂载点, 启动 cwd=/data →
  `data.db` 与 `.env` 都落在卷内 (db.ts 的 startCwd 在模块加载时捕获, 不会被
  index.ts 的 chdir 切走), 挂载 `-v 卷:/data` 即可持久化/备份。bind mount 需宿主目录
  对 UID 1000 可写。
- server.cjs 按 `__dirname` 解析 esbuild.wasm / runner / public, 必须放在 /app。
- **start.sh 尊重 pwd**: 不再 cd 到脚本目录, `.env` 从当前目录读取, `data.db` 也存当前目录。
  实现关键: db.ts 在模块加载时捕获 `startCwd` (此时尚未被 index.ts 的 chdir 切走),
  `getDbPath()` 用 `resolve(startCwd, DB_PATH ?? 'data.db')` 解析 —— 改这块要小心顺序。
