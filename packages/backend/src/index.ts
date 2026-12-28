// 后端入口。
import {
  setWasmModule,
  setWasmUrl,
  ESBUILD_WASM_VERSION,
  esbuildWasmMatchesVersion,
} from '@robofarm/shared';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApp, attachWebSocket } from './app';
import { workDir } from './db';
import { githubConfigured, startGithubHealthMonitor } from './github-health';
import { hustappConfigured } from './hustapp-oidc';
import { devMode } from './auth';
import { startLimitedScheduler } from './services/limited-challenges';
import { startLimitedEventWatcher } from './services/limited-events';

// 加载 .env (若存在): 简单键值解析, 支持 KEY=VALUE 与引号
tryLoadDotEnv();

// 读取代理环境变量, 设置全局 fetch 代理 (Node 原生 fetch 不自动读取 HTTP_PROXY 等变量)
{
  const proxyUrl =
    process.env.HTTPS_PROXY ??
    process.env.HTTP_PROXY ??
    process.env.https_proxy ??
    process.env.http_proxy;
  if (proxyUrl) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { setGlobalDispatcher, ProxyAgent } = require('undici');
    setGlobalDispatcher(new ProxyAgent(proxyUrl));
    console.log(`[robofarm] 已配置出站代理: ${proxyUrl.replace(/\/\/.*@/, '//***@')}`);
  }
}

// 无条件把 cwd 切到稳定工作目录 (tmp/robofarm-work):
// 启动目录可能在运行中被删除 (如重新打包 release/), 导致 worker_threads /
// esbuild 子进程以 "uv_cwd ENOENT" 崩溃; 在 esbuild-wasm 首次加载前
// 切换 cwd, 使其捕获到有效的 defaultWD。
{
  const dir = workDir();
  mkdirSync(dir, { recursive: true });
  try {
    process.chdir(dir);
  } catch {
    // 忽略
  }
}

// 编译玩家代码使用 esbuild-wasm, 按运行形态选择加载方式:
// - 打包发布版 (server.cjs, ROBOFARM_EMBEDDED_WASM=1 由打包脚本注入):
//   用 esbuild-wasm 的浏览器入口在进程内编译; wasm 优先从 ESBUILD_WASM_URL
//   (单独部署的远程服务器) 下载, 未配置或下载失败时回退到旁边的 esbuild.wasm 文件
// - 常规运行: esbuild-wasm 自动使用 node_modules 内磁盘上的 wasm 文件
function checkWasmVersion(bytes: Uint8Array, source: string): boolean {
  if (esbuildWasmMatchesVersion(bytes)) return true;
  console.error(
    `[robofarm] ${source} 的 esbuild.wasm 版本与 esbuild-wasm ${ESBUILD_WASM_VERSION} 不匹配; ` +
      `请重新运行 bun run package 生成匹配的 release/esbuild.wasm, 或更新 ESBUILD_WASM_URL 指向的 wasm 文件`,
  );
  return false;
}

async function loadCompilerWasm(): Promise<void> {
  if (process.env.ROBOFARM_EMBEDDED_WASM === '1') {
    // browser 入口需要 self 全局 (Node 无 window/self)
    (globalThis as unknown as Record<string, unknown>).self = globalThis;
    const remote = process.env.ESBUILD_WASM_URL?.trim();
    if (remote) {
      try {
        const res = await fetch(remote);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = new Uint8Array(await res.arrayBuffer());
        if (!checkWasmVersion(buf, `远程 ${remote}`)) {
          throw new Error(`esbuild.wasm 版本不匹配 (需要 ${ESBUILD_WASM_VERSION})`);
        }
        setWasmModule(new WebAssembly.Module(buf));
        console.log(
          `[robofarm] 已从远程服务器加载 esbuild.wasm (${(buf.byteLength / 1024 / 1024).toFixed(1)} MB): ${remote}`,
        );
        return;
      } catch (err) {
        // 回退到本地文件
        console.error(
          `[robofarm] 从 ${remote} 加载 esbuild.wasm 失败: ${err instanceof Error ? err.message : String(err)}, 回退本地文件`,
        );
      }
    }
    const candidates = [join(__dirname, 'esbuild.wasm'), join(__dirname, 'public', 'esbuild.wasm')];
    let matched = false;
    for (const wasmPath of candidates) {
      if (!existsSync(wasmPath)) continue;
      const bytes = readFileSync(wasmPath);
      if (!checkWasmVersion(bytes, wasmPath)) continue;
      setWasmModule(new WebAssembly.Module(bytes));
      matched = true;
      break;
    }
    if (!matched) {
      console.error(
        `[robofarm] 缺少可用的 esbuild.wasm (需要 esbuild-wasm ${ESBUILD_WASM_VERSION}), 请使用打包脚本重新生成发布版`,
      );
      process.exit(1);
    }
  } else {
    const wasmPath = require.resolve('esbuild-wasm/esbuild.wasm');
    const bytes = readFileSync(wasmPath);
    if (!checkWasmVersion(bytes, wasmPath)) {
      console.error('[robofarm] 请重新运行 bun install (必要时删除 node_modules 后重装)');
      process.exit(1);
    }
    setWasmUrl(pathToFileURL(wasmPath).href);
  }
}

async function main(): Promise<void> {
  await loadCompilerWasm();
  const port = Number(process.env.PORT ?? 3001);
  const host = process.env.HOST; // 绑定地址, 默认监听所有网卡
  const onListen = (): void => {
    console.log(`[robofarm-backend] listening on ${host ?? '0.0.0.0'}:${port}`);
    if (devMode()) {
      console.log(
        '[robofarm-backend] 未配置 GitHub / HUSTAPP 登录, 已启用开发模式 (自动登录 local-dev)',
      );
    } else {
      console.log(
        `[robofarm-backend] 登录方式: GitHub=${githubConfigured() ? '已配置' : '未配置'}, HUSTAPP=${hustappConfigured() ? '已配置' : '未配置'}`,
      );
    }
  };
  startGithubHealthMonitor();
  startLimitedEventWatcher();
  startLimitedScheduler();
  const server = host
    ? createApp().listen(port, host, onListen)
    : createApp().listen(port, onListen);
  attachWebSocket(server);
}

main().catch((err) => {
  console.error('[robofarm-backend] 启动失败:', err);
  process.exit(1);
});

function tryLoadDotEnv(): void {
  const file = join(process.cwd(), '.env');
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8');
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
