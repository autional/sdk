import { type App, type InjectionKey, type Plugin } from 'vue';
import { Autional, browserPlatform, type AutionalConfig as CoreConfig } from '@autional/core';

export interface VueAutionalConfig {
  appId: string;
  issuer: string;
  apiUrl?: string;
  storagePrefix?: string;
  syncTabs?: boolean;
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

export const AUTIONAL_KEY: InjectionKey<Autional> = Symbol('autional');

let _autional: Autional | null = null;

export function getAutional(): Autional | null {
  return _autional;
}

export function createAutional(config: VueAutionalConfig): Plugin {
  const coreConfig: CoreConfig = {
    appId: config.appId,
    issuer: config.issuer,
    apiUrl: config.apiUrl,
    platform: browserPlatform,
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
  _autional = autional;

  return {
    install(app: App) {
      app.provide(AUTIONAL_KEY, autional);

      autional.initialize().catch((err: unknown) => {
        console.error('[Autional Vue] Initialization failed:', err);
      });
    },
  };
}
