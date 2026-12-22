/**
 * Autional React 接入模板
 * @version 0.2.0
 *
 * 使用方法:
 *   1. npm install @autional/react @autional/api-identity
 *   2. 复制此文件到 src/autional.ts
 *   3. 按下方「信任域矩阵」选择当前 host 对应的 issuer / appId
 *   4. 在 main.tsx 中包裹 <AutionalProvider config={autionalConfig}>
 *
 * 三域矩阵（passkey / cookie 域 / 试用注册限制见 skills/TRUST-DOMAINS.md）：
 *   autional.cn:     issuer https://api.autional.cn     api https://api.autional.cn/bff     auth.autional.cn
 *   autional.com:    issuer https://api.autional.com    api https://api.autional.com/bff    auth.autional.com
 *   kuaidenglu.com:  issuer https://api.kuaidenglu.com  api https://api.kuaidenglu.com/bff  auth.kuaidenglu.com
 *
 * 按 host 映射不同 appId：不同 host 必须使用对应信任域注册的 OAuth client，
 * `.cn` / `.com` 不可复用同一 client_id（OAuth client 同域强校验）。
 * createTrialTenant 仅允许 https://api.autional.cn。
 */

import { AutionalProvider, useAutional, RequireAuth } from '@autional/react';

// 按当前站点 host 选择对应信任域的配置（示例为 .com；.cn 换 issuer/apiUrl/appId 即可）
export const autionalConfig = {
  appId: 'YOUR_APP_ID',                                     // ← 在对应信任域控制台注册的应用 ID（不可跨域复用）
  issuer: 'https://api.autional.com',                       // ← 信任域 issuer（.cn / .com / kuaidenglu.com）
  apiUrl: 'https://api.autional.com/bff',                   // ← api 基址
  authorizeUrl: 'https://auth.autional.com/oauth/api/v1/oauth/authorize', // 显式 authorize（可省略，缺省走 discovery）
  tenantId: 'YOUR_TENANT_ID',                               // 或 tenantSlug / tenantDomain（三选一，显式优先）
  // tenantSlug: 'your-tenant',
  // tenantDomain: 'app.example.com',
  useCookie: false,                                         // BFF httpOnly cookie 模式
  tokenExpirySkew: 30,                                      // 预刷新提前量（秒）
  dpop: false,                                              // 启用 DPoP（RFC 9449）
};

// 其他信任域示例（kuaidenglu.com）：
// export const autionalConfigKdl = {
//   appId: 'YOUR_KDL_APP_ID',
//   issuer: 'https://api.kuaidenglu.com',
//   apiUrl: 'https://api.kuaidenglu.com/bff',
//   authorizeUrl: 'https://auth.kuaidenglu.com/oauth/api/v1/oauth/authorize',
//   tenantDomain: 'app.example.com',
// };

export { AutionalProvider, useAutional, RequireAuth };

// 登出（RP-Initiated Logout）：const { logout } = useAutional(); await logout();
// SSO 会话由 SDK 整页跳转 end_session_endpoint 终结 OP 会话；identity 会话清本地。
// 只清本域的「登出」是半截登出——详见接入 skill §5.2c。
