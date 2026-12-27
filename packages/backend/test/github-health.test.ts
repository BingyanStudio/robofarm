import { afterAll, afterEach, beforeAll, describe, expect, it } from 'bun:test';
import express from 'express';
import { createAuthRouter } from '../src/auth';
import {
  checkGithubHealth,
  githubHealthStatus,
  resetGithubHealthForTest,
  startGithubHealthMonitor,
} from '../src/github-health';

let appServer: ReturnType<ReturnType<typeof express>['listen']>;
let origin = '';
const savedEnv = {
  git: process.env.GITHUB_CLIENT_ID,
  hustapp: process.env.HUSTAPP_CLIENT_ID,
  interval: process.env.GITHUB_HEALTH_INTERVAL_MS,
};

beforeAll(() => {
  process.env.GITHUB_CLIENT_ID = 'gh-client';
  const app = express();
  app.use('/auth', createAuthRouter());
  appServer = app.listen(0, '127.0.0.1');
  origin = `http://127.0.0.1:${(appServer.address() as { port: number }).port}`;
});

afterAll(() => {
  appServer.close();
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(() => {
  resetGithubHealthForTest();
  restoreEnv('GITHUB_CLIENT_ID', savedEnv.git);
  restoreEnv('HUSTAPP_CLIENT_ID', savedEnv.hustapp);
  restoreEnv('GITHUB_HEALTH_INTERVAL_MS', savedEnv.interval);
});

describe('GitHub 可达性监控', () => {
  it('探测失败后标记不可用, 恢复后重新可用', async () => {
    resetGithubHealthForTest();
    process.env.GITHUB_CLIENT_ID = 'gh-client';
    await checkGithubHealth(async () => ({ ok: false, error: 'network down' }));
    expect(githubHealthStatus()).toMatchObject({
      configured: true,
      available: false,
      lastError: 'network down',
    });
    expect(githubHealthStatus().lastCheckedAt).not.toBeNull();

    await checkGithubHealth(async () => ({ ok: true, error: null }));
    expect(githubHealthStatus()).toMatchObject({
      configured: true,
      available: true,
      lastError: null,
    });
  });

  it('定期监控可启动并停止', async () => {
    resetGithubHealthForTest();
    process.env.GITHUB_CLIENT_ID = 'gh-client';
    process.env.GITHUB_HEALTH_INTERVAL_MS = '20';
    const stop = startGithubHealthMonitor(async () => ({ ok: true, error: null }));
    await new Promise((r) => setTimeout(r, 80));
    stop();
    expect(githubHealthStatus().lastCheckedAt).not.toBeNull();
  });

  it('/auth/providers 返回 GitHub 状态, 不可用时 /auth/github 回退错误', async () => {
    resetGithubHealthForTest();
    process.env.GITHUB_CLIENT_ID = 'gh-client';
    await checkGithubHealth(async () => ({ ok: false, error: 'down' }));
    const providers = await fetch(`${origin}/auth/providers`).then((r) => r.json());
    expect(providers.providers.github).toMatchObject({
      configured: true,
      available: false,
      error: 'down',
    });

    const res = await fetch(`${origin}/auth/github`, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('login_error=github_unavailable');
  });

  it('GitHub 恢复可用后 /auth/providers 标记可用', async () => {
    resetGithubHealthForTest();
    process.env.GITHUB_CLIENT_ID = 'gh-client';
    await checkGithubHealth(async () => ({ ok: true, error: null }));
    const providers = await fetch(`${origin}/auth/providers`).then((r) => r.json());
    expect(providers.providers.github.available).toBe(true);
  });
});
