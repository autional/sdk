import { issuerScope } from './issuer-scope';

type MessageType = 'LOGOUT' | 'TOKEN_REFRESHED' | 'LOGIN';

interface SyncMessage {
  type: MessageType;
  timestamp: number;
}

export class TabSync {
  private channel: BroadcastChannel | null = null;
  private onLogout: () => void;
  private onTokenChange: () => void;
  private channelName: string;

  /**
   * std: STD-069 | WHATWG HTML Living Standard — BroadcastChannel / Web Storage (Living Standard) | 通道名按 issuer 隔离
   * @param issuer 可选；提供时通道名为 `autional:sync:<scope>`，缺省保持 `autional:sync`
   */
  constructor(onLogout: () => void, onTokenChange: () => void, issuer?: string) {
    this.onLogout = onLogout;
    this.onTokenChange = onTokenChange;
    this.channelName = issuer ? `autional:sync:${issuerScope(issuer)}` : 'autional:sync';
  }

  listen(): void {
    if (typeof BroadcastChannel === 'undefined') return;

    try {
      this.channel = new BroadcastChannel(this.channelName);
      this.channel.onmessage = (event: MessageEvent<SyncMessage>) => {
        const { type } = event.data;
        switch (type) {
          case 'LOGOUT':
            this.onLogout();
            break;
          case 'TOKEN_REFRESHED':
          case 'LOGIN':
            this.onTokenChange();
            break;
        }
      };
    } catch { /* BroadcastChannel not supported */ }
  }

  broadcast(type: MessageType): void {
    if (!this.channel) return;
    try {
      this.channel.postMessage({ type, timestamp: Date.now() });
    } catch { /* ignore broadcast failures */ }
  }

  close(): void {
    if (this.channel) {
      this.channel.close();
      this.channel = null;
    }
  }
}
