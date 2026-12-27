# 玩家代码执行与沙箱

本文档描述玩家 TypeScript 代码从编译到前后端沙箱执行的实现与坑。
引擎规则见 [ENGINE.md](ENGINE.md), 后端服务见 [BACKEND.md](BACKEND.md),
前端界面见 [FRONTEND.md](FRONTEND.md)。

## 核心设计: 前后端执行一致性

玩家代码在前端 (Web Worker) 与后端 (worker_threads + vm) 执行, 必须结果一致。

1. **编译**: `shared/src/compile.ts` 用 esbuild-wasm 将玩家代码与导出桩
   (`export const __robofarm_run = run`) 打包为 IIFE (globalName `__ROBOFARM__`,
   platform `browser`)。前后端用同一份代码, 产物完全一致。
2. **沙箱**:
   - 前端 `packages/frontend/src/player-worker.ts` 用 `new Function(...参数表, 代码)`
     执行, 参数表把注入的 API 与要屏蔽的危险全局 (fetch/setTimeout/process 等)
     作为形参遮蔽。
   - 后端 `packages/backend/src/runner/runner.worker.ts` 用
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
4. **每回合日志**: 控制台日志每回合最多 `MAX_LOGS_PER_TURN` 行 (超限追加一次提示),
   `drainLogs()` 每回合清空并重置计数。
5. **超时语义 (重要)**: 单次 run() 限 `TIMEOUT_MS = 400ms`。超时/报错/内存超限
   → **该玩家程序被判死, 整局游戏以 error 结果提前结束** (不是跳过回合)。
   前端靠宿主侧看门狗 terminate worker; 后端用 `microtaskMode: 'afterEvaluate'`
   让微任务排空并计入 timeout (覆盖异步/Promise 死循环), 另有每回合宿主看门狗
   在 `NodeProgram.runTurn` 兜底 terminate worker。

## 实现位置

- 前端执行器: `frontend/src/core/browser-program.ts` (看门狗/Worker 生命周期) +
  `frontend/src/core/player-worker.ts` (加载编译产物、沙箱、规范化操作)。
- 后端执行器: `backend/src/runner/node-program.ts` (worker_threads 调度/看门狗) +
  `backend/src/runner/runner.worker.ts` (vm 沙箱/bootstrap)。
- 回放: `shared/src/replay.ts` 记录每回合各玩家操作、日志与 `round.arbitration`
  (本回合移动仲裁抢先顺序; 旧格式 `round.priority` 兼容); `GameController` 在程序报错的回合
  也会产出 snapshot 后产出 end。
- 手册示例场景: `shared/src/doc-scenes.ts` 用真实 `GameController` 与确定性脚本程序
  模拟, 前端 `docs/scene-player.ts` 播放; 不另写一套动画规则。

## 平台执行细节与坑

- **backend worker 路径**: `node-program.ts` 的 `resolveWorkerPath()` 探测多个
  候选路径, 因为 Bun test 下 `__dirname` 指向 test/ 而非 dist/runner/。改路径逻辑要小心。
- **runner.worker.ts 被排除在 tsc 之外**, 由 `scripts/build-worker.mjs` (esbuild)
  单独打包到 dist/runner/runner.worker.js。改了 worker 必须重新 build backend
  (或跑 `bun run test` / `bun run build`), 否则测试/运行仍在用旧产物。
- **esbuild-wasm 在 Node 下不能用 wasmURL**: 常规运行自动使用包内磁盘 wasm
  (`node_modules/esbuild-wasm/bin/esbuild`), 发布版用其**浏览器入口 + wasmModule**
  进程内编译 (详见 [BACKEND.md](BACKEND.md) 的发布版打包)。compile.ts 通过
  `typeof globalThis.location !== 'undefined'` 区分浏览器/Node。
  Node 侧 (`backend/src/index.ts`, 测试) 需调用 `setWasmUrl(file://...esbuild.wasm)`
  或 `setWasmModule(...)`。
- **esbuild 不做类型检查**, 只剥离类型。玩家代码的类型错误要等运行时暴露。
- **未使用的 import 会被 tree-shake 掉**: 玩家代码 `import x from "./helper"` 若
  从不使用 x, esbuild 不会报解析错误; 用了才会报 "Could not resolve"。
- vm 超时错误是普通 `Error` (message 含 "timed out"), name/code 不可靠,
  worker 里按 message 匹配。
- 前端 `public/esbuild.wasm` 由 `scripts/copy-wasm.mjs` 从 node_modules 复制
  (gitignore 了它), 改了 esbuild-wasm 版本要重新跑 dev/build。
- 后端沙箱测试: `backend/test/runner.test.ts` (执行/日志/超时/加载错误/Node 全局隔离)。
