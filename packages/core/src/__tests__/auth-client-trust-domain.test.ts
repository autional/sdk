import { describe, it, expect, afterEach, vi } from 'vitest';
import { TokenManager } from '../token-manager';
import { AuthClient } from '../auth-client';
import { AutionalConfigError, AutionalAuthError } from '../errors';
import { deriveStoragePrefix, issuerScope } from '../issuer-scope';
import { savePkceSession, loadPkceSession } from '../pkce';
import type { Discovery } from '../discovery';
import type { StorageAdapter } from '../platform/types';

class MockStorage implements StorageAdapter {
  store = new Map<string, string>();
  getItem(k: string) { return this.store.get(k) ?? null; }
  setItem(k: string, v: string) { this.store.set(k, v); }
  removeItem(k: string) { this.store.delete(k); }
}

interface RecordedRequest { url: string; method: string; body: string; headers: Record<string, string> }

function createMockHttp(responses: Record<string, unknown>) {
  const requests: RecordedRequest[] = [];
  return {
    request: async (url: string, init?: RequestInit) => {
      const method = init?.method || 'GET';
      requests.push({ url, method, body: (init?.body as string) || '', headers: (init?.headers as Record<string, string>) || {} });
      const key = `${method} ${url}`;
      const res = responses[key];
      if (!res) {
        return new Response(JSON.stringify({ code: 404, message: `Unexpected: ${key}` }), { status: 404 });
      }
      const status = (res as any).__status || 200;
      return new Response(JSON.stringify(res), { status, headers: { 'Content-Type': 'application/json' } });
    },
    getRequests: () => requests,
    getLastRequest: () => (requests.length ? requests[requests.length - 1] : null),
  };
}

function stubBrowserWindow(origin = 'https://app.example.com', hostname = 'app.example.com') {
  const sessionStore = new Map<string, string>();
  const localStore = new Map<string, string>();
  const win = {
    location: { origin, hostname, href: '' },
    sessionStorage: {
      getItem: (k: string) => sessionStore.get(k) ?? null,
      setItem: (k: string, v: string) => { sessionStore.set(k, v); },
      removeItem: (k: string) => { sessionStore.delete(k); },
    },
    localStorage: {
      getItem: (k: string) => localStore.get(k) ?? null,
      setItem: (k: string, v: string) => { localStore.set(k, v); },
      removeItem: (k: string) => { localStore.delete(k); },
    },
  };
  vi.stubGlobal('window', win);
  return { win, sessionStore, localStore };
}

function createToken(expInSeconds = 900, iss?: string): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({
    sub: 'user-1', exp: Math.floor(Date.now() / 1000) + expInSeconds, ...(iss ? { iss } : {}),
  }));
  return `${header}.${payload}.sig`;
}

const BASE_URL = 'https://api.example.com';

function plainAuthConfig(extra: Record<string, unknown> = {}) {
  return {
    data: {
      tenant_id: 't1',
      login_methods: ['password'],
      password_policy: { password_transmission: 'plain', min_length: 8 },
      ...extra,
    },
  };
}

