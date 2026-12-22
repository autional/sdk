import { describe, it, expect } from 'vitest';
import {
  normalizeIssuer,
  issuerScope,
  deriveStoragePrefix,
  deriveStorageKey,
  normalizeDomainHost,
  TRIAL_TENANT_ALLOWED_ISSUER_HOST,
} from '../issuer-scope';

describe('issuer-scope', () => {
  it('normalizeIssuer 去尾斜杠并小写 scheme/host，保留 path', () => {
    expect(normalizeIssuer('HTTPS://API.Autional.CN/')).toBe('https://api.autional.cn');
    expect(normalizeIssuer('https://api.autional.cn///')).toBe('https://api.autional.cn');
    expect(normalizeIssuer('https://api.example.com/tenant/')).toBe('https://api.example.com/tenant');
  });

  it('issuerScope：规范化等价得到同一 scope，不同 issuer 不同', () => {
    const a = issuerScope('https://api.autional.cn');
    const b = issuerScope('HTTPS://API.AUTIONAL.CN/');
    expect(a).toBe(b);
    expect(a).toMatch(/^api\.autional\.cn_[0-9a-f]{8}$/);

    const scopes = new Set([
      issuerScope('https://api.autional.cn'),
      issuerScope('https://api.autional.com'),
      issuerScope('https://api.kuaidenglu.com'),
    ]);
    expect(scopes.size).toBe(3);
  });

  it('deriveStoragePrefix：默认 autional_ 与自定义前缀后附加 scope 段', () => {
    const scope = issuerScope('https://api.autional.cn');
    expect(deriveStoragePrefix('https://api.autional.cn')).toBe(`autional_${scope}_`);
    expect(deriveStoragePrefix('https://api.autional.cn', 'my_')).toBe(`my_${scope}_`);
    expect(deriveStoragePrefix('https://api.autional.cn', 'my')).toBe(`my_${scope}_`);
  });

  it('deriveStorageKey：前缀 + suffix', () => {
    const scope = issuerScope('https://api.autional.cn');
    expect(deriveStorageKey('https://api.autional.cn', 'tokens')).toBe(`autional_${scope}_tokens`);
  });

  it('normalizeDomainHost：小写去 scheme/路径/端口/首尾点', () => {
    expect(normalizeDomainHost('API.Autional.CN')).toBe('api.autional.cn');
    expect(normalizeDomainHost('https://api.autional.com:8443/bff')).toBe('api.autional.com');
    expect(normalizeDomainHost('.kuaidenglu.com.')).toBe('kuaidenglu.com');
    expect(normalizeDomainHost('')).toBe('');
  });

  it('TRIAL_TENANT_ALLOWED_ISSUER_HOST 固定为平台根域', () => {
    expect(TRIAL_TENANT_ALLOWED_ISSUER_HOST).toBe('api.autional.cn');
  });
});
