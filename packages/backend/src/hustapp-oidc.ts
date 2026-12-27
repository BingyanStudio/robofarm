// HUSTAPP OIDC 客户端: Discovery、授权码 + PKCE、JWKS 验签与用户资料解析。
import { createPublicKey, verify } from 'node:crypto';

interface JsonWebKey {
  kty?: string;
  use?: string;
  kid?: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
}

export const DEFAULT_HUSTAPP_ISSUER = 'https://hustapp-api.hust.online';

export interface HustappOidcMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  jwks_uri: string;
}

export interface HustappClaims {
  iss: string;
  sub: string;
  aud: string | string[];
  exp: number;
  nonce?: string;
  preferred_username?: string;
  nickname?: string;
  picture?: string;
  [key: string]: unknown;
}

export interface HustappProfile {
  subject: string;
  name: string;
  avatarUrl: string | null;
}

const REQUEST_TIMEOUT_MS = 8_000;
const DISCOVERY_TTL_MS = 10 * 60 * 1000;
const JWKS_TTL_MS = 5 * 60 * 1000;

export function hustappConfigured(): boolean {
  return Boolean(
    process.env.HUSTAPP_CLIENT_ID?.trim() && process.env.HUSTAPP_CLIENT_SECRET?.trim(),
  );
}

function issuerBase(): string {
  const raw = process.env.HUSTAPP_ISSUER?.trim() || DEFAULT_HUSTAPP_ISSUER;
  const trimmed = raw.replace(/\/+$/, '');
  const suffix = '/.well-known/openid-configuration';
  return trimmed.endsWith(suffix) ? trimmed.slice(0, -suffix.length) : trimmed;
}

export function normalizeIssuer(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (controller.signal.aborted) {
      throw Object.assign(new Error(`请求超时: ${url}`), { cause: err });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

let metadataCache: { issuer: string; value: HustappOidcMetadata; fetchedAt: number } | null = null;
let jwksCache: { uri: string; keys: JsonWebKey[]; fetchedAt: number } | null = null;

/** 获取并缓存 OIDC Discovery 元数据 */
export async function getHustappMetadata(): Promise<HustappOidcMetadata> {
  const issuer = issuerBase();
  if (
    metadataCache &&
    metadataCache.issuer === issuer &&
    Date.now() - metadataCache.fetchedAt < DISCOVERY_TTL_MS
  ) {
    return metadataCache.value;
  }
  const url = `${issuer}/.well-known/openid-configuration`;
  const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`OIDC Discovery 失败 (HTTP ${res.status})`);
  const data = (await res.json()) as Partial<HustappOidcMetadata>;
  if (!data.issuer || !data.authorization_endpoint || !data.token_endpoint || !data.jwks_uri) {
    throw new Error('OIDC Discovery 缺少必要字段');
  }
  if (normalizeIssuer(data.issuer) !== issuer) {
    throw new Error(`OIDC issuer 不匹配: ${data.issuer}`);
  }
  const value: HustappOidcMetadata = {
    issuer: data.issuer,
    authorization_endpoint: data.authorization_endpoint,
    token_endpoint: data.token_endpoint,
    userinfo_endpoint: data.userinfo_endpoint,
    jwks_uri: data.jwks_uri,
  };
  metadataCache = { issuer, value, fetchedAt: Date.now() };
  return value;
}

async function fetchJwks(uri: string, force = false): Promise<JsonWebKey[]> {
  if (
    !force &&
    jwksCache &&
    jwksCache.uri === uri &&
    Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS
  ) {
    return jwksCache.keys;
  }
  const res = await fetchWithTimeout(uri, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`JWKS 获取失败 (HTTP ${res.status})`);
  const data = (await res.json()) as { keys?: JsonWebKey[] };
  if (!Array.isArray(data.keys) || data.keys.length === 0) throw new Error('JWKS 没有可用密钥');
  jwksCache = { uri, keys: data.keys, fetchedAt: Date.now() };
  return data.keys;
}

export interface HustappTokenSet {
  accessToken: string;
  idToken: string;
}

/** 授权码换取令牌 (client_secret_post) */
export async function exchangeHustappCode(
  code: string,
  redirectUri: string,
  codeVerifier: string,
): Promise<HustappTokenSet> {
  const meta = await getHustappMetadata();
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: process.env.HUSTAPP_CLIENT_ID?.trim() ?? '',
    client_secret: process.env.HUSTAPP_CLIENT_SECRET?.trim() ?? '',
    code_verifier: codeVerifier,
  });
  const res = await fetchWithTimeout(meta.token_endpoint, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // 下方统一报错
  }
  if (!res.ok) {
    const err = typeof data.error === 'string' ? data.error : `HTTP ${res.status}`;
    const desc = typeof data.error_description === 'string' ? `: ${data.error_description}` : '';
    throw new Error(`OIDC 令牌交换失败 (${err}${desc})`);
  }
  if (typeof data.access_token !== 'string' || typeof data.id_token !== 'string') {
    throw new Error('OIDC 令牌响应缺少 access_token 或 id_token');
  }
  return { accessToken: data.access_token, idToken: data.id_token };
}

