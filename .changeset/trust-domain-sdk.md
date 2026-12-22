---
"@autional/core": minor
"@autional/react": minor
"@autional/vue": minor
"@autional/next": minor
"@autional/miniapp": minor
"@autional/react-native": minor
"@autional/ai-auth": minor
"@autional/api-tenant": patch
---

显式信任域配置与按域隔离：`AutionalConfig` / 各框架适配器新增 `tenantId`、`tenantSlug`、`tenantDomain`、`authorizeUrl`、`useCookie`、`tokenExpirySkew`、`dpop` 透传；OAuth/OIDC 端点（authorize/token/userinfo/refresh/device/revoke/end_session）改由 discovery 或显式配置解析；本地状态（token / PKCE / DPoP / BroadcastChannel / Next seed）按 issuer 隔离，旧 `autional_tokens` 仅在 `iss` 匹配时一次性迁移；`auth-config` 按「tenantId → tenantSlug → tenantDomain / 当前 hostname」解析并校验响应 `issuer`；`createTrialTenant` 仅允许平台根域 `https://api.autional.cn`；`@autional/ai-auth` 支持 `.com` 跨 host discovery（显式 `endpointAllowlist`）并对 `resource` 与 `issuer` 做根域一致性快速失败；`@autional/api-tenant` 的 `CreateTenantRequest.domain` 改为必填。

<!-- std: STD-072 | Changesets | 新增非 README changeset，覆盖 @autional/core(minor) 与受影响包 -->
