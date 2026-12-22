/**
 * Autional Next.js 接入模板
 * @version 0.2.0
 *
 * 使用方法:
 *   1. npm install @autional/next @autional/api-identity
 *   2. 复制此文件到 src/autional.ts
 *   3. 按下方「信任域矩阵」选择当前 host 对应的 issuer / appId
 *   4. 在 app/layout.tsx 中包裹 <AutionalProvider config={autionalConfig}>
 *   5. 创建 middleware.ts 使用 autionalMiddleware
 *
 * 三域矩阵（passkey / cookie 域 / 试用注册限制见 skills/TRUST-DOMAINS.md）：
 *   autional.cn:     issuer https://api.autional.cn     api https://api.autional.cn/bff     auth.autional.cn
 *   autional.com:    issuer https://api.autional.com    api https://api.autional.com/bff    auth.autional.com
 *   kuaidenglu.com:  issuer https://api.kuaidenglu.com  api https://api.kuaidenglu.com/bff  auth.kuaidenglu.com
 *
 * 按 host 映射不同 appId：不同 host 必须使用对应信任域注册的 OAuth client，
 * `.cn` / `.com` 不可复用同一 client_id。createTrialTenant 仅允许 https://api.autional.cn。
 * Next seed 会按 issuer 派生的 scoped token 键写入 localStorage（与 core 一致）。
 */

import { AutionalProvider, useAutional } from '@autional/next';
import { autionalMiddleware } from '@autional/next';

export const autionalConfig = {
  appId: 'YOUR_APP_ID',                                     // ← 对应信任域注册的应用 ID
  issuer: 'https://api.autional.com',                       // ← 信任域 issuer（.cn / .com / kuaidenglu.com）
  apiUrl: 'https://api.autional.com/bff',
  authorizeUrl: 'https://auth.autional.com/oauth/api/v1/oauth/authorize',
  tenantId: 'YOUR_TENANT_ID',                               // 或 tenantSlug / tenantDomain
  useCookie: true,                                          // BFF httpOnly cookie 模式
  tokenExpirySkew: 30,
  dpop: false,
};

// kuaidenglu.com 示例：
// export const autionalConfigKdl = {
//   appId: 'YOUR_KDL_APP_ID',
//   issuer: 'https://api.kuaidenglu.com',
//   apiUrl: 'https://api.kuaidenglu.com/bff',
//   authorizeUrl: 'https://auth.kuaidenglu.com/oauth/api/v1/oauth/authorize',
//   tenantDomain: 'app.example.com',
// };

export { AutionalProvider, useAutional, autionalMiddleware };

// 登出（RP-Initiated Logout）：const { logout } = useAutional(); await logout();
// SSO 会话由 SDK 整页跳转 end_session_endpoint 终结 OP 会话；identity 会话清本地。
// 只清本域的「登出」是半截登出——详见接入 skill §5.2c。
