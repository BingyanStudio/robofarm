// 将 esbuild-wasm 的 wasm 文件复制到 public/, 供浏览器端编译玩家代码使用。
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const wasmDir = join(root, '..', '..', 'node_modules', 'esbuild-wasm');
const wasm = join(wasmDir, 'esbuild.wasm');
const { version } = JSON.parse(readFileSync(join(wasmDir, 'package.json'), 'utf8'));
if (!readFileSync(wasm).includes(Buffer.from(version))) {
  throw new Error(`esbuild.wasm 与 esbuild-wasm ${version} 不匹配, 请重新运行 bun install`);
}
const targetDir = join(root, 'public');
mkdirSync(targetDir, { recursive: true });
copyFileSync(wasm, join(targetDir, 'esbuild.wasm'));
console.log('[copy-wasm] public/esbuild.wasm');
