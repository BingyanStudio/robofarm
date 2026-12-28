// 玩家 TypeScript 代码的编译。前后端共用 (esbuild-wasm), 保证
// 编译产物完全一致, 从而保证玩家代码在前端与后端的执行结果一致。
//
// 编译策略: 将玩家代码与一个导出桩拼成单个模块, 用 esbuild 打包成
// IIFE 并挂到全局名 __ROBOFARM__ 上, 产物再交给平台沙箱执行。
// 这样玩家代码既可以写普通的 `function run(...)`, 也可以写带 import/export 的模块。
//
// 注意: 本模块不引用任何 Node 专属 API (browser 与 node 通用)。
// 各平台在启动时通过 setWasmUrl 指定 esbuild.wasm 的位置:
// - 前端: public/esbuild.wasm (由 scripts/copy-wasm.mjs 复制)
// - 后端: node_modules/esbuild-wasm/esbuild.wasm (file:// URL)
// - 测试: 同后端
import { build, initialize, version as esbuildWasmVersion } from 'esbuild-wasm';

const STUB = '\n;export const __robofarm_run = typeof run !== "undefined" ? run : null;\n';

/** 当前 esbuild-wasm JS 包版本 (必须与加载的 esbuild.wasm 二进制版本完全一致) */
export const ESBUILD_WASM_VERSION = esbuildWasmVersion;

/** 校验 esbuild.wasm 二进制是否包含当前 JS 版本字符串 (提前发现版本不匹配) */
export function esbuildWasmMatchesVersion(bytes: Uint8Array): boolean {
  const needle = new Uint8Array(ESBUILD_WASM_VERSION.length);
  for (let k = 0; k < needle.length; k++) needle[k] = ESBUILD_WASM_VERSION.charCodeAt(k);
  const limit = bytes.length - needle.length;
  for (let i = 0; i <= limit; i++) {
    let match = true;
    for (let j = 0; j < needle.length; j++) {
      if (bytes[i + j] !== needle[j]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

let wasmUrl: string | null = null;
let wasmModule: WebAssembly.Module | null = null;
let initPromise: Promise<void> | null = null;
/** 编译器初始化状态: idle=未开始 / loading=下载或初始化中 / ready=可编译 */
let initState: 'idle' | 'loading' | 'ready' = 'idle';

const isBrowser = typeof (globalThis as { location?: unknown }).location !== 'undefined';

/** 设置 esbuild.wasm 的 URL, 必须在首次编译前调用 (仅浏览器环境生效) */
export function setWasmUrl(url: string): void {
  wasmUrl = url;
}

/**
 * 设置 esbuild.wasm 的 WebAssembly.Module (Node 环境, 内存加载)。
 * 打包发布版 (server.cjs) 使用 esbuild-wasm 的浏览器入口在进程内编译,
 * 通过该函数注入 wasm, 无需磁盘上的 node_modules。
 */
export function setWasmModule(mod: WebAssembly.Module): void {
  wasmModule = mod;
}

function ensureInit(): Promise<void> {
  if (!initPromise) {
    initState = 'loading';
    let options: Record<string, unknown>;
    if (isBrowser) {
      // 浏览器: 必须通过 wasmURL 加载 esbuild.wasm (public/esbuild.wasm)
      options = { wasmURL: wasmUrl ?? '/esbuild.wasm' };
    } else if (wasmModule) {
      // 打包发布版: 进程内加载 wasm (worker: false 避免使用 Web Worker)
      options = { wasmModule, worker: false };
    } else {
      // 常规 Node: esbuild-wasm 自行使用包内磁盘上的 wasm 文件
      options = {};
    }
    initPromise = initialize(options as never)
      .then(() => {
        initState = 'ready';
      })
      .catch((err) => {
        initPromise = null;
        initState = 'idle';
        throw err;
      });
  }
  return initPromise;
}

/** 编译器是否已初始化过 (首次编译会下载 esbuild.wasm, 之后复用) */
export function isCompilerInitialized(): boolean {
  return initPromise !== null;
}

/** 编译器初始化状态, 用于日志提示 (下载中 / 可编译) */
export function compilerState(): 'idle' | 'loading' | 'ready' {
  return initState;
}

/**
 * 后台预热编译器: 页面加载后尽早开始下载并初始化 esbuild.wasm,
 * 使首次编译时直接 await 已在进行中的下载, 不必临时等待。
 * 幂等 (初始化只发生一次); 预热失败静默忽略, 首次编译会自动重试。
 */
export function prewarmCompiler(): void {
  void ensureInit().catch(() => {
    // 预热失败 (如离线) 不打扰用户, 首次编译时会重新初始化并提示
  });
}

export interface CompileError {
  message: string;
  line?: number;
  column?: number;
}

export type CompileResult = { ok: true; js: string } | { ok: false; errors: CompileError[] };

function fmtErrors(
  errors: { text: string; location?: { line?: number; column?: number } | null }[],
): CompileError[] {
  return errors.map((e) => ({
    message: e.text,
    line: e.location?.line,
    column: e.location?.column,
  }));
}

/**
 * 将玩家 TypeScript 源码编译为可在沙箱中执行的 IIFE。
 * 玩家代码中必须定义一个 `run(droneId)` 函数 (或导出它)。
 */
export async function compilePlayerCode(source: string): Promise<CompileResult> {
  await ensureInit();
  try {
    const result = await build({
      stdin: {
        contents: source + STUB,
        resolveDir: '.',
        sourcefile: 'player.ts',
        loader: 'ts',
      },
      bundle: true,
      write: false,
      outfile: 'out.js',
      format: 'iife',
      globalName: '__ROBOFARM__',
      platform: 'browser',
      target: ['es2020'],
      minify: false,
      sourcemap: false,
      legalComments: 'none',
      logLevel: 'silent',
    });
    if (result.errors && result.errors.length > 0) {
      return { ok: false, errors: fmtErrors(result.errors) };
    }
    const output = result.outputFiles?.[0];
    if (!output) return { ok: false, errors: [{ message: '编译失败: 无输出' }] };
    return { ok: true, js: output.text };
  } catch (err) {
    return {
      ok: false,
      errors: [{ message: err instanceof Error ? err.message : String(err) }],
    };
  }
}
