import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import { createSign, generateKeyPairSync, type KeyObject } from 'node:crypto';
import {
  profileFromHustappClaims,
  resetHustappOidcCacheForTest,
  resolveHustappProfile,
  verifyHustappIdToken,
} from '../src/hustapp-oidc';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const kid = 'test-key';
const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' };

let server: ReturnType<typeof Bun.serve>;
let origin = '';
let issuedNonce = 'nonce-1';
const savedEnv = {
  issuer: process.env.HUSTAPP_ISSUER,
  clientId: process.env.HUSTAPP_CLIENT_ID,
  clientSecret: process.env.HUSTAPP_CLIENT_SECRET,
};
let tokenRequest: URLSearchParams | null = null;
let tokenClaims: Record<string, unknown> | null = null;

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

function signIdToken(payload: Record<string, unknown>, key: KeyObject = privateKey): string {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const body = base64url(JSON.stringify(payload));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${body}`);
  signer.end();
  const sig = signer.sign(key).toString('base64url');
  return `${header}.${body}.${sig}`;
}

function claims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: origin,
    sub: 'user-subject-1',
    aud: 'test-client',
    exp: Math.floor(Date.now() / 1000) + 300,
    nonce: issuedNonce,
    preferred_username: 'huster',
    nickname: 'Huster',
    picture: 'https://example.com/avatar.png',
    ...overrides,
  };
}

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === '/.well-known/openid-configuration') {
        return Response.json({
          issuer: origin,
          authorization_endpoint: `${origin}/api/oidc/authorize`,
          token_endpoint: `${origin}/api/oidc/token`,
          userinfo_endpoint: `${origin}/api/oidc/userinfo`,
          jwks_uri: `${origin}/.well-known/jwks.json`,
        });
      }
      if (url.pathname === '/.well-known/jwks.json') {
        return Response.json({ keys: [publicJwk] });
      }
      if (url.pathname === '/api/oidc/token') {
        tokenRequest = new URLSearchParams(await req.text());
        return Response.json({
          access_token: 'access-token',
          id_token: signIdToken(tokenClaims ?? claims()),
          token_type: 'Bearer',
        });
      }
      if (url.pathname === '/api/oidc/userinfo') {
        return Response.json({
          sub: 'user-subject-1',
          preferred_username: 'info-user',
          picture: 'https://example.com/info.png',
        });
      }
      return new Response('not found', { status: 404 });
    },
  });
  origin = server.url.origin;
});

afterAll(() => {
  server.stop(true);
  const restore = (name: string, value: string | undefined): void => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  restore('HUSTAPP_ISSUER', savedEnv.issuer);
  restore('HUSTAPP_CLIENT_ID', savedEnv.clientId);
  restore('HUSTAPP_CLIENT_SECRET', savedEnv.clientSecret);
});

beforeEach(() => {
  process.env.HUSTAPP_ISSUER = origin;
  process.env.HUSTAPP_CLIENT_ID = 'test-client';
  process.env.HUSTAPP_CLIENT_SECRET = 'test-secret';
  resetHustappOidcCacheForTest();
  issuedNonce = 'nonce-1';
  tokenRequest = null;
  tokenClaims = null;
});

describe('HUSTAPP OIDC', () => {
  it('授权码 + PKCE 换取令牌并解析用户资料', async () => {
    const profile = await resolveHustappProfile(
      'auth-code',
      'https://farm.example.com/auth/hustapp/callback',
      'pkce-verifier',
      issuedNonce,
    );
    expect(profile).toEqual({
      subject: 'user-subject-1',
      name: 'huster',
      avatarUrl: 'https://example.com/avatar.png',
    });
    expect(tokenRequest?.get('grant_type')).toBe('authorization_code');
    expect(tokenRequest?.get('client_id')).toBe('test-client');
    expect(tokenRequest?.get('client_secret')).toBe('test-secret');
    expect(tokenRequest?.get('code_verifier')).toBe('pkce-verifier');
    expect(tokenRequest?.get('redirect_uri')).toBe(
      'https://farm.example.com/auth/hustapp/callback',
    );
  });

  it('id_token 缺资料时回退 userinfo', async () => {
    tokenClaims = claims({
      preferred_username: undefined,
      nickname: undefined,
      picture: undefined,
    });
    const profile = await resolveHustappProfile(
      'auth-code',
      'https://farm.example.com/auth/hustapp/callback',
      'pkce-verifier',
      issuedNonce,
    );
    expect(profile.name).toBe('info-user');
    expect(profile.avatarUrl).toBe('https://example.com/info.png');
  });

  it('拒绝 nonce / audience / 过期 / 篡改签名', async () => {
    await expect(
      verifyHustappIdToken(signIdToken(claims({ nonce: 'wrong' })), issuedNonce),
    ).rejects.toThrow('nonce');
    await expect(
      verifyHustappIdToken(signIdToken(claims({ aud: 'other' })), issuedNonce),
    ).rejects.toThrow('audience');
    await expect(
      verifyHustappIdToken(
        signIdToken(claims({ exp: Math.floor(Date.now() / 1000) - 3600 })),
        issuedNonce,
      ),
    ).rejects.toThrow('过期');
    const valid = signIdToken(claims());
    const [h, p, sig] = valid.split('.');
    const tampered = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
    await expect(verifyHustappIdToken(`${h}.${p}.${tampered}`, issuedNonce)).rejects.toThrow(
      '签名',
    );
  });

  it('资料清理: 非法头像回退 null, 缺失显示名生成回退名', () => {
    const profile = profileFromHustappClaims({
      iss: origin,
      sub: 'abcdef123456',
      aud: 'test-client',
      exp: 0,
      picture: 'javascript:alert(1)',
    });
    expect(profile.name).toBe('HUSTAPP-abcdef12');
    expect(profile.avatarUrl).toBeNull();
  });
});
