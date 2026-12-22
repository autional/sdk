import { describe, it, expect, beforeEach } from 'vitest';
import { TokenManager } from '../token-manager';
import { deriveStorageKey, normalizeIssuer } from '../issuer-scope';
import type { StorageAdapter } from '../platform/types';

class MemoryStorage implements StorageAdapter {
  private store = new Map<string, string>();
  getItem(key: string) { return this.store.get(key) ?? null; }
  setItem(key: string, value: string) { this.store.set(key, value); }
  removeItem(key: string) { this.store.delete(key); }
  keys() { return Array.from(this.store.keys()); }
}

function createToken(overrides: Record<string, unknown> = {}): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({
    sub: 'user-1',
    user_id: 'user-1',
    tenant_id: 'tenant-1',
    exp: Math.floor(Date.now() / 1000) + 900,
    iat: Math.floor(Date.now() / 1000),
    ...overrides,
  }));
  return `${header}.${payload}.signature`;
}

describe('TokenManager', () => {
  let storage: MemoryStorage;
  let tm: TokenManager;

  beforeEach(() => {
    storage = new MemoryStorage();
    tm = new TokenManager(storage);
  });

  it('should start with no tokens', () => {
    expect(tm.getAccessToken()).toBeNull();
    expect(tm.getRefreshToken()).toBeNull();
    expect(tm.isAuthenticated()).toBe(false);
  });

  it('should store and retrieve tokens', async () => {
    const accessToken = createToken();
    tm.setTokens(accessToken, 'refresh-1', 900);
    await tm.persist();

    expect(tm.getAccessToken()).toBe(accessToken);
    expect(tm.getRefreshToken()).toBe('refresh-1');
    expect(tm.isAuthenticated()).toBe(true);
  });

  it('should detect expired tokens', () => {
    const expiredToken = createToken({ exp: Math.floor(Date.now() / 1000) - 60 });
    tm.setTokens(expiredToken, 'refresh-1', 900);
    expect(tm.getAccessToken()).toBeNull();
    expect(tm.isAuthenticated()).toBe(false);
  });

  it('should clear all tokens', () => {
    tm.setTokens(createToken(), 'refresh-1', 900);
    tm.clear();
    expect(tm.getAccessToken()).toBeNull();
    expect(tm.getRefreshToken()).toBeNull();
    expect(tm.isAuthenticated()).toBe(false);
  });

  it('should persist and load tokens', async () => {
    const accessToken = createToken();
    tm.setTokens(accessToken, 'refresh-1', 900);
    tm.setUser({ id: 'user-1', name: 'Test' });
    await tm.persist();

    const tm2 = new TokenManager(storage);
    await tm2.load();
    expect(tm2.getAccessToken()).toBe(accessToken);
    expect(tm2.getRefreshToken()).toBe('refresh-1');
    expect(tm2.getUser()).toEqual({ id: 'user-1', name: 'Test' });
  });

  // ── id_token（TASK-LS-07 / AC-LS-021）─────────────────────────
  it('should store, retrieve and clear id_token', () => {
    expect(tm.getIdToken()).toBeNull();
    tm.setIdToken('idt-1');
    expect(tm.getIdToken()).toBe('idt-1');
    tm.setIdToken(null);
    expect(tm.getIdToken()).toBeNull();
    tm.setIdToken('idt-2');
    tm.clear();
    expect(tm.getIdToken()).toBeNull();
  });

  it('should persist and reload id_token with tokens', async () => {
    const accessToken = createToken();
    tm.setTokens(accessToken, 'refresh-1', 900);
    tm.setIdToken('idt-1');
    await tm.persist();

    const tm2 = new TokenManager(storage);
    await tm2.load();
    expect(tm2.getIdToken()).toBe('idt-1');
    expect(tm2.getAccessToken()).toBe(accessToken);
  });

  it('should tolerate legacy stored payload without id_token (missing key → null)', async () => {
    // 旧版 SDK 持久化的 store 无 idToken 字段 — 加载不得报错，读取得 null
    storage.setItem('autional_tokens', JSON.stringify({ accessToken: createToken(), refreshToken: 'legacy-rt' }));
    const tm2 = new TokenManager(storage);
    await tm2.load();
    expect(tm2.getIdToken()).toBeNull();
    expect(tm2.getRefreshToken()).toBe('legacy-rt');
  });

  it('should notify listeners on token change', () => {
    const calls: (string | null)[] = [];
    const unsub = tm.onTokenChange((t) => calls.push(t));
    tm.setTokens(createToken(), 'r1', 900);
    tm.clear();
    unsub();
    tm.setTokens(createToken(), 'r2', 900);
    expect(calls.length).toBe(2);
    expect(calls[0]).toBeTruthy();
    expect(calls[1]).toBeNull();
  });

  it('should decode JWT claims', () => {
    const token = createToken({ sub: 'user-1', tenant_id: 'tenant-1' });
    const claims = tm.decodeToken(token);
    expect(claims?.sub).toBe('user-1');
    expect(claims?.tenant_id).toBe('tenant-1');
  });

  it('should manage tenant id', () => {
    tm.setTenantId('tenant-1');
    expect(tm.getTenantId()).toBe('tenant-1');
    tm.setTenantId(null);
    expect(tm.getTenantId()).toBeNull();
  });

  // ── needsRefresh（预刷新判定，波 3）────────────────────────────
  describe('needsRefresh', () => {
    it('returns true when remaining lifetime is within skew', () => {
      tm.setTokens(createToken({ exp: Math.floor(Date.now() / 1000) + 10 }), 'r1', 900);
      expect(tm.needsRefresh(30_000)).toBe(true);
    });

    it('returns true for an already-expired token', () => {
      tm.setTokens(createToken({ exp: Math.floor(Date.now() / 1000) - 5 }), 'r1', 900);
      expect(tm.needsRefresh(30_000)).toBe(true);
    });

    it('returns false when remaining lifetime exceeds skew', () => {
      tm.setTokens(createToken({ exp: Math.floor(Date.now() / 1000) + 900 }), 'r1', 900);
      expect(tm.needsRefresh(30_000)).toBe(false);
    });

    it('returns false without a token (未登录由 401 路径处理)', () => {
      expect(tm.needsRefresh(30_000)).toBe(false);
    });

    it('returns false for an undecodable token (无 exp 声明)', () => {
      tm.setTokens('not-a-jwt', 'r1', 900);
      expect(tm.needsRefresh(30_000)).toBe(false);
    });
  });

  // ── issuer 作用域 / 迁移 / 校验（AC2.1–AC2.3）──────────────────
  describe('issuer scope, legacy migration and validation', () => {
    const ISSUER = 'https://api.autional.cn';
    const OTHER_ISSUER = 'https://api.autional.com';
    const SCOPED_KEY = deriveStorageKey(ISSUER, 'tokens');

    function scopedManager(issuer = ISSUER) {
      return new TokenManager(storage, undefined, undefined, { issuer });
    }

    it('persist 写入 issuer 字段并落 scoped key（键名含 issuer scope）', async () => {
      const m = scopedManager();
      m.setTokens(createToken({ iss: ISSUER }), 'rt-1', 900);
      await m.persist();

      expect(storage.keys()).toContain(SCOPED_KEY);
      const raw = JSON.parse(storage.getItem(SCOPED_KEY)!);
      expect(raw.issuer).toBe(ISSUER);
      expect(raw.refreshToken).toBe('rt-1');
      // 旧键不再被写入
      expect(storage.getItem('autional_tokens')).toBeNull();
    });

    it('不同 issuer 的 scoped key 互不相同', () => {
      expect(deriveStorageKey(ISSUER, 'tokens')).not.toBe(deriveStorageKey(OTHER_ISSUER, 'tokens'));
    });

    it('scoped key 记录缺失 issuer 但 accessToken iss 匹配 → 正常加载', async () => {
      storage.setItem(SCOPED_KEY, JSON.stringify({
        accessToken: createToken({ iss: ISSUER }),
        refreshToken: 'rt-scoped',
      }));
      const m = scopedManager();
      await m.load();
      expect(m.getRefreshToken()).toBe('rt-scoped');
    });

    it('scoped key 记录的 issuer 与配置不一致 → 清理内存与存储', async () => {
      storage.setItem(SCOPED_KEY, JSON.stringify({
        accessToken: createToken({ iss: ISSUER }),
        refreshToken: 'rt-1',
        issuer: OTHER_ISSUER,
      }));
      const m = scopedManager();
      await m.load();
      expect(m.getRefreshToken()).toBeNull();
      expect(m.getAccessToken()).toBeNull();
      expect(storage.getItem(SCOPED_KEY)).toBeNull();
    });

    it('scoped key 无 issuer 字段且 token iss 不一致 → 清理（fail-closed）', async () => {
      storage.setItem(SCOPED_KEY, JSON.stringify({
        accessToken: createToken({ iss: OTHER_ISSUER }),
        refreshToken: 'rt-1',
      }));
      const m = scopedManager();
      await m.load();
      expect(m.getRefreshToken()).toBeNull();
      expect(storage.getItem(SCOPED_KEY)).toBeNull();
    });

    it('scoped key 无法证明 issuer（既无 issuer 字段也无 iss 声明）→ 清理（fail-closed）', async () => {
      storage.setItem(SCOPED_KEY, JSON.stringify({
        accessToken: createToken(),
        refreshToken: 'rt-1',
      }));
      const m = scopedManager();
      await m.load();
      expect(m.getRefreshToken()).toBeNull();
      expect(storage.getItem(SCOPED_KEY)).toBeNull();
    });

    it('旧 autional_tokens 迁移：iss 匹配（规范化相等）→ 写入 scoped key 并删除旧 key', async () => {
      storage.setItem('autional_tokens', JSON.stringify({
        accessToken: createToken({ iss: 'HTTPS://API.AUTIONAL.CN/' }),
        refreshToken: 'legacy-rt',
      }));
      const m = scopedManager();
      await m.load();

      expect(m.getRefreshToken()).toBe('legacy-rt');
      expect(storage.getItem('autional_tokens')).toBeNull();
      const migrated = JSON.parse(storage.getItem(SCOPED_KEY)!);
      expect(migrated.refreshToken).toBe('legacy-rt');
      expect(migrated.issuer).toBe(ISSUER);
    });

    it('旧 autional_tokens 迁移：顶层 iss 字段匹配也迁移', async () => {
      storage.setItem('autional_tokens', JSON.stringify({
        accessToken: 'not-a-jwt',
        refreshToken: 'legacy-rt',
        iss: ISSUER,
      }));
      const m = scopedManager();
      await m.load();
      expect(m.getRefreshToken()).toBe('legacy-rt');
      expect(storage.getItem(SCOPED_KEY)).not.toBeNull();
    });

    it('旧 autional_tokens 迁移：iss 不一致 → 删除旧 key 且不迁移、不建会话', async () => {
      storage.setItem('autional_tokens', JSON.stringify({
        accessToken: createToken({ iss: OTHER_ISSUER }),
        refreshToken: 'legacy-rt',
      }));
      const m = scopedManager();
      await m.load();

      expect(m.getRefreshToken()).toBeNull();
      expect(storage.getItem('autional_tokens')).toBeNull();
      expect(storage.getItem(SCOPED_KEY)).toBeNull();
    });

    it('旧 autional_tokens 迁移：iss 缺失 → 删除旧 key 且不建会话', async () => {
      storage.setItem('autional_tokens', JSON.stringify({
        accessToken: createToken(),
        refreshToken: 'legacy-rt',
      }));
      const m = scopedManager();
      await m.load();

      expect(m.getRefreshToken()).toBeNull();
      expect(storage.getItem('autional_tokens')).toBeNull();
      expect(storage.getItem(SCOPED_KEY)).toBeNull();
    });

    it('旧 autional_tokens 迁移只发生一次（后续 load 不重复迁移）', async () => {
      storage.setItem('autional_tokens', JSON.stringify({
        accessToken: createToken({ iss: ISSUER }),
        refreshToken: 'legacy-rt',
      }));
      const m1 = scopedManager();
      await m1.load();
      expect(storage.getItem('autional_tokens')).toBeNull();

      // 新实例从 scoped key 加载
      const m2 = scopedManager();
      await m2.load();
      expect(m2.getRefreshToken()).toBe('legacy-rt');
      expect(normalizeIssuer(JSON.parse(storage.getItem(SCOPED_KEY)!).issuer)).toBe(normalizeIssuer(ISSUER));
    });

    it('无 issuer 的低层构造保持旧行为（不迁移、不校验 iss）', async () => {
      storage.setItem('autional_tokens', JSON.stringify({
        accessToken: createToken(),
        refreshToken: 'old-rt',
      }));
      const legacy = new TokenManager(storage);
      await legacy.load();
      expect(legacy.getRefreshToken()).toBe('old-rt');
      expect(storage.getItem('autional_tokens')).not.toBeNull();
    });
  });
});
