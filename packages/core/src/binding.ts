/**
 * createPlatformBinding — 共享的 Core 绑定逻辑
 *
 * 用于各框架适配器，消除重复的 Autional 初始化/状态管理/事件订阅代码。
 * 适配器只需将此 binding 包装成框架特定的组件/hook。
 */
import { Autional, type AutionalConfig } from './autional';
import type { AuthResult, LoginRequest, OAuthOptions } from './types';
import type { AutionalPlatform } from './platform/types';
import { browserPlatform } from './platform/browser';

export interface BindingConfig {
  appId: string;
  issuer: string;
  apiUrl?: string;
  platform?: AutionalPlatform;
  storagePrefix?: string;
  syncTabs?: boolean;
  /** 租户 ID（显式配置） */
  tenantId?: string;
  /** 租户 slug */
  tenantSlug?: string;
  /** 租户域名 */
  tenantDomain?: string;
  /** 旧应用兼容开关（默认 false；仅无显式租户上下文时请求 /auth-config/default；下一 major 删除）
   * std: STD-071 | Semantic Versioning 2.0.0 | 只新增可选配置字段 allowLegacyAuthConfigDefault 并透传 core
   */
  allowLegacyAuthConfigDefault?: boolean;
  /** authorize 端点显式覆盖 */
  authorizeUrl?: string;
  /** BFF httpOnly cookie 模式 */
  useCookie?: boolean;
  /** 预刷新提前量（秒） */
  tokenExpirySkew?: number;
  /** 启用 DPoP */
  dpop?: boolean;
}

export interface PlatformBinding {
  autional: Autional;

  /** 获取当前用户（由适配器调用） */
  getUser(): Record<string, unknown> | null;

  /** 获取 auth config（由适配器调用） */
  getAuthConfig(): Record<string, unknown> | null;

  /** 是否已就绪 */
  isReady(): boolean;

  /** 是否已认证 */
  isAuthenticated(): boolean;

  /** 注册状态变更回调，返回取消订阅函数 */
  onChange(handler: () => void): () => void;

  /** 登录 */
  login(credentials: LoginRequest): Promise<AuthResult>;

  /** OAuth 登录 */
  loginWithOAuth(options: OAuthOptions): Promise<void>;

  /** 注册 */
  register(data: LoginRequest): Promise<AuthResult>;

  /** 登出 */
  logout(): Promise<void>;

  /** 获取 access token */
  getAccessToken(): Promise<string | null>;

  /** 切换租户 */
  setTenantId(tenantId: string | null): void;

  /** 获取当前租户 */
  getTenantId(): string | null;

  /** 销毁 */
  dispose(): void;
}

export function createPlatformBinding(config: BindingConfig): PlatformBinding {
  const coreConfig: AutionalConfig = {
    appId: config.appId,
    issuer: config.issuer,
    apiUrl: config.apiUrl,
    platform: config.platform || browserPlatform,
    storagePrefix: config.storagePrefix,
    syncTabs: config.syncTabs,
    tenantId: config.tenantId,
    tenantSlug: config.tenantSlug,
    tenantDomain: config.tenantDomain,
    allowLegacyAuthConfigDefault: config.allowLegacyAuthConfigDefault,
    authorizeUrl: config.authorizeUrl,
    useCookie: config.useCookie,
    tokenExpirySkew: config.tokenExpirySkew,
    dpop: config.dpop,
  };

  const autional = new Autional(coreConfig);

  let user: Record<string, unknown> | null = null;
  let authConfig: Record<string, unknown> | null = null;
  let ready = false;
  const changeHandlers = new Set<() => void>();

  const emitChange = () => {
    changeHandlers.forEach((fn) => { try { fn(); } catch {} });
  };

  // 初始化
  autional.initialize().then(async () => {
    user = autional.user as unknown as Record<string, unknown> | null;
    try {
      authConfig = await autional.fetchAuthConfig();
    } catch {}
    ready = true;
    emitChange();
  }).catch(() => {
    ready = true;
    emitChange();
  });

  // 订阅事件
  autional.on('USER_CHANGED', () => {
    user = autional.user as unknown as Record<string, unknown> | null;
    emitChange();
  });

  return {
    autional,
    getUser: () => user,
    getAuthConfig: () => authConfig,
    isReady: () => ready,
    isAuthenticated: () => autional.isAuthenticated(),
    onChange: (handler) => {
      changeHandlers.add(handler);
      return () => changeHandlers.delete(handler);
    },
    login: (c) => autional.login(c),
    loginWithOAuth: (o) => autional.loginWithOAuth(o),
    register: (d) => autional.register(d),
    logout: () => autional.logout(),
    getAccessToken: () => autional.getAccessToken(),
    setTenantId: (id) => autional.setTenantId(id),
    getTenantId: () => autional.getTenantId(),
    dispose: () => {
      changeHandlers.clear();
      autional.dispose();
    },
  };
}
