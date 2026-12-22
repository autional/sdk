import type { AutionalPlatform } from '@autional/core/platform';

export interface MiniAppGlobalData {
  autional?: import('@autional/core').Autional;
  [key: string]: unknown;
}

export interface MiniappConfig {
  appId: string;
  authUrl: string;
  apiUrl?: string;
  storagePrefix?: string;
  tenantId?: string;
  tenantSlug?: string;
  tenantDomain?: string;
  /** 旧应用未配置 tenant 的显式 opt-in 兼容开关（默认 false；下一 major 删除）
   * std: STD-071 | Semantic Versioning 2.0.0 | 适配器透传可选字段 allowLegacyAuthConfigDefault
   */
  allowLegacyAuthConfigDefault?: boolean;
  authorizeUrl?: string;
  useCookie?: boolean;
  tokenExpirySkew?: number;
  dpop?: boolean;
}

export interface UseAutionalReturn {
  user: import('@autional/core').User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (credentials: import('@autional/core').LoginRequest) => Promise<import('@autional/core').AuthResult>;
  logout: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
}

export type { AutionalPlatform };
