# @autional/ai-auth

## 0.1.0

### Minor Changes

- 741e1db: Initial release: BFF handler for Autional AI sites with two login modes.

  - OAuth 2.0 Authorization Code + PKCE (S256), RS256 ID Token verification.
  - Embedded passwordless login (`/api/auth/embed/*`): QR scan and 6-digit email
    code on the customer's own domain, no redirect and no password; the identity
    token stays in the BFF and the browser only gets the encrypted HttpOnly
    `__Host-ai-session` cookie.
  - Consent-revocation checks (≤5 minutes) and Cloudflare Workers / Vercel Edge /
    Node adapters.

- f7102de: 显式信任域配置与按域隔离：`AutionalConfig` / 各框架适配器新增 `tenantId`、`tenantSlug`、`tenantDomain`、`authorizeUrl`、`useCookie`、`tokenExpirySkew`、`dpop` 透传；OAuth/OIDC 端点（authorize/token/userinfo/refresh/device/revoke/end_session）改由 discovery 或显式配置解析；本地状态（token / PKCE / DPoP / BroadcastChannel / Next seed）按 issuer 隔离，旧 `autional_tokens` 仅在 `iss` 匹配时一次性迁移；`auth-config` 按「tenantId → tenantSlug → tenantDomain / 当前 hostname」解析并校验响应 `issuer`；`createTrialTenant` 仅允许平台根域 `https://api.autional.cn`；`@autional/ai-auth` 支持 `.com` 跨 host discovery（显式 `endpointAllowlist`）并对 `resource` 与 `issuer` 做根域一致性快速失败；`@autional/api-tenant` 的 `CreateTenantRequest.domain` 改为必填。

  <!-- std: STD-072 | Changesets | 新增非 README changeset，覆盖 @autional/core(minor) 与受影响包 -->
