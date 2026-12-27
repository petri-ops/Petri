// ============================================================
// browser-control-client.ts — M2-BROWSER-SECURITY 内置浏览器共享控制权 REST 轻量客户端。
// ============================================================
import { getApiPrefix, getToken } from '@/lib/authClient';

interface BrowserBarrierInfo {
  detected: boolean;
  kind: 'none' | 'auth_wall' | 'captcha_challenge' | 'paywall_or_consent';
  confidence?: string;
  reasons?: string[];
  requiresHumanTakeover?: boolean;
  summary?: string;
}

interface BrowserSecurityInfo {
  sanitized: boolean;
  boundaryWrapped?: boolean;
  strippedHiddenChars?: number;
  boundaryBreakoutsEscaped?: number;
  injectionDetected: boolean;
  injectionSignals: string[];
}

export interface BrowserControlState {
  owner: 'agent' | 'human';
  active: boolean;
  reason: string | null;
  message: string;
  url: string | null;
  takenAt: number | null;
  lastActivityAt: number | null;
  idleTimeoutMs: number;
  remainingMs: number;
  lastOutcome: string | null;
  lastBarrier: BrowserBarrierInfo | null;
  lastSecurity: BrowserSecurityInfo | null;
  waitingActions: number;
  historyCount: number;
}

export const IDLE_BROWSER_CONTROL_STATE: BrowserControlState = {
  owner: 'agent',
  active: false,
  reason: null,
  message: '',
  url: null,
  takenAt: null,
  lastActivityAt: null,
  idleTimeoutMs: 120_000,
  remainingMs: 0,
  lastOutcome: null,
  lastBarrier: null,
  lastSecurity: null,
  waitingActions: 0,
  historyCount: 0,
};

function authHeaders(): Record<string, string> {
  const token = getToken();
  return {
    'content-type': 'application/json',
    ...(token ? { Authorization: 'Bearer ' + token } : {}),
  };
}

export function formatRemainingCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

export async function fetchBrowserControlStatus(): Promise<BrowserControlState | null> {
  try {
    const res = await fetch(getApiPrefix() + '/browser-connector/status', {
      headers: authHeaders(),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; control?: BrowserControlState };
    return data && data.ok && data.control ? data.control : null;
  } catch {
    return null;
  }
}

export async function startBrowserTakeover(params: {
  reason?: string;
  message?: string;
  url?: string;
} = {}): Promise<BrowserControlState | null> {
  try {
    const res = await fetch(getApiPrefix() + '/browser-connector/takeover/start', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(params),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; control?: BrowserControlState };
    return data && data.ok && data.control ? data.control : null;
  } catch {
    return null;
  }
}

export async function releaseBrowserTakeover(params: {
  outcome?: string;
  note?: string;
} = {}): Promise<BrowserControlState | null> {
  try {
    const res = await fetch(getApiPrefix() + '/browser-connector/takeover/release', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(params),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; control?: BrowserControlState };
    return data && data.ok && data.control ? data.control : null;
  } catch {
    return null;
  }
}

export async function pingBrowserTakeoverActivity(): Promise<BrowserControlState | null> {
  try {
    const res = await fetch(getApiPrefix() + '/browser-connector/takeover/activity', {
      method: 'POST',
      headers: authHeaders(),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; control?: BrowserControlState };
    return data && data.ok && data.control ? data.control : null;
  } catch {
    return null;
  }
}
