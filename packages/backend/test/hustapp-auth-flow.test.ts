import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import express from 'express';
import { createHash, createSign, generateKeyPairSync } from 'node:crypto';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuthRouter, mcpLoginFinish, mcpLoginStart, userFromToken } from '../src/auth';
import { resetHustappOidcCacheForTest } from '../src/hustapp-oidc';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../src/mcp/server';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const publicJwk = {
  ...publicKey.export({ format: 'jwk' }),
  kid: 'flow-key',
  use: 'sig',
  alg: 'RS256',
};
const dbPath = join(tmpdir(), `robofarm-auth-flow-${process.pid}-${Date.now()}.db`);
const savedEnv = {
  db: process.env.DB_PATH,
  git: process.env.GITHUB_CLIENT_ID,
  issuer: process.env.HUSTAPP_ISSUER,
  clientId: process.env.HUSTAPP_CLIENT_ID,
  secret: process.env.HUSTAPP_CLIENT_SECRET,
  origin: process.env.BACKEND_ORIGIN,
  frontend: process.env.FRONTEND_ORIGIN,
};

let oidc: ReturnType<typeof Bun.serve>;
let appServer: ReturnType<ReturnType<typeof express>['listen']>;
let apiOrigin = '';
let oidcOrigin = '';
let tokenVerifier = '';

const b64 = (v: string) => Buffer.from(v).toString('base64url');

function signIdToken(payload: Record<string, unknown>): string {
  const h = b64(JSON.stringify({ alg: 'RS256', kid: 'flow-key' }));
  const p = b64(JSON.stringify(payload));
  const signer = createSign('RSA-SHA256');
  signer.update(`${h}.${p}`);
  signer.end();
  return `${h}.${p}.${signer.sign(privateKey).toString('base64url')}`;
}

function setEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

beforeAll(() => {
  process.env.DB_PATH = dbPath;
  delete process.env.GITHUB_CLIENT_ID;
  process.env.HUSTAPP_CLIENT_ID = 'flow-client';
  process.env.HUSTAPP_CLIENT_SECRET = 'flow-secret';
  process.env.FRONTEND_ORIGIN = 'http://farm.test';
  process.env.BACKEND_ORIGIN = 'http://api.test';
  oidc = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === '/.well-known/openid-configuration') {
        return Response.json({
          issuer: oidcOrigin,
          authorization_endpoint: `${oidcOrigin}/authorize`,
          token_endpoint: `${oidcOrigin}/token`,
          jwks_uri: `${oidcOrigin}/jwks`,
        });
      }
      if (url.pathname === '/jwks') return Response.json({ keys: [publicJwk] });
      if (url.pathname === '/token') {
        const body = new URLSearchParams(await req.text());
        tokenVerifier = body.get('code_verifier') ?? '';
        const nonce = (globalThis as { __nonce?: string }).__nonce ?? '';
        return Response.json({
          access_token: 'access',
          id_token: signIdToken({
            iss: oidcOrigin,
            sub: 'flow-sub-1',
            aud: 'flow-client',
            exp: Math.floor(Date.now() / 1000) + 300,
            nonce,
            preferred_username: 'flow-user',
            picture: 'https://example.com/flow.png',
          }),
        });
      }
      return new Response('not found', { status: 404 });
    },
  });
  oidcOrigin = oidc.url.origin;
  process.env.HUSTAPP_ISSUER = oidcOrigin;
  resetHustappOidcCacheForTest();

  const app = express();
  app.use('/auth', createAuthRouter());
  appServer = app.listen(0, '127.0.0.1');
  apiOrigin = `http://127.0.0.1:${(appServer.address() as { port: number }).port}`;
});

afterAll(() => {
  appServer.close();
  oidc.stop(true);
  resetHustappOidcCacheForTest();
  setEnv('DB_PATH', savedEnv.db);
  setEnv('GITHUB_CLIENT_ID', savedEnv.git);
  setEnv('HUSTAPP_ISSUER', savedEnv.issuer);
  setEnv('HUSTAPP_CLIENT_ID', savedEnv.clientId);
  setEnv('HUSTAPP_CLIENT_SECRET', savedEnv.secret);
  setEnv('BACKEND_ORIGIN', savedEnv.origin);
  setEnv('FRONTEND_ORIGIN', savedEnv.frontend);
  try {
    unlinkSync(dbPath);
  } catch {
    // 忽略清理失败
  }
});