describe('AuthClient trust-domain endpoints (AC2.5)', () => {
  afterEach(() => vi.unstubAllGlobals());

  function setup(responses: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    const http = createMockHttp(responses);
    const storage = new MockStorage();
    const tokenManager = new TokenManager(storage);
    const client = new AuthClient({ tokenManager, http, baseUrl: BASE_URL, appId: 'app-1', ...extra });
    return { http, storage, tokenManager, client };
  }

  it('loginWithOAuth requests custom authorize endpoint (config.authorizeUrl)', async () => {
    const { win } = stubBrowserWindow();
    const { client } = setup({}, { authorizeUrl: 'https://auth.custom.example/authorize' });
    await client.loginWithOAuth({});
    expect(new URL(win.location.href).origin).toBe('https://auth.custom.example');
    expect(new URL(win.location.href).pathname).toBe('/authorize');
  });

  it('handleOAuthCallback exchanges code at custom token endpoint', async () => {
    stubBrowserWindow();
    const TOKEN = 'https://custom.example/token';
    const USERINFO = 'https://custom.example/userinfo';
    const { http, client } = setup({
      [`POST ${TOKEN}`]: { access_token: createToken(3600), refresh_token: 'rt', expires_in: 3600 },
      [`GET ${USERINFO}`]: { sub: 'u1' },
    }, { endpoints: { token: TOKEN, userinfo: USERINFO } });
    savePkceSession({ verifier: 'v1', state: 's1', redirectUri: 'https://app.example.com/oauth/callback', clientId: 'app-1' });

    const result = await client.handleOAuthCallback('https://app.example.com/oauth/callback?code=c1&state=s1');
    expect(result.user.id).toBe('u1');
    expect(http.getRequests().map((r) => r.url)).toEqual([TOKEN, USERINFO]);
  });

  it('fetchUserInfo requests custom userinfo endpoint', async () => {
    const { http, tokenManager, client } = setup({
      'GET https://custom.example/userinfo': { sub: 'u1', email: 'a@b.c' },
    }, { endpoints: { userinfo: 'https://custom.example/userinfo' } });
    tokenManager.setTokens(createToken(), 'rt', 900);
    const info = await client.fetchUserInfo();
    expect(info?.email).toBe('a@b.c');
    expect(http.getLastRequest()!.url).toBe('https://custom.example/userinfo');
  });

  it('refreshSsoToken requests custom refresh endpoint', async () => {
    const REFRESH = 'https://custom.example/refresh';
    const { http, tokenManager, client } = setup({
      [`POST ${REFRESH}`]: { access_token: createToken(), refresh_token: 'rt-2', expires_in: 900 },
    }, { endpoints: { refresh: REFRESH } });
    tokenManager.setTokens(createToken(), 'rt-1', 900);
    tokenManager.setAuthMode('sso', 'app-1');
    await client.refreshToken();
    expect(http.getLastRequest()!.url).toBe(REFRESH);
  });

  it('requestDeviceCode + device token polling use custom endpoints', async () => {
    const DEVICE = 'https://custom.example/device';
    const TOKEN = 'https://custom.example/token';
    const USERINFO = 'https://custom.example/userinfo';
    const { http, client } = setup({
      [`POST ${DEVICE}`]: { device_code: 'dc', user_code: 'UC', verification_uri: 'https://auth.example.com/device', expires_in: 60, interval: 1 },
      [`POST ${TOKEN}`]: { access_token: createToken(900), refresh_token: 'rt', expires_in: 900 },
      [`GET ${USERINFO}`]: { sub: 'u1' },
    }, { endpoints: { device: DEVICE, token: TOKEN, userinfo: USERINFO } });

    const info = await client.requestDeviceCode();
    expect(info.userCode).toBe('UC');
    expect(http.getLastRequest()!.url).toBe(DEVICE);

    const result = await client.loginWithDeviceCode();
    expect(result.accessToken).toBeTruthy();
    expect(http.getRequests().some((r) => r.url === TOKEN)).toBe(true);
  });

  it('revokeTokens requests custom revoke endpoint', async () => {
    const REVOKE = 'https://custom.example/revoke';
    const { http, tokenManager, client } = setup({
      [`POST ${REVOKE}`]: { data: {} },
    }, { endpoints: { revoke: REVOKE } });
    tokenManager.setTokens(createToken(), 'rt', 900);
    await client.revokeTokens({ tokens: 'access' });
    expect(http.getLastRequest()!.url).toBe(REVOKE);
  });

  it('logout (sso) redirects to custom endSession endpoint', async () => {
    const { win } = stubBrowserWindow();
    const { client, tokenManager } = setup({}, { endpoints: { endSession: 'https://custom.example/logout' } });
    tokenManager.setTokens(createToken(), 'rt', 900);
    tokenManager.setIdToken(createToken(900));
    tokenManager.setAuthMode('sso', 'app-1');
    await client.logout();
    expect(win.location.href.startsWith('https://custom.example/logout')).toBe(true);
  });

  it('loginWithClientCredentials requests custom token endpoint', async () => {
    const TOKEN = 'https://custom.example/token';
    const { http, client } = setup({
      [`POST ${TOKEN}`]: { access_token: 'cc-at', refresh_token: '', expires_in: 3600 },
    }, { endpoints: { token: TOKEN } });
    await client.loginWithClientCredentials({ clientId: 'c', clientSecret: 's' });
    expect(http.getLastRequest()!.url).toBe(TOKEN);
  });

  it('uses discovery-provided endpoints when no explicit override', async () => {
    const discovery = {
      getAuthorizationEndpoint: () => 'https://auth.discovery.example/authorize',
      getTokenEndpoint: () => 'https://discovery.example/token',
      getUserInfoEndpoint: () => 'https://discovery.example/userinfo',
      getRefreshEndpoint: () => 'https://discovery.example/refresh',
      getDeviceAuthorizationEndpoint: () => 'https://discovery.example/device',
      getRevocationEndpoint: () => 'https://discovery.example/revoke',
      getEndSessionEndpoint: () => 'https://discovery.example/logout',
    } as unknown as Discovery;
    const { win } = stubBrowserWindow();
    const { client } = setup({}, { discovery });
    await client.loginWithOAuth({});
    expect(win.location.href.startsWith('https://auth.discovery.example/authorize')).toBe(true);
  });
});