function decodeJwtPart<T>(part: string, label: string): T {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as T;
  } catch {
    throw new Error(`id_token ${label} 解析失败`);
  }
}

/** 校验 id_token 签名与标准声明 (RS256 / iss / aud / exp / nonce) */
export async function verifyHustappIdToken(
  idToken: string,
  expectedNonce: string,
): Promise<HustappClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('id_token 格式错误');
  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const header = decodeJwtPart<{ alg?: string; kid?: string }>(encodedHeader, 'header');
  if (header.alg !== 'RS256') throw new Error(`不支持的 id_token 签名算法: ${header.alg ?? '无'}`);
  const claims = decodeJwtPart<HustappClaims>(encodedPayload, 'payload');
  const meta = await getHustappMetadata();
  const expectedIssuer = normalizeIssuer(meta.issuer);
  if (typeof claims.iss !== 'string' || normalizeIssuer(claims.iss) !== expectedIssuer) {
    throw new Error('id_token issuer 不匹配');
  }
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(process.env.HUSTAPP_CLIENT_ID?.trim() ?? '')) {
    throw new Error('id_token audience 不匹配');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || claims.exp + 60 < nowSec) {
    throw new Error('id_token 已过期');
  }
  if (typeof claims.nonce !== 'string' || claims.nonce !== expectedNonce) {
    throw new Error('id_token nonce 不匹配');
  }
  if (typeof claims.sub !== 'string' || claims.sub.length === 0) {
    throw new Error('id_token 缺少 sub');
  }
  const signature = Buffer.from(encodedSig, 'base64url');
  const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`);

  const pickKeys = (keys: JsonWebKey[]): JsonWebKey[] => {
    const usable = keys.filter((k) => k.kty === 'RSA' && (!k.use || k.use === 'sig'));
    if (header.kid) {
      const matched = usable.filter((k) => k.kid === header.kid);
      if (matched.length > 0) return matched;
    }
    return header.kid ? [] : usable;
  };

  let keys = pickKeys(await fetchJwks(meta.jwks_uri));
  if (keys.length === 0) keys = pickKeys(await fetchJwks(meta.jwks_uri, true));
  for (const jwk of keys) {
    try {
      const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
      if (verify('RSA-SHA256', signingInput, publicKey, signature)) return claims;
    } catch {
      // 尝试下一个密钥
    }
  }
  throw new Error('id_token 签名校验失败');
}

/** 用 access_token 获取 userinfo (仅在 id_token 缺资料时作为补充) */
export async function fetchHustappUserInfo(
  accessToken: string,
): Promise<Record<string, unknown> | null> {
  const meta = await getHustappMetadata();
  if (!meta.userinfo_endpoint) return null;
  try {
    const res = await fetchWithTimeout(meta.userinfo_endpoint, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function cleanText(value: unknown, maxLen = 64): string | null {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return cleaned ? cleaned.slice(0, maxLen) : null;
}

function cleanAvatar(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** 将已验证的 claims (及可选 userinfo) 归一化为游戏用户资料 */
export function profileFromHustappClaims(
  claims: HustappClaims,
  userinfo: Record<string, unknown> | null = null,
): HustappProfile {
  const info = userinfo && userinfo.sub === claims.sub ? userinfo : ({} as Record<string, unknown>);
  const name =
    cleanText(claims.preferred_username) ??
    cleanText(claims.nickname) ??
    cleanText(info.preferred_username) ??
    cleanText(info.nickname) ??
    `HUSTAPP-${claims.sub.slice(0, 8)}`;
  const avatarUrl = cleanAvatar(claims.picture) ?? cleanAvatar(info.picture);
  return { subject: claims.sub, name, avatarUrl };
}

/** 完整完成 HUSTAPP 授权码登录的资料解析 */
export async function resolveHustappProfile(
  code: string,
  redirectUri: string,
  codeVerifier: string,
  expectedNonce: string,
): Promise<HustappProfile> {
  const tokens = await exchangeHustappCode(code, redirectUri, codeVerifier);
  const claims = await verifyHustappIdToken(tokens.idToken, expectedNonce);
  const missingProfile =
    (!cleanText(claims.preferred_username) && !cleanText(claims.nickname)) ||
    !cleanAvatar(claims.picture);
  const userinfo = missingProfile ? await fetchHustappUserInfo(tokens.accessToken) : null;
  return profileFromHustappClaims(claims, userinfo);
}

/** 测试用: 清除 Discovery / JWKS 缓存 */
export function resetHustappOidcCacheForTest(): void {
  metadataCache = null;
  jwksCache = null;
}
