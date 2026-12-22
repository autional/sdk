import { describe, it, expect } from 'vitest';
import { toRNCoreConfig } from '../config';
import { createRNPlatform } from '../platform';
import type { AsyncStorageLike } from '../types';

const storage: AsyncStorageLike = {
  getItem: async () => null,
  setItem: async () => {},
  removeItem: async () => {},
};

describe('toRNCoreConfig — 信任域配置透传', () => {
  it('forwards explicit trust-domain config fields to core', () => {
    const platform = createRNPlatform(storage);
    const core = toRNCoreConfig(
      {
        appId: 'app-1',
        authUrl: 'https://api.autional.com',
        apiUrl: 'https://api.autional.com/bff',
        storagePrefix: 'custom_',
        tenantId: 't1',
        tenantSlug: 's1',
        tenantDomain: 'app.example.com',
        allowLegacyAuthConfigDefault: true,
        authorizeUrl: 'https://auth.autional.com/oauth/api/v1/oauth/authorize',
        useCookie: true,
        tokenExpirySkew: 45,
        dpop: true,
      },
      platform,
    );
    expect(core).toMatchObject({
      appId: 'app-1',
      issuer: 'https://api.autional.com',
      apiUrl: 'https://api.autional.com/bff',
      storagePrefix: 'custom_',
      tenantId: 't1',
      tenantSlug: 's1',
      tenantDomain: 'app.example.com',
      allowLegacyAuthConfigDefault: true,
      authorizeUrl: 'https://auth.autional.com/oauth/api/v1/oauth/authorize',
      useCookie: true,
      tokenExpirySkew: 45,
      dpop: true,
      syncTabs: false,
    });
    expect(core.platform).toBe(platform);
  });

  it('keeps legacy required fields compatible', () => {
    const platform = createRNPlatform(storage);
    const core = toRNCoreConfig({ appId: 'app-1', authUrl: 'https://api.autional.cn' }, platform);
    expect(core.issuer).toBe('https://api.autional.cn');
    expect(core.tenantDomain).toBeUndefined();
  });
});
