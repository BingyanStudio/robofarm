// GitHub 可达性监控: GitHub 网络不稳定时, 后端定期探测并通知前端禁用 GitHub 登录。
export interface GithubHealth {
  configured: boolean;
  available: boolean;
  lastCheckedAt: number | null;
  lastError: string | null;
}

export interface GithubProbeResult {
  ok: boolean;
  error: string | null;
}

const DEFAULT_INTERVAL_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 5_000;
const PROBE_URLS = ['https://github.com', 'https://api.github.com'];

export function githubConfigured(): boolean {
  return Boolean(process.env.GITHUB_CLIENT_ID?.trim());
}

function envMs(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const health: GithubHealth = {
  configured: false,
  available: false,
  lastCheckedAt: null,
  lastError: null,
};

export function githubHealthStatus(): GithubHealth {
  return { ...health, configured: githubConfigured() };
}

/** 探测单个地址: 收到 < 500 的 HTTP 响应视为可达; 网络错误/超时/5xx 视为不可达 */
async function probeUrl(url: string, timeoutMs: number): Promise<GithubProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
    });
    if (res.status >= 500) return { ok: false, error: `${url} HTTP ${res.status}` };
    return { ok: true, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const reason = controller.signal.aborted ? '请求超时' : message;
    return { ok: false, error: `${url} ${reason}` };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeGithub(fetchTimeoutMs = DEFAULT_TIMEOUT_MS): Promise<GithubProbeResult> {
  const results = await Promise.all(PROBE_URLS.map((url) => probeUrl(url, fetchTimeoutMs)));
  const failed = results.find((r) => !r.ok);
  return failed ? { ok: false, error: failed.error } : { ok: true, error: null };
}

let inFlight: Promise<GithubHealth> | null = null;

/** 执行一次健康检查并更新缓存状态 (并发调用复用同一次探测) */
export function checkGithubHealth(
  probe: () => Promise<GithubProbeResult> = () => probeGithub(),
): Promise<GithubHealth> {
  if (!githubConfigured()) {
    health.configured = false;
    health.available = false;
    health.lastCheckedAt = null;
    health.lastError = null;
    return Promise.resolve(githubHealthStatus());
  }
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const result = await probe();
    const now = Date.now();
    health.configured = true;
    health.available = result.ok;
    health.lastCheckedAt = now;
    health.lastError = result.error;
    if (!result.ok) {
      console.warn(`[auth] GitHub 探测不可达: ${result.error ?? '未知错误'}`);
    }
    return githubHealthStatus();
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/** 启动后台定期探测; 返回停止函数 (测试/优雅退出使用) */
export function startGithubHealthMonitor(
  probe: () => Promise<GithubProbeResult> = () => probeGithub(),
): () => void {
  void checkGithubHealth(probe);
  const interval = setInterval(
    () => {
      void checkGithubHealth(probe);
    },
    envMs('GITHUB_HEALTH_INTERVAL_MS', DEFAULT_INTERVAL_MS),
  );
  interval.unref?.();
  return () => clearInterval(interval);
}

/** 测试用: 重置缓存状态 */
export function resetGithubHealthForTest(): void {
  health.configured = false;
  health.available = false;
  health.lastCheckedAt = null;
  health.lastError = null;
  inFlight = null;
}
