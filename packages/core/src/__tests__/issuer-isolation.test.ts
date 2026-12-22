import { describe, it, expect, afterEach, vi } from 'vitest';
import { Autional } from '../autional';
import { deriveStoragePrefix, deriveStorageKey, issuerScope } from '../issuer-scope';
import type { StorageAdapter } from '../platform/types';

class MockStorage implements StorageAdapter {
  store = new Map<string, string>();
  getItem(k: string) { return this.store.get(k) ?? null; }
  setItem(k: string, v: string) { this.store.set(k, v); }
  removeItem(k: string) { this.store.delete(k); }
}

class MockBroadcastChannel {
  name: string;
  onmessage: ((event: any) => void) | null = null;
  static channels: Map<string, MockBroadcastChannel> = new Map();
  constructor(name: string) { this.name = name; MockBroadcastChannel.channels.set(name, this); }
  postMessage(_data: any) { /* no-op */ }
  close() { MockBroadcastChannel.channels.delete(this.name); }
}
(globalThis as any).BroadcastChannel = MockBroadcastChannel;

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

function createMockHttp() {
  return {
    request: async () => new Response(JSON.stringify({ data: {} }), { status: 200 }),
  };
}

function createToken(iss?: string): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({
    sub: 'user-1', exp: Math.floor(Date.now() / 1000) + 900, ...(iss ? { iss } : {}),
  }));
  return `${header}.${payload}.sig`;
}

const ISSUER_CN = 'https://api.autional.cn';
const ISSUER_COM = 'https://api.autional.com';

describe('Autional assembly — issuer isolation (AC2.1 / AC2.8)', () => {
  afterEach(() => {
    MockBroadcastChannel.channels.clear();
    vi.unstubAllGlobals();
  });

  function setupAutional(issuer: string, extra: Record<string, unknown> = {}) {
    const storage = new MockStorage();
    const autional = new Autional({
      issuer,
      appId: 'app-1',
      platform: { storage, http: createMockHttp() },
      ...extra,
    });
    return { autional, storage };
  }

  it('token key contains issuer scope and differs across issuers', async () => {
    const cn = setupAutional(ISSUER_CN);
    cn.autional.tokenManager.setTokens(createToken(ISSUER_CN), 'rt', 900);
    await cn.autional.tokenManager.persist();

    const expectedKey = deriveStorageKey(ISSUER_CN, 'tokens');
    expect(cn.storage.store.has(expectedKey)).toBe(true);
    expect(expectedKey).toContain(issuerScope(ISSUER_CN));

    const com = setupAutional(ISSUER_COM);
    com.autional.tokenManager.setTokens(createToken(ISSUER_COM), 'rt', 900);
    await com.autional.tokenManager.persist();
    const comKey = deriveStorageKey(ISSUER_COM, 'tokens');
    expect(comKey).not.toBe(expectedKey);
    cn.autional.dispose();
    com.autional.dispose();
  });

  it('PKCE session key contains issuer scope (loginWithOAuth)', async () => {
    const { win, sessionStore } = stubBrowserWindow();
    const { autional } = setupAutional(ISSUER_CN);
    await autional.loginWithOAuth({});
    expect(win.location.href).toContain('authorize');
    const expectedKey = `autional_pkce_${issuerScope(ISSUER_CN)}`;
    expect(sessionStore.has(expectedKey)).toBe(true);
    autional.dispose();
  });

  it('BroadcastChannel name contains issuer scope', () => {
    const { autional } = setupAutional(ISSUER_CN);
    const expected = `autional:sync:${issuerScope(ISSUER_CN)}`;
    expect(MockBroadcastChannel.channels.has(expected)).toBe(true);
    const other = setupAutional(ISSUER_COM);
    expect(MockBroadcastChannel.channels.has(`autional:sync:${issuerScope(ISSUER_COM)}`)).toBe(true);
    expect(expected).not.toBe(`autional:sync:${issuerScope(ISSUER_COM)}`);
    autional.dispose();
    other.autional.dispose();
  });

  it('DPoP key contains issuer scope when dpop enabled', async () => {
    const { autional, storage } = setupAutional(ISSUER_CN, { dpop: true });
    const dpop = (autional as any).authClient.dpop;
    expect(dpop).toBeDefined();
    await dpop.createProof('POST', `${ISSUER_CN}/oauth/api/v1/oauth/token`);
    const expectedKey = `${deriveStoragePrefix(ISSUER_CN)}dpop_key`;
    expect(storage.store.has(expectedKey)).toBe(true);
    autional.dispose();
  });

  it('custom storagePrefix still gets issuer scope appended', async () => {
    const { autional, storage } = setupAutional(ISSUER_CN, { storagePrefix: 'my_' });
    autional.tokenManager.setTokens(createToken(ISSUER_CN), 'rt', 900);
    await autional.tokenManager.persist();
    const expectedKey = `${deriveStoragePrefix(ISSUER_CN, 'my_')}tokens`;
    expect(storage.store.has(expectedKey)).toBe(true);
    autional.dispose();
  });

  it('AutionalConfig accepts authorizeUrl / tenantDomain / tenantSlug / tenantId', () => {
    const { autional } = setupAutional(ISSUER_CN, {
      tenantId: 't1',
      tenantSlug: 'acme',
      tenantDomain: 'acme.example',
      authorizeUrl: 'https://auth.autional.cn/oauth/api/v1/oauth/authorize',
    });
    expect(autional.tenantId).toBe('t1');
    expect(autional.tenantSlug).toBe('acme');
    expect(autional.getTenantSlug()).toBe('acme');
    autional.dispose();
  });
});