describe('AuthClient auth-config resolution chain (AC2.6)', () => {
  afterEach(() => vi.unstubAllGlobals());

  function setup(responses: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    const http = createMockHttp(responses);
    const storage = new MockStorage();
    const tokenManager = new TokenManager(storage);
    const client = new AuthClient({ tokenManager, http, baseUrl: BASE_URL, ...extra });
    return { http, client };
  }

  it('resolves explicit argument tenantId first (over config tenantId)', async () => {
    const { http, client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/arg-t`]: plainAuthConfig(),
    }, { tenantId: 'cfg-t' });
    const cfg = await client.fetchAuthConfig('arg-t');
    expect(cfg.tenantId).toBe('t1');
    expect(http.getLastRequest()!.url).toBe(`${BASE_URL}/identity/api/v1/public/auth-config/arg-t`);
  });

  it('resolves config tenantId', async () => {
    const { http, client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/cfg-t`]: plainAuthConfig(),
    }, { tenantId: 'cfg-t' });
    await client.fetchAuthConfig();
    expect(http.getLastRequest()!.url).toBe(`${BASE_URL}/identity/api/v1/public/auth-config/cfg-t`);
  });

  it('resolves tenantSlug via by-slug', async () => {
    const { http, client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/by-slug/acme`]: plainAuthConfig(),
    }, { tenantSlug: 'acme' });
    await client.fetchAuthConfig();
    expect(http.getLastRequest()!.url).toBe(`${BASE_URL}/identity/api/v1/public/auth-config/by-slug/acme`);
  });

  it('resolves tenantDomain via by-domain', async () => {
    const { http, client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/by-domain/acme.example`]: plainAuthConfig(),
    }, { tenantDomain: 'ACME.example' });
    await client.fetchAuthConfig();
    expect(http.getLastRequest()!.url).toBe(`${BASE_URL}/identity/api/v1/public/auth-config/by-domain/acme.example`);
  });

  it('falls back to browser hostname via by-domain', async () => {
    stubBrowserWindow('https://tenant.example.com', 'tenant.example.com');
    const { http, client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/by-domain/tenant.example.com`]: plainAuthConfig(),
    });
    await client.fetchAuthConfig();
    expect(http.getLastRequest()!.url).toBe(`${BASE_URL}/identity/api/v1/public/auth-config/by-domain/tenant.example.com`);
  });

  it('throws AutionalConfigError when no tenant context (never requests /default)', async () => {
    const { http, client } = setup({});
    await expect(client.fetchAuthConfig()).rejects.toBeInstanceOf(AutionalConfigError);
    expect(http.getRequests()).toHaveLength(0);
    expect(http.getRequests().some((r) => r.url.includes('auth-config/default'))).toBe(false);
  });

  it('legacy switch default false: never requests /auth-config/default', async () => {
    const { http, client } = setup({}, { allowLegacyAuthConfigDefault: false });
    await expect(client.fetchAuthConfig()).rejects.toBeInstanceOf(AutionalConfigError);
    expect(http.getRequests()).toHaveLength(0);
    expect(http.getRequests().some((r) => r.url.includes('/auth-config/default'))).toBe(false);
  });

  it('legacy switch true with no explicit tenant context requests /auth-config/default', async () => {
    const { http, client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/default`]: plainAuthConfig({ tenant_id: 'legacy' }),
    }, { allowLegacyAuthConfigDefault: true });
    const cfg = await client.fetchAuthConfig();
    expect(cfg.tenantId).toBe('legacy');
    expect(http.getRequests().map((r) => r.url)).toEqual([
      `${BASE_URL}/identity/api/v1/public/auth-config/default`,
    ]);
  });

  it('legacy switch true: explicit tenantId argument still wins (no /default)', async () => {
    const { http, client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/arg-t`]: plainAuthConfig(),
    }, { allowLegacyAuthConfigDefault: true });
    await client.fetchAuthConfig('arg-t');
    expect(http.getRequests().map((r) => r.url)).toEqual([
      `${BASE_URL}/identity/api/v1/public/auth-config/arg-t`,
    ]);
  });

  it('legacy switch true: explicit config tenantId / tenantSlug / tenantDomain still win (no /default)', async () => {
    const tenantIdCase = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/cfg-t`]: plainAuthConfig(),
    }, { allowLegacyAuthConfigDefault: true, tenantId: 'cfg-t' });
    await tenantIdCase.client.fetchAuthConfig();
    expect(tenantIdCase.http.getLastRequest()!.url).toBe(`${BASE_URL}/identity/api/v1/public/auth-config/cfg-t`);

    const slugCase = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/by-slug/acme`]: plainAuthConfig(),
    }, { allowLegacyAuthConfigDefault: true, tenantSlug: 'acme' });
    await slugCase.client.fetchAuthConfig();
    expect(slugCase.http.getLastRequest()!.url).toBe(`${BASE_URL}/identity/api/v1/public/auth-config/by-slug/acme`);

    const domainCase = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/by-domain/acme.example`]: plainAuthConfig(),
    }, { allowLegacyAuthConfigDefault: true, tenantDomain: 'acme.example' });
    await domainCase.client.fetchAuthConfig();
    expect(domainCase.http.getLastRequest()!.url).toBe(`${BASE_URL}/identity/api/v1/public/auth-config/by-domain/acme.example`);

    for (const c of [tenantIdCase, slugCase, domainCase]) {
      expect(c.http.getRequests().some((r) => r.url.includes('/auth-config/default'))).toBe(false);
    }
  });

  it('legacy switch true: cache is isolated per resolved path', async () => {
    const { http, client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/default`]: plainAuthConfig({ tenant_id: 'legacy' }),
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/t1`]: plainAuthConfig({ tenant_id: 't1' }),
    }, { allowLegacyAuthConfigDefault: true });
    const legacyCfg = await client.fetchAuthConfig();
    const t1Cfg = await client.fetchAuthConfig('t1');
    expect(legacyCfg.tenantId).toBe('legacy');
    expect(t1Cfg.tenantId).toBe('t1');
    // 重复调用命中各自缓存，不再发 HTTP
    expect((await client.fetchAuthConfig()).tenantId).toBe('legacy');
    expect((await client.fetchAuthConfig('t1')).tenantId).toBe('t1');
    expect(http.getRequests().map((r) => r.url)).toEqual([
      `${BASE_URL}/identity/api/v1/public/auth-config/default`,
      `${BASE_URL}/identity/api/v1/public/auth-config/t1`,
    ]);
  });

  it('throws ISSUER_MISMATCH and does not cache when response issuer differs', async () => {
    const { http, client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/t1`]: plainAuthConfig({ issuer: 'https://api.autional.com' }),
    }, { tenantId: 't1', issuer: 'https://api.autional.cn' });
    await expect(client.fetchAuthConfig()).rejects.toMatchObject({
      name: 'AutionalAuthError',
      code: 'ISSUER_MISMATCH',
      status: 400,
    });
    expect(http.getRequests()).toHaveLength(1);
    // 未写缓存 → 再次请求仍会发 HTTP
    await expect(client.fetchAuthConfig()).rejects.toBeInstanceOf(AutionalAuthError);
    expect(http.getRequests()).toHaveLength(2);
  });

  it('throws ISSUER_MISMATCH and does not cache when response issuer is missing but issuer is configured', async () => {
    const { http, client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/t1`]: plainAuthConfig(),
    }, { tenantId: 't1', issuer: 'https://api.example.com' });
    await expect(client.fetchAuthConfig()).rejects.toMatchObject({
      name: 'AutionalAuthError',
      code: 'ISSUER_MISMATCH',
      status: 400,
    });
    expect(http.getRequests()).toHaveLength(1);
    // 未写缓存 → 再次请求仍会发 HTTP
    await expect(client.fetchAuthConfig()).rejects.toMatchObject({ code: 'ISSUER_MISMATCH' });
    expect(http.getRequests()).toHaveLength(2);
  });

  it('keeps legacy lax behavior for missing response issuer when issuer is not configured', async () => {
    const { client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/t1`]: plainAuthConfig(),
    }, { tenantId: 't1' });
    const cfg = await client.fetchAuthConfig();
    expect(cfg.tenantId).toBe('t1');
    expect(cfg.issuer).toBeUndefined();
  });

  it('accepts matching issuer (normalized)', async () => {
    const { client } = setup({
      [`GET ${BASE_URL}/identity/api/v1/public/auth-config/t1`]: plainAuthConfig({ issuer: 'HTTPS://API.EXAMPLE.COM/' }),
    }, { tenantId: 't1', issuer: 'https://api.example.com' });
    const cfg = await client.fetchAuthConfig();
    expect(cfg.issuer).toBe('HTTPS://API.EXAMPLE.COM/');
  });
});

describe('AuthClient trial tenant domain restriction (AC2.7)', () => {
  afterEach(() => vi.unstubAllGlobals());

  function setup(issuer: string | undefined, responses: Record<string, unknown> = {}) {
    const http = createMockHttp(responses);
    const storage = new MockStorage();
    const tokenManager = new TokenManager(storage);
    const client = new AuthClient({ tokenManager, http, baseUrl: BASE_URL, tenantId: 't1', issuer });
    return { http, client };
  }

  const INPUT = { name: 'acme', adminEmail: 'a@b.c', adminPassword: 'S3cure-pass' };

  it.each([
    'https://api.autional.com',
    'https://api.kuaidenglu.com',
    'http://api.autional.cn',
    undefined,
  ])('rejects issuer %s with AutionalConfigError and zero HTTP requests', async (issuer) => {
    const { http, client } = setup(issuer as string | undefined);
    await expect(client.createTrialTenant(INPUT)).rejects.toBeInstanceOf(AutionalConfigError);
    expect(http.getRequests()).toHaveLength(0);
  });

  it('allows platform root https://api.autional.cn and sends request', async () => {
    const { http, client } = setup('https://api.autional.cn', {
      [`POST ${BASE_URL}/tenant/api/v1/tenant/public/tenants`]: { data: { id: 't-1', name: 'acme', status: 'active' } },
    });
    const res = await client.createTrialTenant(INPUT);
    expect(res.tenantId).toBe('t-1');
    expect(http.getRequests()).toHaveLength(1);
  });
});

describe('AuthClient logout cleanup (AC3)', () => {
  it('clears only current issuer scoped key and leaves other issuer keys intact', async () => {
    const ISSUER_A = 'https://api.autional.cn';
    const ISSUER_B = 'https://api.autional.com';
    const storage = new MockStorage();
    const keyA = `${deriveStoragePrefix(ISSUER_A)}tokens`;
    const keyB = `${deriveStoragePrefix(ISSUER_B)}tokens`;
    storage.setItem(keyB, JSON.stringify({ accessToken: 'other-at', refreshToken: 'other-rt', issuer: ISSUER_B }));

    const http = createMockHttp({});
    const tokenManager = new TokenManager(storage, undefined, undefined, { issuer: ISSUER_A });
    const client = new AuthClient({ tokenManager, http, baseUrl: BASE_URL, issuer: ISSUER_A });
    tokenManager.setTokens(createToken(), 'rt-a', 900);
    await tokenManager.persist();
    expect(storage.getItem(keyA)).not.toBeNull();

    await client.logout();

    expect(tokenManager.getAccessToken()).toBeNull();
    expect(tokenManager.getRefreshToken()).toBeNull();
    // 当前作用域键被清理为空会话；其它 issuer 键保持原样
    const rawA = JSON.parse(storage.getItem(keyA)!);
    expect(rawA.accessToken).toBeNull();
    expect(rawA.refreshToken).toBeNull();
    expect(storage.getItem(keyB)).toBe(JSON.stringify({ accessToken: 'other-at', refreshToken: 'other-rt', issuer: ISSUER_B }));
    // 通过 pkce scope 隔离：作用域名存在
    expect(issuerScope(ISSUER_A)).not.toBe(issuerScope(ISSUER_B));
  });

  it('PKCE session key is scoped when issuer is configured', () => {
    const { sessionStore } = stubBrowserWindow();
    const issuer = 'https://api.autional.cn';
    savePkceSession(
      { verifier: 'v', state: 's', redirectUri: 'https://app.example.com/cb', clientId: 'c' },
      issuerScope(issuer),
    );
    const expectedKey = `autional_pkce_${issuerScope(issuer)}`;
    expect(sessionStore.has(expectedKey)).toBe(true);
    expect(loadPkceSession(issuerScope(issuer))?.state).toBe('s');
    vi.unstubAllGlobals();
  });
});
