import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { deriveStorageKey, TokenManager } from '@autional/core';
import { computeSeedPayload, seedStorage, seedStorageKey, STORAGE_KEY } from '../seed';

const TOKEN = 'header.payload.sig';

const BARE = JSON.stringify({ accessToken: 'old', refreshToken: null, user: null, tenantId: null, expiresAt: null });

function createLocalStorageStub() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
}

describe('computeSeedPayload — 播种降覆写 (C13)', () => {
  it('storage 为空 → 播种裸载荷（cookie 冷启动桥）', () => {
    const payload = computeSeedPayload(null, TOKEN);
    expect(JSON.parse(payload!)).toEqual({
      accessToken: TOKEN, refreshToken: null, user: null, tenantId: null, expiresAt: null,
    });
  });

  it('现存裸形态 → 覆写 accessToken（裸形态重播种零损失）', () => {
    const payload = computeSeedPayload(BARE, TOKEN);
    expect(JSON.parse(payload!).accessToken).toBe(TOKEN);
  });

  it('现存富会话（refreshToken）→ 不播种', () => {
    const rich = JSON.stringify({ accessToken: 'old', refreshToken: 'rt-1', user: null, tenantId: null, expiresAt: null });
    expect(computeSeedPayload(rich, TOKEN)).toBeNull();
  });

  it('现存富会话（user）→ 不播种', () => {
    const rich = JSON.stringify({ accessToken: 'old', refreshToken: null, user: { username: 'bob' }, tenantId: null, expiresAt: null });
    expect(computeSeedPayload(rich, TOKEN)).toBeNull();
  });

  it('现存富会话（tenantId / expiresAt）→ 不播种', () => {
    expect(computeSeedPayload(JSON.stringify({ accessToken: 'old', tenantId: 'tnt-1' }), TOKEN)).toBeNull();
    expect(computeSeedPayload(JSON.stringify({ accessToken: 'old', expiresAt: 1730000000000 }), TOKEN)).toBeNull();
  });

  it('坏 JSON → 按空处理重新播种', () => {
    expect(JSON.parse(computeSeedPayload('{not-json', TOKEN)!).accessToken).toBe(TOKEN);
  });

  it('非对象 JSON → 重新播种', () => {
    expect(JSON.parse(computeSeedPayload('"str"', TOKEN)!).accessToken).toBe(TOKEN);
    expect(JSON.parse(computeSeedPayload('42', TOKEN)!).accessToken).toBe(TOKEN);
  });

  it('无 issuer → 载荷不含 issuer 字段（旧行为不变）', () => {
    const parsed = JSON.parse(computeSeedPayload(null, TOKEN)!);
    expect('issuer' in parsed).toBe(false);
  });

  it('带 issuer → 载荷写入 issuer 字段', () => {
    const issuer = 'https://api.autional.cn';
    const parsed = JSON.parse(computeSeedPayload(null, TOKEN, issuer)!);
    expect(parsed.issuer).toBe(issuer);
    expect(parsed.accessToken).toBe(TOKEN);
  });

  it('带 issuer 播种载荷可被 TokenManager.load() 接受（非 JWT token 不被 fail-closed 清除）', async () => {
    const issuer = 'https://api.autional.cn';
    const key = deriveStorageKey(issuer, 'tokens');
    const payload = computeSeedPayload(null, 'opaque-non-jwt-token', issuer)!;
    const store = new Map<string, string>([[key, payload]]);
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    };
    const manager = new TokenManager(storage, undefined, undefined, { issuer });
    await manager.load();
    // load() 接受 payload：不按 fail-closed 删除 scoped 键，载荷保持原样。
    expect(store.has(key)).toBe(true);
    expect(JSON.parse(store.get(key)!).issuer).toBe(issuer);
  });
});

describe('seedStorage — 接线（localStorage 桩）', () => {
  let stub: ReturnType<typeof createLocalStorageStub>;

  beforeEach(() => {
    stub = createLocalStorageStub();
    (globalThis as any).localStorage = stub;
  });

  afterEach(() => {
    delete (globalThis as any).localStorage;
  });

  it('空存储 → 写入裸载荷', () => {
    seedStorage(TOKEN);
    expect(JSON.parse(stub.getItem(STORAGE_KEY)!).accessToken).toBe(TOKEN);
  });

  it('富会话在存 → 不写（refreshToken/user 保留原样）', () => {
    const rich = JSON.stringify({ accessToken: 'old', refreshToken: 'rt-1', user: { username: 'bob' }, tenantId: 't1', expiresAt: 1 });
    stub.setItem(STORAGE_KEY, rich);
    seedStorage(TOKEN);
    expect(stub.getItem(STORAGE_KEY)).toBe(rich);
  });

  it('localStorage 不可用（getItem 抛）→ 静默不崩溃', () => {
    (globalThis as any).localStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => {} };
    expect(() => seedStorage(TOKEN)).not.toThrow();
  });

  it('无 issuer 兼容：仍写旧默认键 STORAGE_KEY', () => {
    seedStorage(TOKEN, {});
    expect(JSON.parse(stub.getItem(STORAGE_KEY)!).accessToken).toBe(TOKEN);
  });

  it('有 issuer → 写与 core 一致的 scoped 键（含 issuer 隔离标识）', () => {
    const issuer = 'https://api.autional.cn';
    const expectedKey = deriveStorageKey(issuer, 'tokens');
    expect(seedStorageKey(issuer)).toBe(expectedKey);
    expect(expectedKey).not.toBe(STORAGE_KEY);
    seedStorage(TOKEN, { issuer });
    expect(stub.getItem(STORAGE_KEY)).toBeNull();
    expect(JSON.parse(stub.getItem(expectedKey)!).accessToken).toBe(TOKEN);
  });

  it('不同 issuer 写入不同 scoped 键，互不覆盖', () => {
    const a = 'https://api.autional.cn';
    const b = 'https://api.autional.com';
    seedStorage('token-a', { issuer: a });
    seedStorage('token-b', { issuer: b });
    expect(JSON.parse(stub.getItem(deriveStorageKey(a, 'tokens'))!).accessToken).toBe('token-a');
    expect(JSON.parse(stub.getItem(deriveStorageKey(b, 'tokens'))!).accessToken).toBe('token-b');
  });

  it('有 issuer → 播种载荷携带 issuer，可被 TokenManager.load() 接受', async () => {
    const issuer = 'https://api.autional.cn';
    seedStorage('opaque-token', { issuer });
    const key = deriveStorageKey(issuer, 'tokens');
    expect(JSON.parse(stub.getItem(key)!).issuer).toBe(issuer);

    const storage = {
      getItem: (k: string) => stub.getItem(k),
      setItem: (k: string, v: string) => stub.setItem(k, v),
      removeItem: (k: string) => stub.removeItem(k),
    };
    const manager = new TokenManager(storage, undefined, undefined, { issuer });
    await manager.load();
    // load() 接受 payload：不按 fail-closed 删除 scoped 键，载荷保持原样。
    expect(stub.getItem(key)).not.toBeNull();
    expect(JSON.parse(stub.getItem(key)!).issuer).toBe(issuer);
  });
});
