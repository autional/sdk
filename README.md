# Autional SDK

[![npm version](https://badge.fury.io/js/@autional%2Fcore.svg)](https://www.npmjs.com/package/@autional/core)

**Multi-framework authentication SDK for Autional.** Drop-in identity with built-in token management, multi-tab sync, password transmission security, and framework adapters for React, Vue, Next.js, React Native, and WeChat Mini Programs.

---

## Installation

Install the core SDK plus the framework adapter for your project:

```bash
# React
npm install @autional/react @autional/core

# Vue 3
npm install @autional/vue @autional/core

# Next.js (App Router)
npm install @autional/next @autional/react @autional/core

# React Native
npm install @autional/react-native @autional/core

# WeChat Mini Program
npm install @autional/miniapp @autional/core
```

Add API packages for typed service calls:

```bash
npm install @autional/api-identity @autional/api-tenant @autional/api-mfa @autional/api-billing
```

---

## Quick Start

**1. Install packages:**

```bash
# React
npm install @autional/core @autional/react @autional/api-identity
# Vue 3
npm install @autional/core @autional/vue @autional/api-identity
# Next.js
npm install @autional/core @autional/react @autional/next @autional/api-identity
```

**2. Copy the example file for your framework:**

```bash
# React
cp examples/react-autional.ts src/autional.ts
# Vue 3
cp examples/vue-autional.ts src/autional.ts
# Next.js
cp examples/next-autional.ts src/autional.ts
```

**3. Edit 3 fields in `src/autional.ts`:**

```ts
export const autionalConfig = {
  appId: 'YOUR_APP_ID',               // ← your Autional console App ID
  issuer: 'https://auth.example.com',  // ← your Autional server URL
  tenantId: 'YOUR_TENANT_ID',          // ← your tenant ID (auth-config resolution; or tenantSlug / tenantDomain)
};
```

> **Tenant resolution**: `fetchAuthConfig` resolves tenant config by
> `tenantId` → `tenantSlug` → `tenantDomain` / current hostname, and no longer always requests `default`.
> If you do not have a `tenantId`, use `tenantSlug` or `tenantDomain` instead.
>
> **Legacy migration (temporary opt-in)**: old apps that never configured any tenant context can set
> `allowLegacyAuthConfigDefault: true` to request the legacy `/identity/api/v1/public/auth-config/default`.
> Explicit tenant context (`tenantId` argument, `config.tenantId`, `tenantSlug`, `tenantDomain`) always wins.
> The switch defaults to `false` and will be removed in the next major release — migrate to an explicit
> `tenantId` / `tenantSlug` / `tenantDomain` before upgrading.

**4. Use it — same import path, any framework:**

```tsx
import { useAutional } from './autional';   // ← always './autional'
const { user, isLoading, login, logout } = useAutional();
```

> The example files (`examples/react-autional.ts`, `examples/vue-autional.ts`, `examples/next-autional.ts`) wrap the framework adapter with your config and re-export it. Your entire app imports from one file: `./autional`.

export default function Layout({ children }) {
  return (
    <AutionalProvider config={{ appId: 'app_xxx', issuer: 'https://auth.example.com', tenantId: 'YOUR_TENANT_ID' }}>
      {children}
    </AutionalProvider>
---

## Available Packages

| Package | Description | Peer Deps |
|---------|-------------|-----------|
| `@autional/core` | Framework-agnostic core: token management, API client, auth flows, discovery, tab sync, crypto | — |
| `@autional/react` | React 18+: `AutionalProvider`, `useAutional` hook, `RequireAuth` guard | `react`, `react-dom`, `@autional/core` |
| `@autional/vue` | Vue 3: `createAutional` plugin, `useAutional` composable, `v-auth` directive, `autionalGuard` | `vue`, `@autional/core` |
| `@autional/next` | Next.js 14+ App Router: middleware, `getServerSession`, `AutionalProvider` | `next`, `@autional/react`, `@autional/core` |
| `@autional/react-native` | React Native 0.70+: `AutionalProvider`, `useAutional`, `RequireAuth` for iOS/Android | `react`, `react-native`, `@autional/core` |
| `@autional/miniapp` | WeChat Mini Program adapter: platform binding, WeChat login, token persistence | `@autional/core` |
| `@autional/api-*` | 20 auto-generated per-service clients: audit, billing, communication, compliance, identity, mfa, notification, oauth, pay, point, profile, rbac, saml, secret, session, status, storage, tenant, verification, wallet. Each package README carries its own full function table. | `@autional/core` |
| `@autional/plugin-mfa` | React MFA plugin: pre-built TOTP setup, passkey registration, backup code UI | `@autional/react`, `@autional/core` |

---

## Configuration

Pass a config object to the framework provider or `createAutional`:

```ts
interface AutionalConfig {
  appId: string;               // Your Autional application ID (required)
  issuer: string;              // Trust-domain issuer, e.g. "https://api.autional.cn" (required)
  apiUrl?: string;             // API base URL if different from issuer
  authorizeUrl?: string;       // Explicit authorize endpoint override (default: discovery)
  tenantId?: string;           // Explicit tenant ID (wins in auth-config resolution)
  tenantSlug?: string;         // Tenant slug (auth-config by-slug fallback)
  tenantDomain?: string;       // Tenant domain (auth-config by-domain fallback)
  allowLegacyAuthConfigDefault?: boolean; // Temporary opt-in (default false; removed next major): request legacy /auth-config/default only when no explicit tenant context
  useCookie?: boolean;         // BFF httpOnly cookie mode (tokens not persisted in localStorage)
  tokenExpirySkew?: number;    // Pre-refresh lead time in seconds (default: 30)
  dpop?: boolean;              // Enable DPoP (RFC 9449)
  storagePrefix?: string;      // localStorage key prefix (default: "autional_"); issuer scope is appended
  syncTabs?: boolean;          // Sync auth state across browser tabs (default: true)
}
```

Auth endpoints (authorize / token / userinfo / refresh / device / revoke / end_session) are
resolved as: call override → explicit config → OIDC discovery → legacy default path.
Local state (tokens / PKCE / DPoP / BroadcastChannel / Next seed) is namespaced per issuer;
the legacy `autional_tokens` key is migrated once only when its `iss` matches.
`fetchAuthConfig` also validates the response `issuer`: when `issuer` is configured, a mismatched
**or missing** `issuer` in the auth-config response fails closed with `AutionalAuthError('ISSUER_MISMATCH')`
and is not cached.

### Trust-domain matrix

| Domain | issuer | api (apiUrl / bff) | auth_host | cookie_domain | passkey | trial signup |
|---|---|---|---|---|---|---|
| autional.cn | `https://api.autional.cn` | `https://api.autional.cn/bff` | `auth.autional.cn` | `.autional.cn` | on (own-rp, rp_id=`autional.cn`) | allowed |
| autional.com | `https://api.autional.com` | `https://api.autional.com/bff` | `auth.autional.com` | `.autional.com` | off (disabled) | rejected (`AutionalConfigError`) |
| kuaidenglu.com | `https://api.kuaidenglu.com` | `https://api.kuaidenglu.com/bff` | `auth.kuaidenglu.com` | `.kuaidenglu.com` | off (deferred-multi-rp / false) | rejected (`AutionalConfigError`) |

**Map `appId` per host.** The same code served on different hosts must use the `client_id`
registered in that trust domain — OAuth clients are strictly bound to their own domain, so
`.cn` and `.com` **must not reuse the same `client_id`**. `createTrialTenant` only works on the
platform root domain (`https://api.autional.cn`); other issuers fail fast before any HTTP call.
See [`skills/TRUST-DOMAINS.md`](skills/TRUST-DOMAINS.md) for the full matrix and common pitfalls.

### CAPTCHA Support

When the tenant requires CAPTCHA, provide a `captchaToken` + `captchaProvider` in the login request:

```ts
const { login } = useAutional();

await login({
  email: 'user@example.com',
  password: 'secret123',
  captchaToken: '<turnstile-captcha-token>',
  captchaProvider: 'turnstile',
});
```

---

## Password Transmission

Autional supports four password transmission modes, configured per-tenant. The SDK's built-in
`processPasswordForTransmission` handles client-side preprocessing automatically. Select the
mode via your tenant's password policy — all modes are handled transparently.

| Mode | Description | When to Use |
|------|-------------|-------------|
| `plain` | Raw password sent over TLS | Dev/CI environments |
| `hash` | SHA-256(password \| tenantId) — 注意 `password\|tenantId` 中间有 **竖线分隔符** | Lightweight defense against passive observers |
| `symmetric` | ECDH key exchange + AES-256-GCM encryption | Full encryption without persistent keys |
| `asymmetric` | RSA-OAEP public key encryption with per-tenant key | Strongest: server holds private key, client encrypts with public key |

The SDK reads the tenant's `passwordPolicy.mode` from the discovery response and
automatically applies the correct transformation on `login()` and `register()`. You can
also call the crypto functions directly:

```ts
import { processPasswordForTransmission } from '@autional/core';

const result = await processPasswordForTransmission('mypassword', {
  mode: 'hash',
  tenantId: 'tn_xxx',
  minLength: 8,
  requireUpper: true,
  publicKey: '',
});
// result.password → SHA-256 hex digest
// result.passwordTransmission → 'hash'
```

---

## API Usage

The API packages provide type-safe functions backed by `@autional/core`'s token-managed
HTTP client. Tokens are automatically refreshed and attached to every request.

```ts
import { Autional } from '@autional/core';
import { postAuthLogin, getAuthMe } from '@autional/api-identity';
import { getAdminTenantsByTenants } from '@autional/api-tenant';

const autional = new Autional({
  appId: 'app_xxx',
  issuer: 'https://auth.example.com',
});
await autional.initialize();

// Login — 首参恒为 ApiClient（autional.api）；返回值已解包，不是 { code, data, message } 信封
const result = await postAuthLogin(autional.api, {
  email: 'user@example.com',
  password: 'securePassword123',
});
console.log(result.user?.email, result.accessToken);

// Fetch profile (auto-authenticated)
const me = await getAuthMe(autional.api);
console.log(me.email);

// Cross-service calls with @autional/api-tenant
const tenant = await getAdminTenantsByTenants(autional.api, 'tn_abc123');
console.log(tenant.name, tenant.plan);
```

The `Autional` instance exposes additional methods directly:

| Method | Description |
|--------|-------------|
| `autional.initialize()` | Load persisted tokens, discover OIDC config |
| `autional.login(credentials)` | Authenticate and store tokens |
| `autional.register(data)` | Register a new user |
| `autional.logout()` | Clear tokens, broadcast to other tabs |
| `autional.loginWithOAuth(opts)` | Initiate OAuth PKCE flow |
| `autional.handleOAuthCallback(url)` | Complete OAuth callback |
| `autional.getAccessToken()` | Get current access token (refreshes if expired) |
| `autional.isAuthenticated()` | Check if a valid token exists |
| `autional.setTenantId(id)` | Switch active tenant |
| `autional.fetchAuthConfig(tenantId?)` | Fetch tenant's password policy, login methods, branding |
| `autional.on(event, handler)` | Subscribe to auth events (`READY`, `USER_CHANGED`, `LOGGED_OUT`, etc.) |
| `autional.dispose()` | Clean up listeners and tab sync |

---

## Examples

Copy-and-paste integration templates for each framework are available in
[`sdk/examples/`](https://github.com/autional/sdk/tree/master/examples):

| File | Framework |
|------|-----------|
| `react-autional.ts` | React 18+ with AutionalProvider + useAutional |
| `vue-autional.ts` | Vue 3 with createAutional plugin + composable |
| `next-autional.ts` | Next.js App Router with middleware + provider |

Each template contains the minimum code needed — replace `appId`, `issuer`, and `tenantId`
with your values to start.

---

## Demo

A working demo application with login, registration, profile display, and MFA flows:

```bash
cd sdk/demo
pnpm install
pnpm dev
```

Open `http://localhost:5173` and configure the issuer in the UI to point to your
Autional gateway.

---

## AI-Assisted Integration

If you use AI coding tools (Cursor, Claude, opencode), just tell your AI:

> "Connect this project to Autional"

The AI will automatically:
1. Read `SETUP.md` for the entry point
2. Fetch the Skill guide from `https://www.autional.com/ai/skill.md` (fallback mirror: `https://cdn.autional.com/ai/latest/SKILL.md`)
3. Complete dependency installation, configuration, code integration, and testing

For manual setup, see [Quick Start](#quick-start) above.

## License

MIT

## Feedback

[GitHub Issues](https://github.com/autional/sdk/issues) — see [LICENSE](./LICENSE) for details.
