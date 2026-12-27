# AGENTS.md

RoboFarm: 玩家编写 TypeScript 控制无人机的回合制农场游戏。设计与实现文档见
[`agent/`](agent/AGENT.md)。


## 仓库结构

```
packages/shared   游戏核心, 纯 TS, 零平台依赖 (仅 esbuild-wasm)
packages/backend  Express + node:sqlite + ws
packages/frontend Vite + CodeMirror 6 + Canvas, 无框架 (原生 TS)
scripts/          verify-browser-sandbox.js 等开发辅助脚本
```

- **构建顺序依赖**: frontend/backend 依赖 shared 的 dist (exports map: `.` 与
  `./player` 两个入口)。前端 vite.config.ts 将 `@robofarm/shared` 直接 alias 到
  TS 源码, 但 backend 始终使用 shared 的 dist; 改动 shared 后需先构建
  (`bun run build:shared`, 开发时用 `bun run dev:shared` 保持产物最新)。
- 工具链完全使用 Bun: 唯一锁文件 `bun.lock`; 工作区脚本统一用
  `bun run --filter <pkg> <script>` 派发, CLI 用 `bun x --bun tsc/vite` 强制运行在
  Bun 上; 不要重新引入 npm/package-lock 或 Node 运行时依赖。
- TypeScript 编译器为 TS 7 (`@typescript/native` 别名, `bun x --bun tsc` 实际调用
  TS 7.1.2); `typescript` 依赖保留 6.0.x 仅作为 typescript-eslint 所需的经典 API,
  不要在 typescript-eslint 支持 TS 7 前将其直接升级到 7。


## 命令

- `bun install` — 安装依赖。
- `bun run test` — shared + backend 全部测试 (Bun test); backend 的 `test` 会先 build
  (含 runner.worker.js 的 esbuild 打包)。
- `bun run typecheck` — 先构建 shared 声明, 再对 shared / backend / frontend 执行类型检查。
- `bun run build` — 按 shared → backend → frontend 顺序构建全部产物。
- `bun dev` / `bun run dev` — 一键启动开发环境: 先构建 shared 与 runner worker, 再并行运行
  shared tsc -w、后端 bun --watch 与前端 Vite (5173, 代理到后端 3001)。
- `bun run build:shared` / `bun run dev:shared` — 构建 shared 的 dist (开发时 tsc -w 监听)。
- `bun run dev:backend` — 启动后端开发服务 (bun --watch, 端口 3001)。
- `bun run dev:frontend` — 启动前端 Vite 开发服务, 未配置 `GITHUB_CLIENT_ID` 时后端进入开发模式, 所有请求自动以 `local-dev` 登录。
- `bun run package` — 构建并打包出完全自包含的 `release/`
- `docker build -t robofarm .` — 多阶段构建镜像 (构建与运行阶段均基于 `oven/bun:1-slim`):
  构建阶段执行 `bun install --frozen-lockfile && bun run package`, 运行阶段仅拷贝
  `release/` 并以 `bun /app/server.cjs` 启动 (不依赖 Node, 无需 node_modules)。
- `docker run -p 3001:3001 -v robofarm-data:/data robofarm` — 运行容器。单端口 3001 暴露
  前端页面 / 后端 API / MCP (POST /mcp) / WS 直播。`/data` (UID 1000) 为数据卷挂载点,
  当前目录下的 `data.db` 与 `.env` 都落在卷内; bind mount 时宿主目录需对 UID 1000 可写。
  `.dockerignore` 排除 node_modules / dist / release / .env / data.db。
- `bun run --filter @robofarm/backend mcp` — 以 stdio 运行 MCP 开发工具 (不对外文档化)。
- `bun run format` / `bun run format:check` — 用根目录共享的 Prettier 配置格式化 /
  检查三个模块、scripts 与前端样式 (配置在 `.prettierrc.json`, 忽略目录见 `.prettierignore`)。
- `bun run lint` / `bun run lint:fix` — 用根目录共享的 ESLint flat config (`eslint.config.mjs`)
  检查 / 自动修复 shared / backend / frontend 与 scripts。
- `bun run check` — 依次执行 `format:check`、`lint`、`typecheck`, 是提交前的必过检查。
- `bun run hooks:install` — 将 Git hooks 路径设为 `.githooks`; 之后每次 `git commit` 会先运行
  `bun run check`, 检查不通过将阻止提交 (新克隆仓库后执行一次)。


## 代码风格

代码必须符合风格规范、命名规范, 能通过 Prettier 和 Eslint 检查。

代码必须 

1. **模块化, 解耦合**: 功能模块应有明确的层级和界限
2. **代码复用**: 相同逻辑不允许实现 2 次, 必须通过提取公共函数 / 提取到 `shared` 模块实现


## Git

项目使用 git 管理。

**每当实现一个功能 / 模块**, 都必须执行 git commit. commit 必须 **按照功能模块 / 改动类型拆分**, 原子提交。

Commit Message 使用 *Conventional Commit Message* 规范。

每次修改代码后, 请自动拆分并提交代码, 除非用户另行要求。