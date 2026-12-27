// Backend API client (dev traffic is proxied to the backend via Vite).
export interface UserInfo {
  id: number;
  name: string;
  dev: boolean;
  avatar?: string | null;
}

async function jsonFetch(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; data: any }> {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

export const api = {
  get: (path: string) => jsonFetch(path),
  post: (path: string, body: unknown) =>
    jsonFetch(path, { method: 'POST', body: JSON.stringify(body) }),
};

export async function fetchUser(): Promise<UserInfo | null> {
  try {
    const { status, data } = await api.get('/auth/me');
    return status === 200 ? (data.user as UserInfo) : null;
  } catch {
    // 网络异常时按未登录处理 (调用方无需再捕获)
    return null;
  }
}

/** Open the WebSocket for a combat room. */
export function openRoomWs(roomId: string): WebSocket {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return new WebSocket(`${proto}://${location.host}/ws/combat/room/${roomId}`);
}

export interface AuthProviderState {
  configured: boolean;
  available: boolean;
  checking: boolean;
  lastCheckedAt: number | null;
  error: string | null;
}

export interface AuthProvidersResponse {
  devMode: boolean;
  providers: {
    github: AuthProviderState;
    hustapp: AuthProviderState;
  };
}

export async function fetchAuthProviders(): Promise<AuthProvidersResponse | null> {
  try {
    const { status, data } = await api.get('/auth/providers');
    return status === 200 ? (data as AuthProvidersResponse) : null;
  } catch {
    return null;
  }
}

export const loginUrls = {
  github: '/auth/github',
  hustapp: '/auth/hustapp',
} as const;

export const loginUrl = loginUrls.github;
