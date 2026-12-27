// 一键启动完整开发环境: shared 增量编译 + backend 热重载 + frontend Vite。
// 首次启动前先构建 shared 产物与 runner worker, 保证全新克隆也能直接运行。
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const isWindows = process.platform === 'win32';

function runOnce(label, args) {
  console.log(`[dev] ${label}...`);
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
  });
  if (result.error) {
    console.error(`[dev] ${label}失败: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`[dev] ${label}失败 (${result.signal ?? `退出码 ${result.status}`})`);
    process.exit(result.status ?? 1);
  }
}

runOnce('构建 shared', ['run', 'build:shared']);
runOnce('构建 runner worker', ['run', '--filter', '@robofarm/backend', 'build:worker']);

const services = [];
const colors = { shared: '\x1b[36m', backend: '\x1b[35m', frontend: '\x1b[32m' };
const reset = '\x1b[0m';
let shuttingDown = false;
let exitCode = 0;
let killTimer = null;

function prefixStream(stream, label, target) {
  let pending = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    pending += chunk;
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`${colors[label] ?? ''}[${label}]${reset} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (pending) target.write(`${colors[label] ?? ''}[${label}]${reset} ${pending}\n`);
    target.write('\n');
  });
}

function killService(service, signal) {
  if (service.exited) return;
  if (isWindows) {
    spawn('taskkill', ['/pid', String(service.child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-service.child.pid, signal);
  } catch {
    // 进程组可能已退出, 回退为直接结束子进程
    try {
      service.child.kill(signal);
    } catch {
      // 忽略已退出进程
    }
  }
}

function finish() {
  if (killTimer) clearTimeout(killTimer);
  process.exit(exitCode);
}

function maybeFinish() {
  if (shuttingDown && services.every((s) => s.exited)) finish();
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  exitCode = code;
  for (const service of services) killService(service, 'SIGTERM');
  if (services.every((s) => s.exited)) {
    finish();
    return;
  }
  killTimer = setTimeout(() => {
    for (const service of services) killService(service, 'SIGKILL');
    finish();
  }, 3000);
}

function startService(label, args) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !isWindows,
  });
  const service = { label, child, exited: false };
  services.push(service);
  prefixStream(child.stdout, label, process.stdout);
  prefixStream(child.stderr, label, process.stderr);
  child.on('error', (err) => {
    console.error(`[dev] ${label} 启动失败: ${err.message}`);
    if (!shuttingDown) shutdown(1);
  });
  child.on('exit', (code, signal) => {
    service.exited = true;
    if (!shuttingDown) {
      console.error(`[dev] ${label} 已退出 (${signal ?? `退出码 ${code}`}), 正在停止其余服务...`);
      shutdown(1);
      return;
    }
    maybeFinish();
  });
  return service;
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log('[dev] 启动 shared / backend / frontend...');
startService('shared', ['run', 'dev:shared']);
startService('backend', ['run', 'dev:backend']);
startService('frontend', ['run', 'dev:frontend']);
console.log('[dev] 前端 http://localhost:5173  后端 http://localhost:3001  (Ctrl+C 退出)');
