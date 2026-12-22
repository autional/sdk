import { test } from 'node:test';
import assert from 'node:assert/strict';

import { clearConsentCache, clearOidcCache, createAiAuth } from '../dist/index.js';

/**
 * 信任域（.com 跨 host discovery / 无 allowlist 拒绝 / resource 根域校验）测试。
 *
 * 根域规则（与 src/handler.ts 一致）：
 * - 真实域按 eTLD+1 启发式取 hostname 末两段比较（如 api.autional.com ↔ auth.autional.com 同根域 autional.com；
 *   api.autional.cn 与 api.autional.com 根域不同）；
 * - 保留测试 TLD（.test/.local/.localhost/.example/.invalid）按末段比较，
 *   保证既有夹具 issuer=https://api.test ↔ resource=https://www.test/ai/api 仍通过。
 */

const COM_ISSUER = 'https://api.autional.com';
const COM_AUTHORIZE = 'https://auth.autional.com/oauth/api/v1/oauth/authorize';
const COM_TOKEN = 'https://api.autional.com/oauth/api/v1/oauth/token';
const COM_USERINFO = 'https://api.autional.com/oauth/api/v1/oauth/userinfo';
const COM_JWKS = 'https://api.autional.com/oauth/api/v1/oauth/jwks';
const COM_DISCOVERY = `${COM_ISSUER}/.well-known/openid-configuration`;

const encoder = new TextEncoder();

function b64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '');
}

function b64urlJson(value) {
  return b64url(encoder.encode(JSON.stringify(value)));
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function cookiesFrom(response) {
  const all = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
  return all.map((value) => value.split(';')[0]).join('; ');
}

async function makeSigner() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { publicJwk: { ...publicJwk, kid: 'k1', alg: 'RS256', use: 'sig' }, privateKey: pair.privateKey };
}

async function signIdToken(signer, claims) {
  const header = b64urlJson({ alg: 'RS256', typ: 'JWT', kid: 'k1' });
  const payload = b64urlJson(claims);
  const signingInput = `${header}.${payload}`;
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', signer.privateKey, encoder.encode(signingInput));
  return `${signingInput}.${b64url(new Uint8Array(signature))}`;
}

function baseComConfig(fetcher, extra = {}) {
  return {
    issuer: COM_ISSUER,
    clientId: 'ai-com-client',
    clientSecret: 'client-secret',
    redirectUri: 'https://www.autional.com/api/auth/callback',
    resource: 'https://api.autional.com/ai',
    endpointAllowlist: [COM_AUTHORIZE, COM_TOKEN, COM_USERINFO, COM_JWKS],
    sessionSecret: 'test-session-secret-with-more-than-32-characters',
    cookiePrefix: 'ai',
    secureCookies: false,
    allowedNextPrefixes: ['/ai'],
    fetch: fetcher,
    ...extra,
  };
}

test('R6-S1: .com 跨 host discovery + 显式 allowlist 全量放行并完成登录', async () => {
  clearConsentCache();
  clearOidcCache();
  const signer = await makeSigner();
  const stateRef = { idToken: '' };
  const calls = [];
  const fetcher = async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === COM_DISCOVERY) {
      return json({
        issuer: COM_ISSUER,
        authorization_endpoint: COM_AUTHORIZE,
        token_endpoint: COM_TOKEN,
        userinfo_endpoint: COM_USERINFO,
        jwks_uri: COM_JWKS,
      });
    }
    if (url === COM_JWKS) return json({ keys: [signer.publicJwk] });
    if (url === COM_TOKEN) {
      return json({
        access_token: 'at-com',
        token_type: 'Bearer',
        expires_in: 300,
        id_token: stateRef.idToken,
      });
    }
    if (url === COM_USERINFO) {
      return json({ sub: 'user-com', email: 'com@example.com', email_verified: true });
    }
    return new Response('not found', { status: 404 });
  };

  const auth = createAiAuth(baseComConfig(fetcher));
  const loginResponse = await auth.login(new Request('https://www.autional.com/api/auth/login'));
  assert.equal(loginResponse.status, 302);
  const location = new URL(loginResponse.headers.get('location'));
  assert.equal(location.origin + location.pathname, COM_AUTHORIZE, 'authorize 走 auth.autional.com');

  const state = location.searchParams.get('state');
  const nonce = location.searchParams.get('nonce');
  const now = Math.floor(Date.now() / 1000);
  stateRef.idToken = await signIdToken(signer, {
    iss: COM_ISSUER,
    sub: 'user-com',
    aud: 'ai-com-client',
    exp: now + 300,
    iat: now,
    nonce,
    tenant_id: 'tenant-com',
  });
  const callback = await auth.callback(
    new Request(`https://www.autional.com/api/auth/callback?code=code-1&state=${encodeURIComponent(state)}`, {
      headers: { cookie: cookiesFrom(loginResponse) },
    }),
  );
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get('location'), 'https://www.autional.com/ai/');
  assert.ok(calls.some((c) => c.url === COM_TOKEN), 'token 走 api.autional.com');
  assert.ok(calls.some((c) => c.url === COM_USERINFO), 'userinfo 走 api.autional.com');
  assert.ok(calls.some((c) => c.url === COM_DISCOVERY));
});

