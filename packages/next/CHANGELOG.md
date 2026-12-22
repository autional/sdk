# @autional/next

## 1.0.0

### Minor Changes

- f7102de: 显式信任域配置与按域隔离：`AutionalConfig` / 各框架适配器新增 `tenantId`、`tenantSlug`、`tenantDomain`、`authorizeUrl`、`useCookie`、`tokenExpirySkew`、`dpop` 透传；OAuth/OIDC 端点（authorize/token/userinfo/refresh/device/revoke/end_session）改由 discovery 或显式配置解析；本地状态（token / PKCE / DPoP / BroadcastChannel / Next seed）按 issuer 隔离，旧 `autional_tokens` 仅在 `iss` 匹配时一次性迁移；`auth-config` 按「tenantId → tenantSlug → tenantDomain / 当前 hostname」解析并校验响应 `issuer`；`createTrialTenant` 仅允许平台根域 `https://api.autional.cn`；`@autional/ai-auth` 支持 `.com` 跨 host discovery（显式 `endpointAllowlist`）并对 `resource` 与 `issuer` 做根域一致性快速失败；`@autional/api-tenant` 的 `CreateTenantRequest.domain` 改为必填。

  <!-- std: STD-072 | Changesets | 新增非 README changeset，覆盖 @autional/core(minor) 与受影响包 -->

### Patch Changes

- Updated dependencies [f7102de]
  - @autional/core@0.5.0
  - @autional/react@1.0.0

## 0.4.0

### Minor Changes

- df9c127: 会话交付链修复波（novel C7/C12/C13 · nextchat C3N/C5N 同源）：

  - **core**：`initialize()` 冷启动过期恢复 —— access 过期但 refresh 尚存时先刷新再水合（含 SSO 模式）；会话桥（tokenManager → 公共事件）改为恒注册，修复「登录前启动」页面在随后登录/刷新时事件断链；刷新失败静默按未登录继续，复用检测仍单发 `LOGGED_OUT`。
  - **next**：`seedStorage` 不再无条件覆写 —— 已有富会话（refreshToken/user 等）时保留 core 持久化，仅空/裸/损坏存储播种；新增 `@autional/next/middleware`、`@autional/next/server`、`@autional/next/provider` 子路径导出 —— middleware/server 与 React 入口分构建，middleware 不再混入客户端 hooks（react-server 图编译失败修复），provider 产物保留 `"use client"`。
  - **react**：源码与产物补 `"use client"` 指令（React Server Component 直引不再编译失败）。

### Patch Changes

- Updated dependencies [df9c127]
  - @autional/core@0.3.5
  - @autional/react@0.3.1
