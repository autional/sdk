# Autional SDK — Trust Domain Matrix（信任域矩阵）

> 顶层中性文件：不进入 `skills/autional-{cn,com}/**` 区域生成物（区域纯度门禁只扫描区域产物）。
> std: STD-075 | Autional Skills 区域纯度门禁 | 完整三域矩阵放顶层中性文件，区域生成物由 build-skills 重新生成并通过 check-skills
> std: STD-076 | 项目编码与检索约定 | 文档 UTF-8；检索用 rg/内置工具；无 commit/push/tag
> 事实源：后端信任域交接文档（`docs/records/2026-12/kuaidenglu-trust-domain/HANDOVER-2026-12-22.md`）+ service-contract v1.12.0。

## 三域矩阵

| 域 | issuer | api 基址（apiUrl / bff） | auth_host | cookie 域（cookie_domain） | passkey | 试用注册（createTrialTenant） |
|---|---|---|---|---|---|---|
| autional.cn | `https://api.autional.cn` | `https://api.autional.cn/bff` | `auth.autional.cn` | `.autional.cn` | 开（own-rp，rp_id=`autional.cn`） | 允许（唯一平台根域） |
| autional.com | `https://api.autional.com` | `https://api.autional.com/bff` | `auth.autional.com` | `.autional.com` | 关（disabled） | 拒绝（`AutionalConfigError`，不发 HTTP） |
| kuaidenglu.com | `https://api.kuaidenglu.com` | `https://api.kuaidenglu.com/bff` | `auth.kuaidenglu.com` | `.kuaidenglu.com` | 关（deferred-multi-rp / false） | 拒绝（`AutionalConfigError`，不发 HTTP） |

## 按 host 映射 `appId`

- 同一套代码在不同 host 下必须使用**该信任域注册的 OAuth client** 作为 `appId`（`client_id`）。
- OAuth client 同域强校验：`.cn` 与 `.com`（以及 `kuaidenglu.com`）**不可复用同一 `client_id`**。
- `appId` 是应用自身 client 的 `client_id`，不是 auth-config 返回的 `portal_oauth_client_id`（旧名 `oauth_client_id`，那是租户门户客户端）。

```ts
// 按 host 选择配置（示例：显式配置，不做隐式 host→issuer 推断）
const byHost = {
  'www.autional.cn': {
    issuer: 'https://api.autional.cn',
    apiUrl: 'https://api.autional.cn/bff',
    authorizeUrl: 'https://auth.autional.cn/oauth/api/v1/oauth/authorize',
    appId: 'APP_ID_CN',
  },
  'www.autional.com': {
    issuer: 'https://api.autional.com',
    apiUrl: 'https://api.autional.com/bff',
    authorizeUrl: 'https://auth.autional.com/oauth/api/v1/oauth/authorize',
    appId: 'APP_ID_COM',
  },
  'www.kuaidenglu.com': {
    issuer: 'https://api.kuaidenglu.com',
    apiUrl: 'https://api.kuaidenglu.com/bff',
    authorizeUrl: 'https://auth.kuaidenglu.com/oauth/api/v1/oauth/authorize',
    appId: 'APP_ID_KDL',
  },
};
```

## SDK 行为要点

- **端点解析**：authorize / token / userinfo / refresh / device / revoke / end_session 按「调用覆盖 → 显式配置 → discovery → 旧默认回落」解析，不硬编码单一路径。
- **issuer 隔离**：token / PKCE / DPoP / BroadcastChannel / Next seed 的键或通道名含 issuer scope（`issuerScope(issuer)`）；旧 `autional_tokens` 仅在 token `iss` 匹配时迁移一次，不匹配/缺失删除丢弃。
- **auth-config 解析链**：`tenantId` 参数 → 配置 `tenantId` → `tenantSlug`（`by-slug`）→ `tenantDomain`（`by-domain`）→ 当前浏览器 `hostname`；无租户上下文抛 `AutionalConfigError`；配置了 `issuer` 时，响应 `issuer` 不一致**或缺失/为空**均抛 `AutionalAuthError('ISSUER_MISMATCH')` 且不缓存（fail-closed）。
- **旧应用兼容开关**：`allowLegacyAuthConfigDefault`（默认 `false`，`AutionalConfig` / `BindingConfig` / React / Vue / Next / 小程序 / React Native 均透传）。仅当显式设为 `true` 且四个显式租户上下文（`tenantId` 参数、`config.tenantId`、`tenantSlug`、`tenantDomain`）均无时，才请求旧 `/identity/api/v1/public/auth-config/default`；显式租户上下文始终优先。该开关只作一版过渡，**下一 major 删除**，新应用不要使用，旧应用请迁移到显式 `tenantId` / `tenantSlug` / `tenantDomain`。
- **试用注册限制**：仅 `https://api.autional.cn` 允许；`.com` / `kuaidenglu.com` / 缺 issuer 直接抛 `AutionalConfigError` 且 0 HTTP。
- **ai-auth**：`.com` 跨 host discovery（authorize 在 `auth.autional.com`、token/userinfo/jwks 在 `api.autional.com`）需显式 `endpointAllowlist` 列全端点；无 allowlist 跨 origin 拒绝（`OidcError`）；`resource` 与 `issuer` 不同根域在配置期 fail-fast。

## 常见错误

1. **跨域复用 `client_id`** → 登录报 `redirect_uri not registered` 或授权失败；按 host 使用对应域注册的 appId。
2. **issuer 与配置的域不一致（或 auth-config 响应缺失 issuer）** → discovery 抛 `OIDC Discovery issuer mismatch`；auth-config 抛 `ISSUER_MISMATCH`（不缓存）。检查 `issuer` 是否写成了另一个信任域的地址，或后端 auth-config 是否漏发 `issuer`。旧应用若确未配置任何租户上下文，可临时设置 `allowLegacyAuthConfigDefault: true`（下一 major 删除）。
3. **在 `.com` / `kuaidenglu.com` 调用 `createTrialTenant`** → `AutionalConfigError`；试用租户仅在平台根域 `autional.cn` 开放。
4. **`.com` 接 ai-auth 忘了 `endpointAllowlist`** → 跨 origin 端点被拒（`endpoint origin must equal issuer origin when no allowlist is set`）；显式列出 authorize/token/userinfo/jwks 全部端点。
5. **伪造 / 混用本地会话** → scoped 键按 issuer 隔离；旧键 `autional_tokens` 的 `iss` 不匹配会被删除且不建会话；请让用户重新登录目标域。
