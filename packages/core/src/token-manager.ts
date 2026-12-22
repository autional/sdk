import type { StorageAdapter } from './platform/types';
import type { AuthMode, TokenClaims } from './types';
import { normalizeIssuer, deriveStoragePrefix } from './issuer-scope';

interface TokenStore {
  accessToken: string | null;
  refreshToken: string | null;
  /** OIDC id_token —— RP-Initiated Logout 的 id_token_hint 来源（与 AT/RT 同级持久化） */
  idToken: string | null;
  user: Record<string, unknown> | null;
  tenantId: string | null;
  expiresAt: number | null;
  authMode: AuthMode | null;
  oauthClientId: string | null;
  /** 写入该记录时的 issuer（用于加载时校验；旧载荷无此字段） */
  issuer?: string | null;
}

const STORAGE_PREFIX = 'autional_';
const LEGACY_STORAGE_KEY = 'autional_tokens';

export class TokenManager {
  private storage: StorageAdapter;
  private prefix: string;
  private store: TokenStore;
  private changeListeners: Set<(token: string | null) => void> = new Set();
  private issuer?: string;

  /** 是否 httpOnly cookie 模式（不持久化 token） */
  private cookieMode: boolean;

  /**
   * std: STD-069 | WHATWG HTML Living Standard — BroadcastChannel / Web Storage (Living Standard) | 键名按 issuer 作用域隔离
   * std: STD-073 | GDPR / 中华人民共和国个人信息保护法（PIPL） (GDPR (EU) 2016/679; PIPL 2021) | issuer 不匹配 / 失效会话时清理本地认证状态
   * @param options 可选第 4 参：`{ issuer?: string }`；提供 issuer 时启用 scoped 校验与旧键迁移
   */
  constructor(storage: StorageAdapter, prefix?: string, cookieMode?: boolean, options?: { issuer?: string }) {
    this.storage = storage;
    this.cookieMode = cookieMode ?? false;
    this.issuer = options?.issuer;
    // 提供 issuer 且未显式给前缀时，自动派生 issuer 作用域前缀；无 issuer 保持旧默认键
    this.prefix = prefix ?? (this.issuer ? deriveStoragePrefix(this.issuer) : STORAGE_PREFIX);
    this.store = this.initialStore();
  }

  private initialStore(): TokenStore {
    return {
      accessToken: null,
      refreshToken: null,
      idToken: null,
      user: null,
      tenantId: null,
      expiresAt: null,
      authMode: null,
      oauthClientId: null,
    };
  }

  private storageKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  /** 从 JWT 载荷取 iss（accessToken 优先，其次 idToken）。 */
  private extractIssuerFromTokens(payload: Record<string, unknown>): string | null {
    for (const field of ['accessToken', 'idToken']) {
      const token = payload[field];
      if (typeof token !== 'string' || !token) continue;
      const claims = this.decodeToken(token) as (TokenClaims & { iss?: unknown }) | null;
      if (claims && typeof claims.iss === 'string' && claims.iss.trim()) return claims.iss;
    }
    return null;
  }

  private async removeStorageKey(key: string): Promise<void> {
    try { await this.storage.removeItem(key); } catch { /* ignore */ }
  }

  /**
   * std: STD-069 | WHATWG HTML Living Standard — BroadcastChannel / Web Storage (Living Standard) | 旧键仅 iss 匹配时迁移一次
   * std: STD-002 | OWASP ASVS 4.0.3 | 不可信本地存储数据 fail-closed
   */
  async load(): Promise<void> {
    if (this.cookieMode) return;
    if (!this.issuer) {
      // 无 issuer 的低层直接调用：保持旧行为（无迁移、无 issuer 校验）
      try {
        const raw = await this.storage.getItem(this.storageKey('tokens'));
        if (raw) {
          const parsed = JSON.parse(raw) as TokenStore;
          this.store = { ...this.initialStore(), ...parsed };
        }
      } catch {
        this.store = this.initialStore();
      }
      return;
    }

    const configIssuer = this.issuer;
    const normConfig = normalizeIssuer(configIssuer);
    const scopedKey = this.storageKey('tokens');

    let raw: string | null = null;
    try {
      raw = await this.storage.getItem(scopedKey);
    } catch {
      raw = null;
    }

    if (raw) {
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
      if (!parsed || typeof parsed !== 'object') {
        this.store = this.initialStore();
        await this.removeStorageKey(scopedKey);
        return;
      }
      const recordIssuer = typeof parsed.issuer === 'string' && parsed.issuer.trim() ? parsed.issuer : null;
      const iss = recordIssuer ?? this.extractIssuerFromTokens(parsed);
      if (!iss || normalizeIssuer(iss) !== normConfig) {
        // fail-closed：issuer 不一致或完全无法证明归属 → 清理当前作用域会话
        this.store = this.initialStore();
        await this.removeStorageKey(scopedKey);
        return;
      }
      this.store = { ...this.initialStore(), ...(parsed as unknown as TokenStore), issuer: configIssuer };
      return;
    }

    // 旧键迁移（固定键 autional_tokens；仅匹配 iss 时迁移一次，否则丢弃）
    let legacyRaw: string | null = null;
    try {
      legacyRaw = await this.storage.getItem(LEGACY_STORAGE_KEY);
    } catch {
      legacyRaw = null;
    }
    if (!legacyRaw) return;

    let legacy: Record<string, unknown> | null = null;
    try {
      const parsed = JSON.parse(legacyRaw) as unknown;
      legacy = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      legacy = null;
    }

    let legacyIssuer: string | null = null;
    if (legacy) {
      if (typeof legacy['issuer'] === 'string' && legacy['issuer'].trim()) legacyIssuer = legacy['issuer'];
      else if (typeof legacy['iss'] === 'string' && legacy['iss'].trim()) legacyIssuer = legacy['iss'];
      else legacyIssuer = this.extractIssuerFromTokens(legacy);
    }

    if (legacy && legacyIssuer && normalizeIssuer(legacyIssuer) === normConfig) {
      this.store = { ...this.initialStore(), ...(legacy as unknown as TokenStore), issuer: configIssuer };
      await this.persist();
      await this.removeStorageKey(LEGACY_STORAGE_KEY);
    } else {
      // 不一致 / 缺失 / 解析失败 → 丢弃并删除旧键，不建会话
      this.store = this.initialStore();
      await this.removeStorageKey(LEGACY_STORAGE_KEY);
    }
  }

