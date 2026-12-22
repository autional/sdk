import type { AutionalConfig as CoreConfig, AutionalPlatform } from '@autional/core';

export interface AutionalProviderConfig {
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

/** 适配器配置 → core AutionalConfig 映射（纯函数，便于测试透传）。 */
export function toRNCoreConfig(config: AutionalProviderConfig, platform: AutionalPlatform): CoreConfig {
  return {
    appId: config.appId,
    issuer: config.authUrl,
    apiUrl: config.apiUrl,
    platform,
    storagePrefix: config.storagePrefix,
    syncTabs: false,
    tenantId: config.tenantId,
    tenantSlug: config.tenantSlug,
    tenantDomain: config.tenantDomain,
    allowLegacyAuthConfigDefault: config.allowLegacyAuthConfigDefault,
    authorizeUrl: config.authorizeUrl,
    useCookie: config.useCookie,
    tokenExpirySkew: config.tokenExpirySkew,
    dpop: config.dpop,
  };
}
