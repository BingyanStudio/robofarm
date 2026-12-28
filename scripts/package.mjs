// 打包脚本: 构建全部包, 并把后端 + 前端产物打包成一个可独立部署的发布目录。
//
//   bun run package  →  生成 ./release/
//
// release/ 结构 (完全自包含, 只需 Bun):
//   server.cjs                后端单文件 (express + 全部服务 + 内嵌 esbuild-wasm 浏览器入口)
//   esbuild.wasm              玩家代码编译所需的 wasm (进程内加载, 无需 node_modules)
//   runner/runner.worker.js   玩家代码执行沙箱 (worker_threads)
//   public/                   前端构建产物 (由后端静态托管, 单端口访问)
//   start.sh / start.cmd      启动脚本 ("可执行文件", 需要 Bun)
//   .env.example              环境变量示例
//
// 启动:  ./release/start.sh   (默认端口 3001)
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const release = join(root, 'release');
const backend = join(root, 'packages/backend');
const frontend = join(root, 'packages/frontend');

console.log('==> 构建 shared / backend / frontend...');
execSync('bun run build', { cwd: root, stdio: 'inherit' });

console.log('==> 清理并创建 release/...');
rmSync(release, { recursive: true, force: true });
mkdirSync(join(release, 'runner'), { recursive: true });
mkdirSync(join(release, 'public'), { recursive: true });
mkdirSync(join(release, 'events'), { recursive: true });

console.log('==> 打包后端为单文件 server.cjs...');
await build({
  entryPoints: [join(backend, 'src/index.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  outfile: join(release, 'server.cjs'),
  // 用 esbuild-wasm 的浏览器入口替代 node 入口 (进程内编译玩家代码)
  alias: { 'esbuild-wasm': 'esbuild-wasm/lib/browser.js' },
  define: { 'process.env.ROBOFARM_EMBEDDED_WASM': '"1"' },
  logLevel: 'warning',
});

console.log('==> 复制运行依赖...');
cpSync(join(backend, 'dist/runner/runner.worker.js'), join(release, 'runner/runner.worker.js'));
const wasmPkg = JSON.parse(
  readFileSync(join(root, 'node_modules/esbuild-wasm/package.json'), 'utf8'),
);
const wasmBytes = readFileSync(join(root, 'node_modules/esbuild-wasm/esbuild.wasm'));
if (!wasmBytes.includes(Buffer.from(wasmPkg.version))) {
  throw new Error(
    `node_modules/esbuild-wasm/esbuild.wasm 与 esbuild-wasm ${wasmPkg.version} 不匹配, 请重新运行 bun install`,
  );
}
cpSync(join(root, 'node_modules/esbuild-wasm/esbuild.wasm'), join(release, 'esbuild.wasm'));
// 前端产物整体复制到 public/
cpSync(join(frontend, 'dist'), join(release, 'public'), { recursive: true });

writeFileSync(
  join(release, '.env.example'),
  `# ============================================================
# RoboFarm 服务端环境变量配置
# ============================================================
# 启动时从当前工作目录的 .env 文件读取 (start.sh / start.cmd 自动加载)。
# 留空或未设置时使用默认值。

# ---------- 基础 ----------

# 服务端口 (默认 3001)
PORT=3001

# 绑定地址 (留空则监听所有网卡)
# HOST=0.0.0.0

# 数据库文件路径, 相对于启动目录 (默认 data.db)
DB_PATH=data.db

# 前端静态目录 (发布版自动探测 public/, 源码开发时探测 frontend/dist/)
# 仅当自动探测失败或需要覆盖时设置
# FRONTEND_DIST=

# ---------- 限时挑战 (每周挑战 / 特殊活动) ----------
# 调度时区与特殊活动 JSON 目录 (相对启动目录; 默认 events)
WEEKLY_TIMEZONE=Asia/Shanghai
# EVENTS_DIR=events

# ---------- GitHub / HUSTAPP 登录 (两者都未配置则进入开发模式, 自动登录 local-dev) ----------

GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
HUSTAPP_CLIENT_ID=
HUSTAPP_CLIENT_SECRET=
# 部署在独立域名时设置以下三项 (默认按请求 Host 自动推导):
# FRONTEND_ORIGIN=https://farm.example.com
# BACKEND_ORIGIN=https://farm.example.com
# GITHUB_REDIRECT_URI=https://farm.example.com/auth/github/callback
# HUSTAPP_REDIRECT_URI=https://farm.example.com/auth/hustapp/callback
# HUSTAPP_ISSUER=https://hustapp-api.hust.online

# ---------- 竞技对战 ----------

# 回合间隔 (毫秒, 默认 800)
TURN_INTERVAL_MS=800

# ---------- 单人验证 ----------

# 全局并发验证上限 (每个验证使用一个 worker_thread, 默认按 CPU 核心数, 上限 32)
# 超限返回 HTTP 409 "服务器繁忙"
# SINGLE_MAX_CONCURRENT=

# 每用户每分钟提交上限 (0 = 不限流, 默认 0)
# 超限返回 HTTP 429
# SINGLE_SUBMIT_LIMIT_PER_MIN=0

# ---------- 高级部署 ----------

# esbuild.wasm 单独部署在其他服务器时, 填写其完整 URL。
# 后端启动时从该地址下载并进程内编译; 前端 (浏览器编译) 也从该地址加载。
# 留空则使用本地文件 (后端 __dirname/esbuild.wasm, 浏览器同源 /esbuild.wasm)。
# ESBUILD_WASM_URL=https://cdn.example.com/esbuild.wasm

# ============================================================
# 前端构建期环境变量 (仅构建时生效, 运行时无需设置)
# 参考 packages/frontend/.env.example
# ============================================================
# VITE_MCP_BASE=                    # MCP 服务器地址, 默认同源 /mcp
# VITE_BACKEND_TARGET=              # 开发代理后端地址, 默认 http://localhost:3001
# WEBSITE_EXTRA_HEADER=             # 注入 <head> 的自定义 HTML (统计脚本等)
`,
);

writeFileSync(
  join(release, 'start.sh'),
  `#!/usr/bin/env bash
# RoboFarm 服务启动脚本 (Linux / macOS)
# 用法: ./start.sh   (可在任意目录执行, 需要 Bun)
# .env 与 data.db 均基于当前工作目录 (pwd), 不随脚本位置变化。
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
if [ -f ./.env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi
exec bun "$DIR/server.cjs" "$@"
`,
);
writeFileSync(
  join(release, 'start.cmd'),
  `@echo off
rem RoboFarm 服务启动脚本 (Windows)
rem 在任意目录执行; .env 与 data.db 基于当前工作目录
set "DIR=%~dp0"
if exist .env call .env
bun "%DIR%server.cjs" %*
`,
);
chmodSync(join(release, 'start.sh'), 0o755);
chmodSync(join(release, 'server.cjs'), 0o755);

const size = await dirSize(release);
console.log('==> 打包完成: ./release/ (' + (size / 1024 / 1024).toFixed(1) + ' MB)');
console.log('    启动: ./release/start.sh  (默认端口 3001, 可用 PORT/HOST 环境变量覆盖)');
console.log('    或:   bun release/server.cjs');

async function dirSize(dir) {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) total += await dirSize(p);
    else if (entry.isFile()) total += (await stat(p)).size;
  }
  return total;
}
