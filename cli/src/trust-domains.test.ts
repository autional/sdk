import assert from 'node:assert/strict';
import test from 'node:test';
import { TRUST_DOMAINS, isTrustDomainKey } from './trust-domains.ts';

test('trust domains include Autional com/cn and Kuaidenglu', () => {
  assert.equal(TRUST_DOMAINS.com.issuer, 'https://api.autional.com');
  assert.equal(TRUST_DOMAINS.cn.issuer, 'https://api.autional.cn');
  assert.equal(TRUST_DOMAINS.kuaidenglu.issuer, 'https://api.kuaidenglu.com');
  assert.equal(TRUST_DOMAINS.kuaidenglu.apiUrl, 'https://api.kuaidenglu.com/bff');
  assert.equal(
    TRUST_DOMAINS.kuaidenglu.authorizeUrl,
    'https://auth.kuaidenglu.com/oauth/api/v1/oauth/authorize',
  );
});

test('trust domain selector is closed to known keys', () => {
  assert.equal(isTrustDomainKey('kuaidenglu'), true);
  assert.equal(isTrustDomainKey('com'), true);
  assert.equal(isTrustDomainKey('not-a-domain'), false);
  assert.equal(isTrustDomainKey(undefined), false);
});
