# Autional SDK

[![npm version](https://badge.fury.io/js/@autional%2Fcore.svg)](https://www.npmjs.com/package/@autional/core)
[![GitHub](https://img.shields.io/badge/GitHub-autional%2Fsdk-blue)](https://github.com/autional/sdk)

**Autional 多框架认证 SDK。** 内置 token 管理、多标签同步、密码传输安全、框架适配器（React / Vue / Next.js / 小程序）。

---

## 快速接入（3 步）

**步骤 1：安装**

```bash
# React
npm install @autional/core @autional/react @autional/api-identity
# Vue 3
npm install @autional/core @autional/vue @autional/api-identity
# Next.js
npm install @autional/core @autional/react @autional/next @autional/api-identity
```

**步骤 2：复制 example 文件**

```bash
# React 用户
cp examples/react-autional.ts src/autional.ts
# Vue 3 用户
cp examples/vue-autional.ts src/autional.ts
# Next.js 用户
cp examples/next-autional.ts src/autional.ts
```

**步骤 3：改 3 个字段**

打开 `src/autional.ts`，修改 `appId`、`issuer` 和 `tenantId`：

```ts
export const autionalConfig = {
  appId: 'YOUR_APP_ID',                       // ← 在 Autional 控制台创建的应用 ID
  issuer: 'https://api.autional.cn',          // ← Autional 服务器地址
  tenantId: 'YOUR_TENANT_ID',                 // ← 租户 ID（auth-config 解析；也可改用 tenantSlug / tenantDomain）
};
```
> **tenant 解释**：`fetchAuthConfig` 按「tenantId → tenantSlug → tenantDomain / 当前 hostname」解析租户配置，
> 不再无条件请求 `default`。不提供 `tenantId` 时可用 `tenantSlug`（租户 slug）或 `tenantDomain`（租户域名）之一替代。
>
> **旧应用迁移（临时 opt-in）**：完全未配置任何租户上下文的旧应用可显式设置
> `allowLegacyAuthConfigDefault: true`，此时才会请求旧的 `/identity/api/v1/public/auth-config/default`。
> 任何显式租户上下文（`tenantId` 参数、`config.tenantId`、`tenantSlug`、`tenantDomain`）始终优先；
> 该开关默认 `false`，仅作一版过渡，**将在下一个 major 版本删除**，请尽快迁移到显式租户配置。
> **issuer 解释**：Autional 服务器的地址，**不是你网站的域名**。SDK 会去 `{issuer}/.well-known/openid-configuration` 发现认证端点。中国大陆用 `https://api.autional.cn`（国际用 `https://api.autional.com`），直接填对应 region 的地址即可。
>
> ✅ **已修复（2026-10-30 上线）**：`.com` 的 discovery 现按本域广播 —— `authorization_endpoint` 在 `auth.autional.com`（门户同意页）、`token`/`userinfo`/`jwks` 在 `api.autional.com`，`id_token.iss` 为 `https://api.autional.com`；`.cn` 同构且行为不变。按 discovery 接入即可直接用对应区域的 issuer。设计/运维口径见 `docs/positioning/26-endpoint-domain-matrix.md`。

### 信任域矩阵（三域）

| 域 | issuer | api 基址（apiUrl / bff） | auth_host | cookie 域 | passkey | 试用注册 |
|---|---|---|---|---|---|---|
| autional.cn | `https://api.autional.cn` | `https://api.autional.cn/bff` | `auth.autional.cn` | `.autional.cn` | 开（own-rp，rp_id=`autional.cn`） | 允许 |
| autional.com | `https://api.autional.com` | `https://api.autional.com/bff` | `auth.autional.com` | `.autional.com` | 关（disabled） | 拒绝（配置错误） |
| kuaidenglu.com | `https://api.kuaidenglu.com` | `https://api.kuaidenglu.com/bff` | `auth.kuaidenglu.com` | `.kuaidenglu.com` | 关（deferred-multi-rp / false） | 拒绝（配置错误） |

**按 host 映射不同 `appId`**：同一套代码在不同 host 下必须使用对应信任域注册的 client，
`.cn` / `.com` **不可复用同一 `client_id`**（OAuth client 同域强校验）。
`createTrialTenant` 仅允许平台根域 `https://api.autional.cn`，其它域直接抛 `AutionalConfigError` 且不发 HTTP。
完整矩阵与常见错误见 [`skills/TRUST-DOMAINS.md`](skills/TRUST-DOMAINS.md)。

**配置字段**（`AutionalConfig` / 各框架适配器均透传）：

```ts
interface AutionalConfig {
  appId: string;
  issuer: string;              // 信任域 issuer（如 https://api.autional.cn）
  apiUrl?: string;
  authorizeUrl?: string;       // authorize 端点显式覆盖（缺省由 discovery / apiUrl 推导）
  tenantId?: string;           // 显式租户 ID（auth-config 解析链最高优先级）
  tenantSlug?: string;         // 租户 slug（auth-config by-slug 回落）
  tenantDomain?: string;       // 租户域名（auth-config by-domain 回落）
  allowLegacyAuthConfigDefault?: boolean; // 临时 opt-in（默认 false；下一 major 删除）：仅无显式租户上下文时请求旧 /auth-config/default
  useCookie?: boolean;         // BFF httpOnly cookie 模式
  tokenExpirySkew?: number;    // 预刷新提前量（秒，默认 30）
  dpop?: boolean;              // 启用 DPoP（RFC 9449）
  storagePrefix?: string;      // 自定义前缀（其后再附加 issuer scope 段）
  syncTabs?: boolean;
}
```

端点（authorize / token / userinfo / refresh / device / revoke / end_session）按
「调用覆盖 → 显式配置 → discovery → 旧默认回落」解析；本地状态（token / PKCE / DPoP /
BroadcastChannel / Next seed）按 issuer 隔离，旧 `autional_tokens` 仅在 `iss` 匹配时迁移一次。
`fetchAuthConfig` 按「tenantId 参数 → 配置 tenantId → tenantSlug → tenantDomain / 当前 hostname」解析，
不再无条件请求 `default`，并校验响应 `issuer` 与配置一致；配置了 `issuer` 时，响应 `issuer` 缺失或为空
同样抛 `AutionalAuthError('ISSUER_MISMATCH')` 且不缓存（fail-closed）。

**完成。** 你的项目里所有文件都从 `./autional` 导入，不用管是什么框架：

```tsx
import { useAutional } from './autional';  // ← 永远是 './autional'
const { user, isLoading, login, logout } = useAutional();
```

---

## 包列表

| 包 | 说明 |
|----|------|
| `@autional/core` | 框架无关核心：token、API、认证流程、Discovery、多标签同步、密码加密 |
| `@autional/react` | React 适配器：AutionalProvider + useAutional + RequireAuth |
| `@autional/vue` | Vue 3 适配器：createAutional + useAutional + v-auth + 路由守卫 |
| `@autional/next` | Next.js 适配器：中间件 + getServerSession + Provider |
| `@autional/api-*` | 20 个按服务自动生成的客户端（audit/billing/communication/compliance/identity/mfa/notification/oauth/pay/point/profile/rbac/saml/secret/session/status/storage/tenant/verification/wallet），函数数量以各包 README 为准，树摇导出 |
| `@autional/plugin-mfa` | MFA UI 组件（TOTP 设置/挑战/备份码） |
| `@autional/miniapp` | 微信小程序适配器 |
| `@autional/react-native` | React Native 适配器 |

---

## 密码传输模式

SDK 自动根据租户配置处理密码传输，无需写任何代码：

| 模式 | 说明 |
|------|------|
| `plain` | 明文传输 |
| `hash` | SHA-256(password \| tenantId) — `password\|tenantId` 中间有 **竖线分隔符** |
| `symmetric` | ECDH 密钥交换 + AES-256-GCM 加密 |
| `asymmetric` | RSA-OAEP 公钥加密 |

---

## 运行 Demo

```bash
cd demo && pnpm dev
```

---

## 测试

```bash
# 单元测试（131 个）
cd packages/core && npx vitest run

# 集成测试（需要 Docker Autional 运行）
cd packages/core && npx vitest run src/__tests__/integration.test.ts
```

---

## AI 辅助接入

如果你使用 AI 编码工具（Cursor、Claude、opencode），直接对 AI 说：

> "帮我把这个项目接入 Autional"

AI 会自动：
1. 读取 `SETUP.md` 获取入口
2. 下载 Skill 指南（`https://www.autional.cn/ai/skill.md`，兜底镜像 `https://cdn.autional.cn/ai/latest/SKILL.md`）
3. 完成依赖安装、配置注入、代码接入和测试

手动接入请参考上方的"快速接入"章节。

## 许可证

MIT

## 反馈

[GitHub Issues](https://github.com/autional/sdk/issues)