  async persist(): Promise<void> {
    if (this.cookieMode) return;
    try {
      if (this.issuer) {
        this.store.issuer = this.issuer;
      }
      await this.storage.setItem(this.storageKey('tokens'), JSON.stringify(this.store));
    } catch { /* quota exceeded, non-critical */ }
  }

  getAccessToken(): string | null {
    if (this.store.accessToken && this.isTokenExpired(this.store.accessToken)) {
      return null;
    }
    return this.store.accessToken;
  }

  /**
   * 是否应在请求前主动刷新：有 token 且剩余寿命 ≤ skewMs（已过期亦为 true）。
   * 无 token（未登录）返回 false —— 由 401 路径处理。
   */
  needsRefresh(skewMs: number): boolean {
    const token = this.store.accessToken;
    if (!token) return false;
    const claims = this.decodeToken(token);
    if (!claims?.exp) return false;
    return claims.exp * 1000 - Date.now() <= skewMs;
  }

  getRefreshToken(): string | null {
    return this.store.refreshToken;
  }

  /**
   * OIDC id_token（RP-Initiated Logout 的 id_token_hint 来源）。
   * 不做过期过滤 —— 由调用方（logout）判断：过期 hint 会被服务端拒绝（400），须省略。
   * 旧版持久化载荷无此字段 → 返回 null。
   */
  getIdToken(): string | null {
    return this.store.idToken ?? null;
  }

  getUser(): Record<string, unknown> | null {
    return this.store.user;
  }

  getTenantId(): string | null {
    return this.store.tenantId;
  }

  getExpiresAt(): number | null {
    return this.store.expiresAt;
  }

  isAuthenticated(): boolean {
    return !!this.store.accessToken && !this.isTokenExpired(this.store.accessToken!);
  }

  setTokens(accessToken: string, refreshToken: string, expiresIn: number): void {
    this.store.accessToken = accessToken;
    this.store.refreshToken = refreshToken;
    this.store.expiresAt = Date.now() + expiresIn * 1000;
    this.notifyListeners(accessToken);
  }

  setIdToken(idToken: string | null): void {
    this.store.idToken = idToken;
  }

  setUser(user: Record<string, unknown>): void {
    this.store.user = user;
  }

  setTenantId(tenantId: string | null): void {
    this.store.tenantId = tenantId;
  }

  setAuthMode(mode: AuthMode, oauthClientId?: string): void {
    this.store.authMode = mode;
    if (oauthClientId !== undefined) {
      this.store.oauthClientId = oauthClientId;
    }
  }

  getAuthMode(): AuthMode | null {
    return this.store.authMode;
  }

  getOAuthClientId(): string | null {
    return this.store.oauthClientId;
  }

  clear(): void {
    this.store = this.initialStore();
    this.notifyListeners(null);
  }

  onTokenChange(listener: (token: string | null) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private notifyListeners(token: string | null): void {
    this.changeListeners.forEach(fn => {
      try { fn(token); } catch { /* listener error shouldn't break others */ }
    });
  }

  decodeToken(token: string): TokenClaims | null {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const json = decodeURIComponent(
        atob(base64).split('').map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')
      );
      return JSON.parse(json) as TokenClaims;
    } catch {
      return null;
    }
  }

  isTokenExpired(token: string): boolean {
    const claims = this.decodeToken(token);
    if (!claims?.exp) return true;
    return Date.now() >= claims.exp * 1000;
  }

  getTokenRemainingTime(token: string): number {
    const claims = this.decodeToken(token);
    if (!claims?.exp) return 0;
    return Math.max(0, claims.exp * 1000 - Date.now());
  }
}