describe('HUSTAPP OIDC 登录路由', () => {
  it('providers 返回 HUSTAPP 已配置且非开发模式', async () => {
    const data = await fetch(`${apiOrigin}/auth/providers`).then((r) => r.json());
    expect(data.devMode).toBe(false);
    expect(data.providers.hustapp).toMatchObject({ configured: true, available: true });
    expect(data.providers.github).toMatchObject({ configured: false, available: false });
  });

  it('授权跳转 -> PKCE 回调 -> 创建独立 HUSTAPP 会话', async () => {
    const start = await fetch(`${apiOrigin}/auth/hustapp`, { redirect: 'manual' });
    expect(start.status).toBe(302);
    const location = new URL(start.headers.get('location') ?? '');
    expect(`${location.origin}${location.pathname}`).toBe(`${oidcOrigin}/authorize`);
    expect(location.searchParams.get('client_id')).toBe('flow-client');
    expect(location.searchParams.get('redirect_uri')).toBe('http://api.test/auth/hustapp/callback');
    expect(location.searchParams.get('scope')).toBe('openid profile');
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    const state = location.searchParams.get('state') ?? '';
    const nonce = location.searchParams.get('nonce') ?? '';
    const challenge = location.searchParams.get('code_challenge') ?? '';
    (globalThis as { __nonce?: string }).__nonce = nonce;
    const txCookie = start.headers.get('set-cookie')?.split(';')[0] ?? '';

    const cb = await fetch(`${apiOrigin}/auth/hustapp/callback?code=abc&state=${state}`, {
      headers: { Cookie: txCookie },
      redirect: 'manual',
    });
    expect(cb.status).toBe(302);
    expect(cb.headers.get('location')).toBe('http://farm.test/#/menu');
    expect(createHash('sha256').update(tokenVerifier).digest('base64url')).toBe(challenge);
    const sessionCookie = cb.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .find((c) => c.startsWith('robofarm_session='));
    expect(sessionCookie).toBeTruthy();

    const me = await fetch(`${apiOrigin}/auth/me`, {
      headers: { Cookie: sessionCookie! },
    }).then((r) => r.json());
    expect(me.user).toMatchObject({
      name: 'flow-user',
      dev: false,
      avatar: 'https://example.com/flow.png',
    });
  });

  it('MCP HUSTAPP 登录: 无 Cookie 回调 -> login_finish 领取 token', async () => {
    const start = await mcpLoginStart('http://api.test', 'hustapp');
    expect(start.provider).toBe('hustapp');
    expect(start.dev).toBe(false);
    expect(start.state).toBeTruthy();
    const authorizeUrl = new URL(start.authorizeUrl ?? '');
    expect(`${authorizeUrl.origin}${authorizeUrl.pathname}`).toBe(`${oidcOrigin}/authorize`);
    expect(authorizeUrl.searchParams.get('state')).toBe(start.state!);
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(
      'http://api.test/auth/hustapp/callback',
    );
    (globalThis as { __nonce?: string }).__nonce = authorizeUrl.searchParams.get('nonce') ?? '';

    const cb = await fetch(
      `${apiOrigin}/auth/hustapp/callback?code=mcp-code&state=${start.state}`,
      { redirect: 'manual' },
    );
    expect(cb.status).toBe(302);
    expect(cb.headers.get('location')).toBe('http://farm.test/#/menu');

    const finished = mcpLoginFinish(start.state!);
    expect('token' in finished).toBe(true);
    if ('token' in finished) {
      expect(userFromToken(finished.token)).toMatchObject({ name: 'flow-user', dev: false });
    }
  });

  it('MCP 工具 login_start(provider=hustapp) -> 无 Cookie 回调 -> login_finish', async () => {
    const server = createMcpServer({ baseUrl: 'http://api.test' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'hustapp-flow-test', version: '1.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const startResult = await client.callTool({
        name: 'login_start',
        arguments: { provider: 'hustapp' },
      });
      expect(startResult.isError).not.toBe(true);
      const start = JSON.parse((startResult.content as { text: string }[])[0].text);
      expect(start).toMatchObject({ provider: 'hustapp', dev: false });
      expect(start.providers.providers.hustapp).toMatchObject({
        configured: true,
        available: true,
      });
      const authorizeUrl = new URL(start.authorizeUrl);
      expect(`${authorizeUrl.origin}${authorizeUrl.pathname}`).toBe(`${oidcOrigin}/authorize`);
      (globalThis as { __nonce?: string }).__nonce = authorizeUrl.searchParams.get('nonce') ?? '';

      const cb = await fetch(
        `${apiOrigin}/auth/hustapp/callback?code=tool-code&state=${start.state}`,
        {
          redirect: 'manual',
        },
      );
      expect(cb.status).toBe(302);

      const finishResult = await client.callTool({
        name: 'login_finish',
        arguments: { state: start.state },
      });
      expect(finishResult.isError).not.toBe(true);
      const finish = JSON.parse((finishResult.content as { text: string }[])[0].text);
      expect(userFromToken(finish.token)).toMatchObject({ name: 'flow-user', dev: false });
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('state 无效时回退 hustapp_state 错误', async () => {
    const cb = await fetch(`${apiOrigin}/auth/hustapp/callback?code=abc&state=bad`, {
      redirect: 'manual',
    });
    expect(cb.status).toBe(302);
    expect(cb.headers.get('location')).toContain('login_error=hustapp_state');
  });
});
