# @autional/miniapp

## 1.0.0

### Minor Changes

- f7102de: 显式信任域配置与按域隔离：`AutionalConfig` / 各框架适配器新增 `tenantId`、`tenantSlug`、`tenantDomain`、`authorizeUrl`、`useCookie`、`tokenExpirySkew`、`dpop` 透传；OAuth/OIDC 端点（authorize/token/userinfo/refresh/device/revoke/end_session）改由 discovery 或显式配置解析；本地状态（token / PKCE / DPoP / BroadcastChannel / Next seed）按 issuer 隔离，旧 `autional_tokens` 仅在 `iss` 匹配时一次性迁移；`auth-config` 按「tenantId → tenantSlug → tenantDomain / 当前 hostname」解析并校验响应 `issuer`；`createTrialTenant` 仅允许平台根域 `https://api.autional.cn`；`@autional/ai-auth` 支持 `.com` 跨 host discovery（显式 `endpointAllowlist`）并对 `resource` 与 `issuer` 做根域一致性快速失败；`@autional/api-tenant` 的 `CreateTenantRequest.domain` 改为必填。

  <!-- std: STD-072 | Changesets | 新增非 README changeset，覆盖 @autional/core(minor) 与受影响包 -->

### Patch Changes

- Updated dependencies [f7102de]
  - @autional/core@0.5.0

## 0.4.2

- **发布收敛（请用本版）**：`0.4.0` / `0.4.1` / `0.4.2` 三个版本**内容完全一致**。
  `0.4.0`、`0.4.1` 是发布期本机网络对 tarball 路径误报 404 引发的冗余补发——事后经代理复核，
  三个版本的 tarball 均已正常上传。为避免多版本漂移，统一以 **0.4.2** 为 `latest`，
  `0.4.0` / `0.4.1` 已在 npm 标记 deprecate。

## 0.4.0

### Minor Changes（0.x breaking）

- 移除 `loginWithWechat()` / `getPhoneNumber()` 及相关类型（`AutionalWithWechat`、
  `WechatPhoneEvent`、`UseAutionalReturn.loginWithWechat`）。它们调用 identity 的
  `auth/wechat/*` 端点，而服务端从未实现（全仓检索零命中）—— 任何调用只会拿到网关
  兜底 404/401。小程序端请走标准登录方式（密码 / 验证码 / 社交 OAuth 的 H5 跳转）；
  服务端微信能力就绪后再以独立包提供。
- `createAutional()` 返回类型由 `AutionalWithWechat` 收窄为 `Autional`。
