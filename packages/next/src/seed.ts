/**
 * Cookie → localStorage 播种（C13 修复）。
 *
 * AutionalProvider 以 cookie 中的 access token 为服务端门依据；首次渲染时把
 * cookie 播种进 core 的存储键，供「有 cookie 但 localStorage 为空」的冷启动恢复。
 * 但旧实现无条件全量覆写 —— 抹掉 core 持久化的 refreshToken/user 等富字段，
 * 使刷新链断裂（每次带 cookie 载页 = 富会话被降级为裸 token）。
 * 现在：已有富会话 → 不播种；裸形态/损坏/空 → 播种。
 */

import { deriveStorageKey } from '@autional/core';

/** 无 issuer 时的旧默认键（兼容保留导出） */
export const STORAGE_KEY = 'autional_tokens';

/**
 * 目标存储键：有 issuer 时与 core TokenManager 的 scoped token 键完全一致
 * （std: STD-069 | WHATWG HTML Living Standard — BroadcastChannel / Web Storage (Living Standard) | 键名按 issuer 作用域隔离）。
 */
export function seedStorageKey(issuer?: string): string {
  return issuer ? deriveStorageKey(issuer, 'tokens') : STORAGE_KEY;
}

/** 已有富会话判定：refreshToken/user/tenantId/expiresAt 任一在存 */
function hasRichSession(existing: unknown): boolean {
  if (!existing || typeof existing !== 'object') return false;
  const rec = existing as Record<string, unknown>;
  return rec.refreshToken != null || rec.user != null || rec.tenantId != null || rec.expiresAt != null;
}

/**
 * 计算要写入的播种载荷。返回 null = 不写入（已有富会话，保留 core 持久化）。
 * 传入 issuer 时写入载荷 `issuer` 字段，供 core TokenManager.load() 通过 issuer 归属校验
 * （cookie 内的非 JWT token 无 iss 声明，缺该字段会被 fail-closed 清理）。
 */
export function computeSeedPayload(existingRaw: string | null, token: string, issuer?: string): string | null {
  if (existingRaw) {
    try {
      const existing = JSON.parse(existingRaw) as unknown;
      if (hasRichSession(existing)) return null;
    } catch { /* 存储损坏 → 按空处理，重新播种 */ }
  }
  const payload: Record<string, unknown> = {
    accessToken: token,
    refreshToken: null,
    user: null,
    tenantId: null,
    expiresAt: null,
  };
  if (issuer) payload.issuer = issuer;
  return JSON.stringify(payload);
}

export function seedStorage(token: string, options?: { issuer?: string }): void {
  try {
    const key = seedStorageKey(options?.issuer);
    const payload = computeSeedPayload(localStorage.getItem(key), token, options?.issuer);
    if (payload !== null) {
      localStorage.setItem(key, payload);
    }
  } catch { /* localStorage unavailable */ }
}