test('R6-S2: 无 allowlist 且跨 origin（authorize 在 auth.autional.com）→ 拒绝', async () => {
  clearOidcCache();
  const calls = [];
  const fetcher = async (input) => {
    const url = String(input);
    calls.push({ url });
    if (url === COM_DISCOVERY) {
      return json({
        issuer: COM_ISSUER,
        authorization_endpoint: COM_AUTHORIZE,
        token_endpoint: COM_TOKEN,
        userinfo_endpoint: COM_USERINFO,
        jwks_uri: COM_JWKS,
      });
    }
    return new Response('not found', { status: 404 });
  };
  const auth = createAiAuth(baseComConfig(fetcher, { endpointAllowlist: undefined }));
  const response = await auth.login(new Request('https://www.autional.com/api/auth/login'));
  assert.equal(response.status, 302);
  assert.match(response.headers.get('location'), /error=login_unavailable$/u);
  // 端点解析失败在任何 token/userinfo/jwks 请求之前
  assert.equal(calls.some((c) => c.url === COM_TOKEN || c.url === COM_AUTHORIZE), false);
});

test('R6-S2 单元语义：无 allowlist 跨 origin 的错误消息可断言', async () => {
  // 通过显式 endpoints 触发 origin 校验（不依赖 discovery issuer 校验路径）
  const calls = [];
  const fetcher = async (input) => { calls.push(String(input)); return new Response('not found', { status: 404 }); };
  let reported = null;
  const authWithHook = createAiAuth({
    ...baseComConfig(fetcher, { endpointAllowlist: undefined }),
    endpoints: { authorize: COM_AUTHORIZE, token: COM_TOKEN, userinfo: COM_USERINFO, jwks: COM_JWKS },
  }, { onError: (err, ctx) => { reported = { err, ctx }; } });
  const response = await authWithHook.login(new Request('https://www.autional.com/api/auth/login'));
  assert.equal(response.status, 302);
  assert.ok(reported, '端点校验失败应上抛到 onError');
  assert.equal(reported.err.name, 'OidcError');
  assert.match(reported.err.message, /endpoint origin must equal issuer origin when no allowlist is set/u);
  assert.equal(calls.length, 0, '端点校验失败不产生任何网络请求');
});

test('R6-S3: resource 与 issuer 不同根域 → createAiAuth 立即抛错且 0 fetch', () => {
  const cases = [
    ['https://api.autional.com', 'https://api.kuaidenglu.com/ai'],
    ['https://api.autional.com', 'https://api.autional.cn/ai'],
    ['https://api.autional.cn', 'https://api.autional.com/ai'],
  ];
  for (const [issuer, resource] of cases) {
    let fetchCalls = 0;
    const fetcher = async () => { fetchCalls += 1; return new Response('nope', { status: 500 }); };
    assert.throws(
      () => createAiAuth({
        ...baseComConfig(fetcher),
        issuer,
        resource,
        redirectUri: `${issuer.replace('api.', 'www.')}/api/auth/callback`,
        endpointAllowlist: [
          `${issuer}/oauth/api/v1/oauth/authorize`,
          `${issuer}/oauth/api/v1/oauth/token`,
          `${issuer}/oauth/api/v1/oauth/userinfo`,
          `${issuer}/oauth/api/v1/oauth/jwks`,
        ],
      }),
      /ai-auth: resource must share a registrable domain with issuer/u,
    );
    assert.equal(fetchCalls, 0, `${issuer} vs ${resource} 不应发出 fetch`);
  }
});

test('R6-S4: 同根域（含同保留 TLD / 同示例根域）通过配置校验', () => {
  const ok = [
    ['https://api.autional.com', 'https://api.autional.com/ai'],
    ['https://api.autional.com', 'https://auth.autional.com/ai'],
    ['https://api.autional.cn', 'https://www.autional.cn/ai'],
    // 同一保留测试 TLD（RFC 6761 .test）：同 TLD 内通过（既有夹具）
    ['https://api.test', 'https://www.test/ai/api'],
    // 同一 RFC 2606 示例根域：通过
    ['https://example.com', 'https://www.example.com/ai'],
    ['https://api.example.org', 'https://www.example.org/ai'],
  ];
  for (const [issuer, resource] of ok) {
    const fetcher = async () => new Response('nope', { status: 500 });
    assert.doesNotThrow(() => createAiAuth({
      ...baseComConfig(fetcher),
      issuer,
      resource,
      redirectUri: 'https://www.autional.com/api/auth/callback',
    }), `${issuer} vs ${resource} 应通过`);
  }
});

test('R6-S4-neg: 不同保留 TLD / 保留 TLD 与示例根域混用 → 拒绝（RFC 6761 / RFC 2606）', () => {
  const rejected = [
    ['https://api.test', 'https://app.local'],
    ['https://api.test', 'https://app.example.com/api'],
    ['https://api.localhost', 'https://app.test/ai'],
    ['https://api.example', 'https://app.test/ai'],
    ['https://api.example.com', 'https://api.example.net/ai'],
  ];
  for (const [issuer, resource] of rejected) {
    let fetchCalls = 0;
    const fetcher = async () => { fetchCalls += 1; return new Response('nope', { status: 500 }); };
    assert.throws(() => createAiAuth({
      ...baseComConfig(fetcher),
      issuer,
      resource,
      redirectUri: 'https://www.autional.com/api/auth/callback',
    }), /resource must share a registrable domain/u, `${issuer} vs ${resource} 应拒绝`);
    assert.equal(fetchCalls, 0, `${issuer} vs ${resource} 不应发出 fetch`);
  }
  // 真实域跨根域仍拒绝（既有 .com 规则不变）
  const fetcher = async () => new Response('nope', { status: 500 });
  assert.throws(() => createAiAuth({
    ...baseComConfig(fetcher),
    issuer: 'https://api.autional.com',
    resource: 'https://api.kuaidenglu.com/ai',
  }), /resource must share a registrable domain/u);
});
