/**
 * PKCE (RFC 7636) 与 SSO 授权跳转工具。
 *
 * Autional 作 IdP 的浏览器登录流程：
 *   loginWithOAuth → 生成 verifier/challenge + state → 存 sessionStorage
 *   → 整页跳转 auth 域 /oauth/api/v1/oauth/authorize
 *   → 应用回调页 handleOAuthCallback：校验 state → 用 verifier 换票
 *
 * verifier/state 只存 sessionStorage（标签页级），回调后立即清除。
 */

export interface PkceChallenge {
  verifier: string;
  challenge: string;
  method: 'S256';
}

export interface PkceSession {
  verifier: string;
  state: string;
  redirectUri: string;
  clientId: string;
}

const PKCE_STORAGE_KEY = 'autional_pkce';
const VERIFIER_BYTES = 32;

/**
 * 有 scope 时按 issuer 作用域隔离 PKCE 键。
 * std: STD-065 | Proof Key for Code Exchange (PKCE) (RFC 7636, 2015) | S256 verifier/state 标签页级保存并按 issuer 作用域隔离
 * std: STD-062 | OAuth 2.0 Security Best Current Practice (RFC 9700, 2025) | 公开客户端使用 PKCE(S256)；精确 redirect_uri
 */
function pkceStorageKey(scope?: string): string {
  return scope ? `${PKCE_STORAGE_KEY}_${scope}` : PKCE_STORAGE_KEY;
}
const STATE_BYTES = 16;

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

/** 生成 PKCE code_verifier 与 S256 challenge */
export async function generatePkce(): Promise<PkceChallenge> {
  const verifier = base64UrlEncode(randomBytes(VERIFIER_BYTES));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64UrlEncode(new Uint8Array(digest)), method: 'S256' };
}

/** 生成 OAuth state（防 CSRF） */
export function generateState(): string {
  return base64UrlEncode(randomBytes(STATE_BYTES));
}

export function savePkceSession(session: PkceSession, scope?: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(pkceStorageKey(scope), JSON.stringify(session));
    }
  } catch {
    // 隐私模式等存储不可用 — 回调时会以 OAUTH_SESSION_LOST 明确报错
  }
}

export function loadPkceSession(scope?: string): PkceSession | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const raw = window.sessionStorage.getItem(pkceStorageKey(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PkceSession;
    if (!parsed.verifier || !parsed.state || !parsed.clientId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPkceSession(scope?: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(pkceStorageKey(scope));
    }
  } catch {
    // ignore
  }
}

/**
 * 从 API 基址推导 auth 域 origin：api.<root> ↔ auth.<root>。
 * 非 api. 开头的主机（如本地 localhost 隧道）返回同源 origin。
 */
export function resolveAuthOrigin(apiUrl: string): string {
  const url = new URL(apiUrl);
  let hostname = url.hostname;
  if (hostname.startsWith('api.')) {
    hostname = `auth.${hostname.slice(4)}`;
  }
  const port = url.port ? `:${url.port}` : '';
  return `${url.protocol}//${hostname}${port}`;
}

/**
 * 从 API 基址推导 SSO 授权入口：api.<root> ↔ auth.<root>。
 * 非 api. 开头的主机（如本地 localhost 隧道）返回同源地址。
 */
export function resolveSsoAuthorizeUrl(apiUrl: string): string {
  return `${resolveAuthOrigin(apiUrl)}/oauth/api/v1/oauth/authorize`;
}

export function buildAuthorizeUrl(authorizeUrl: string, params: Record<string, string>): string {
  const search = new URLSearchParams(params).toString();
  return search ? `${authorizeUrl}?${search}` : authorizeUrl;
}

/** RP-Initiated Logout（OIDC end_session_endpoint）参数 */
export interface EndSessionParams {
  /** OIDC id_token_hint —— 过期/解码失败的 hint 会被服务端拒绝（400），调用方须先判断后传入 */
  idTokenHint?: string;
  clientId?: string;
  postLogoutRedirectUri?: string;
  state?: string;
}

/**
 * 构造 RP-Initiated Logout 跳转 URL（OIDC end_session_endpoint）。
 * 空值参数跳过；endpoint 已含 query 时用 & 拼接。所有值经 URLSearchParams 编码。
 */
export function buildEndSessionUrl(endSessionEndpoint: string, params: EndSessionParams): string {
  const search = new URLSearchParams();
  if (params.idTokenHint) search.set('id_token_hint', params.idTokenHint);
  if (params.clientId) search.set('client_id', params.clientId);
  if (params.postLogoutRedirectUri) search.set('post_logout_redirect_uri', params.postLogoutRedirectUri);
  if (params.state) search.set('state', params.state);
  const qs = search.toString();
  if (!qs) return endSessionEndpoint;
  const separator = endSessionEndpoint.includes('?') ? '&' : '?';
  return `${endSessionEndpoint}${separator}${qs}`;
}
