/**
 * Trust-domain defaults for the onboarding CLI.
 *
 * Autional currently publishes two roots (com / cn); Kuaidenglu is a separate
 * trust domain with its own API/auth hosts. The CLI must not assume that every
 * product is an Autional root.
 */
export interface TrustDomainDefaults {
  label: string;
  issuer: string;
  apiUrl: string;
  authorizeUrl: string;
}

export const TRUST_DOMAINS = {
  com: {
    label: '.com (global)',
    issuer: 'https://api.autional.com',
    apiUrl: 'https://api.autional.com/bff',
    authorizeUrl: 'https://auth.autional.com/oauth/api/v1/oauth/authorize',
  },
  cn: {
    label: '.cn (mainland China)',
    issuer: 'https://api.autional.cn',
    apiUrl: 'https://api.autional.cn/bff',
    authorizeUrl: 'https://auth.autional.cn/oauth/api/v1/oauth/authorize',
  },
  kuaidenglu: {
    label: 'Kuaidenglu (kuaidenglu.com)',
    issuer: 'https://api.kuaidenglu.com',
    apiUrl: 'https://api.kuaidenglu.com/bff',
    authorizeUrl: 'https://auth.kuaidenglu.com/oauth/api/v1/oauth/authorize',
  },
} as const satisfies Record<string, TrustDomainDefaults>;

export type TrustDomainKey = keyof typeof TRUST_DOMAINS;

export const DEFAULT_TRUST_DOMAIN: TrustDomainKey = 'com';

export function isTrustDomainKey(value: string | undefined): value is TrustDomainKey {
  return value !== undefined && value in TRUST_DOMAINS;
}
