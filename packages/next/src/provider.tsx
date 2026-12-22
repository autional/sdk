'use client';

import { useRef, type ReactNode } from 'react';
import {
  AutionalProvider as ReactAutionalProvider,
  type AutionalProviderConfig,
} from '@autional/react';
import { seedStorage } from './seed';

/**
 * Next 配置继承 React AutionalProviderConfig，透传 tenant* / authorizeUrl / allowLegacyAuthConfigDefault 等字段。
 * std: STD-071 | Semantic Versioning 2.0.0 | 继承并透传 allowLegacyAuthConfigDefault（除 initialToken/cookieName 外全部传给 React Provider）
 */
export interface AutionalNextProviderConfig extends AutionalProviderConfig {
  initialToken?: string;
  cookieName?: string;
}

const DEFAULT_COOKIE = 'autional_token';

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

interface Props {
  config: AutionalNextProviderConfig;
  children: ReactNode;
  loadingFallback?: ReactNode;
}

export function AutionalProvider({ config, children, loadingFallback }: Props) {
  const { initialToken, cookieName = DEFAULT_COOKIE, ...reactConfig } = config;
  const synced = useRef(false);

  if (!synced.current) {
    synced.current = true;

    const token = initialToken ?? readCookie(cookieName);
    if (token) {
      seedStorage(token, { issuer: config.issuer });
    }
  }

  return (
    <ReactAutionalProvider config={reactConfig} loadingFallback={loadingFallback}>
      {children}
    </ReactAutionalProvider>
  );
}
