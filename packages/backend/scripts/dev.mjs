// 后端开发启动器: 后端运行后会 process.chdir() 到稳定工作目录, 若 --watch
// 使用相对入口路径, 重启时会从新 cwd 解析 src/index.ts 而失败, 因此传入绝对路径。
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const child = spawn(
  process.execPath,
  ['--watch', '--no-clear-screen', join(root, 'src/index.ts')],
  {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
  },
);

function forward(signal) {
  try {
    child.kill(signal);
  } catch {
    // 子进程可能已退出
  }
}

process.on('SIGINT', () => forward('SIGINT'));
process.on('SIGTERM', () => forward('SIGTERM'));
child.on('error', (err) => {
  console.error(`[dev-backend] 启动失败: ${err.message}`);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 0));
