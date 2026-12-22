/**
 * issuer 作用域纯函数工具（无外部依赖、同步）。
 *
 * 用于把本地状态（token / PKCE / DPoP / BroadcastChannel / Next seed）
 * 按信任域（issuer）隔离：规范化等价的 issuer 得到同一 scope，不同 issuer
 * 必得不同 scope。
 *
 * std: STD-069 | WHATWG HTML Living Standard — BroadcastChannel / Web Storage (Living Standard) | 键名/通道名按 issuer 隔离
 * std: STD-002 | OWASP ASVS 4.0.3 | V3 会话管理：多信任域会话不得互相覆盖/误用
 */

/** 试用注册唯一允许的平台根域（后端 platform.root_domain=autional.cn）。 */
export const TRIAL_TENANT_ALLOWED_ISSUER_HOST = 'api.autional.cn';

/**
 * 规范化 issuer：去首尾空白与尾斜杠；scheme/host 小写。
 * 无法解析为 URL 时退化为去尾斜杠的原始串。
 */
export function normalizeIssuer(issuer: string): string {
  const trimmed = String(issuer ?? '').trim().replace(/\/+$/, '');
  try {
    const url = new URL(trimmed);
    const origin = `${url.protocol.toLowerCase()}//${url.host.toLowerCase()}`;
    const path = url.pathname.replace(/\/+$/, '');
    return `${origin}${path}${url.search}`;
  } catch {
    return trimmed;
  }
}

/** djb2 哈希 → 8 位十六进制（确定性、无随机/时钟依赖）。 */
function djb2Hex(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * 由 issuer 派生隔离标识：`<清洗后的 host>_<8位hex>`。
 * 例：`https://api.autional.cn` → `api.autional.cn_1a2b3c4d`
 */
export function issuerScope(issuer: string): string {
  const normalized = normalizeIssuer(issuer);
  let host = '';
  try {
    host = new URL(normalized).hostname.toLowerCase();
  } catch {
    host = normalized.toLowerCase();
  }
  const cleaned = host.replace(/[^a-zA-Z0-9.-]/g, '_') || 'issuer';
  return `${cleaned}_${djb2Hex(normalized)}`;
}

function ensureTrailingUnderscore(prefix: string): string {
  return prefix.endsWith('_') ? prefix : `${prefix}_`;
}

/**
 * 派生存储前缀：`<basePrefix>_<scope>_`。
 * basePrefix 缺省 `autional_`；自定义前缀仍在其后附加 issuer scope 段。
 */
export function deriveStoragePrefix(issuer: string, basePrefix?: string): string {
  const base = ensureTrailingUnderscore(basePrefix ?? 'autional_');
  return `${base}${issuerScope(issuer)}_`;
}

/** 派生完整存储键：`deriveStoragePrefix(issuer, basePrefix) + suffix`。 */
export function deriveStorageKey(issuer: string, suffix: string, basePrefix?: string): string {
  return `${deriveStoragePrefix(issuer, basePrefix)}${suffix}`;
}

/** 规范化域名 host（用于 auth-config by-domain 解析链）：小写、去 scheme/路径/端口/首尾点。 */
export function normalizeDomainHost(domain: string): string {
  let value = String(domain ?? '').trim().toLowerCase();
  if (!value) return '';
  try {
    value = new URL(value.includes('://') ? value : `https://${value}`).hostname;
  } catch {
    value = value.replace(/^[a-z]+:\/\//, '').split('/')[0].split(':')[0];
  }
  return value.replace(/^\.+/, '').replace(/\.+$/, '');
}
