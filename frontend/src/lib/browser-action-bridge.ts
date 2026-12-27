// ============================================================
// browser-action-bridge.ts — BLOCK-269 + M2-BROWSER-SECURITY 浏览器连接器前端执行器。
//
// 职责：把 event-bus 下发的 browser-action 落到 BrowserPanel 的 webview 上，
// 并把结果 POST 回 /api/browser-connector/action-result（resolve 后端 pending）。
// webview 调用经 WebviewActionBridge 注入（纯逻辑可测；组件只供 bridge）。
//
// 红线：executeJavaScript 参数全部 JSON.stringify 注入（零字符串拼接 selector）；
// read_text 有界（20k，与后端截断对齐）并附带登录墙/人机校验 DOM 信号；
// 失败如实回传（不假装操作成功）。
// ============================================================
import { getApiPrefix, getToken } from '@/lib/authClient';
import { isNavigableWebUrl } from '@/lib/browser-url';

export interface BrowserActionParams {
  action: string;
  url?: string;
  selector?: string;
  text?: string;
  ackToken?: string;
}

/** webview 最小执行面（BrowserPanel 注入；测试用 mock）。 */
export interface WebviewActionBridge {
  navigate(url: string): Promise<void>;
  executeJavaScript(code: string): Promise<unknown>;
  capturePage?(): Promise<{ size?: { width?: number; height?: number } }>;
}

export interface ActionResult {
  ok: boolean;
  result?: unknown;
  error?: string;
  message?: string;
}

interface PageBarrierSignals {
  url?: string;
  title?: string;
  text?: string;
  hasPasswordInput?: boolean;
  hasCaptchaElement?: boolean;
  hasLoginForm?: boolean;
}

export const READ_TEXT_LIMIT = 20_000;

/** 轻量只读页面快照探针（供 read_text 与 navigate 探测登录墙/人机校验 DOM 信号）。 */
const PAGE_SNAPSHOT_PROBE_JS = `(() => {
  const text = document.body ? String(document.body.innerText || '') : '';
  const hasPasswordInput = Boolean(document.querySelector('input[type="password"]'));
  const hasCaptchaElement = Boolean(
    document.querySelector(
      '.g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"]',
    ),
  );
  const forms = Array.from(document.querySelectorAll('form'));
  const hasLoginForm = hasPasswordInput || forms.some((f) => {
    const action = String(f.getAttribute('action') || '');
    const id = String(f.id || '');
    const cls = String(f.className || '');
    return /(?:login|signin|sign-in|auth|oauth|sso)/i.test(action + ' ' + id + ' ' + cls);
  });
  return {
    url: String(location.href || ''),
    title: String(document.title || ''),
    text,
    hasPasswordInput,
    hasCaptchaElement,
    hasLoginForm,
  };
})()`;

function asPageSnapshot(raw: unknown): PageBarrierSignals | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const snap: PageBarrierSignals = {};
  if (typeof obj.url === 'string') snap.url = obj.url;
  if (typeof obj.title === 'string') snap.title = obj.title;
  if (typeof obj.text === 'string') snap.text = obj.text;
  if (obj.hasPasswordInput === true) snap.hasPasswordInput = true;
  if (obj.hasCaptchaElement === true) snap.hasCaptchaElement = true;
  if (obj.hasLoginForm === true) snap.hasLoginForm = true;
  return snap;
}

export async function performBrowserAction(
  params: BrowserActionParams,
  bridge: WebviewActionBridge,
): Promise<ActionResult> {
  const { action } = params;
  try {
    if (action === 'navigate') {
      if (!params.url) return { ok: false, error: 'url_required' };
      // L1-4（蓝图 L-53）：bridge 与 navigate 面共用同一 http(s)+非回环校验（后端
      // assertPublicUrl 之外的渲染层复检，防直连 webview 的任意 scheme 载入）。
      if (!isNavigableWebUrl(params.url)) return { ok: false, error: 'url_not_allowed' };
      await bridge.navigate(params.url);
      let probe: PageBarrierSignals | null = null;
      try {
        const rawProbe = await bridge.executeJavaScript(PAGE_SNAPSHOT_PROBE_JS);
        probe = asPageSnapshot(rawProbe);
      } catch {
        /* 探针不可用不阻断导航主结果 */
      }
      if (probe) {
        const snippet = typeof probe.text === 'string' ? probe.text.slice(0, 4000) : '';
        return {
          ok: true,
          result: {
            url: probe.url || params.url,
            ...(probe.title ? { title: probe.title } : {}),
            ...(snippet ? { text: snippet } : {}),
            ...(probe.hasPasswordInput ? { hasPasswordInput: true } : {}),
            ...(probe.hasCaptchaElement ? { hasCaptchaElement: true } : {}),
            ...(probe.hasLoginForm ? { hasLoginForm: true } : {}),
          },
        };
      }
      return { ok: true, result: { url: params.url } };
    }
    if (action === 'read_text') {
      const raw = await bridge.executeJavaScript(PAGE_SNAPSHOT_PROBE_JS);
      const snap = asPageSnapshot(raw);
      const rawText = typeof raw === 'string' ? raw : (snap?.text ?? '');
      const truncated = rawText.length > READ_TEXT_LIMIT;
      const text = truncated ? rawText.slice(0, READ_TEXT_LIMIT) : rawText;
      return {
        ok: true,
        result: {
          text,
          ...(truncated ? { truncated: true } : {}),
          ...(snap?.url ? { url: snap.url } : {}),
          ...(snap?.title ? { title: snap.title } : {}),
          ...(snap?.hasPasswordInput ? { hasPasswordInput: true } : {}),
          ...(snap?.hasCaptchaElement ? { hasCaptchaElement: true } : {}),
          ...(snap?.hasLoginForm ? { hasLoginForm: true } : {}),
        },
      };
    }
    if (action === 'click') {
      const outcome = await bridge.executeJavaScript(`(() => {
        const el = document.querySelector(${JSON.stringify(params.selector || '')});
        if (!el) return { found: false };
        el.click();
        return { found: true, clicked: true };
      })()`);
      const shape = outcome && typeof outcome === 'object' ? (outcome as { found?: boolean }) : null;
      if (!shape || shape.found !== true) return { ok: false, error: 'selector_not_found' };
      return { ok: true, result: { clicked: true } };
    }
    if (action === 'fill') {
      const valueJson = JSON.stringify(typeof params.text === 'string' ? params.text : '');
      const outcome = await bridge.executeJavaScript(`(() => {
        const el = document.querySelector(${JSON.stringify(params.selector || '')});
        if (!el) return { found: false };
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
          : el instanceof HTMLInputElement ? HTMLInputElement.prototype : null;
        if (!proto) return { found: true, filled: false, reason: 'not_input' };
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (!setter) return { found: true, filled: false, reason: 'no_setter' };
        setter.call(el, ${valueJson});
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { found: true, filled: true };
      })()`);
      const shape = outcome && typeof outcome === 'object' ? (outcome as { found?: boolean; filled?: boolean }) : null;
      if (!shape || shape.found !== true) return { ok: false, error: 'selector_not_found' };
      if (shape.filled !== true) return { ok: false, error: 'fill_rejected' };
      return { ok: true, result: { filled: true } };
    }
    if (action === 'screenshot') {
      if (typeof bridge.capturePage !== 'function') return { ok: false, error: 'capture_unavailable' };
      const shot = await bridge.capturePage();
      // 传输层约束：只回尺寸不回像素（与 helpers/browser-connector 对齐）
      const size = shot && shot.size ? shot.size : {};
      return {
        ok: true,
        result: { width: Number(size.width) || 0, height: Number(size.height) || 0, pixels: 'not_transferred' },
      };
    }
    return { ok: false, error: 'action_not_allowed' };
  } catch (error) {
    return { ok: false, error: 'webview_error', message: String(error instanceof Error ? error.message : error) };
  }
}

/** 回传结果到后端（resolve pending）；失败静默（后端超时兜底）。 */
export async function postActionResult(actionId: string, outcome: ActionResult): Promise<void> {
  try {
    const token = getToken();
    await fetch(getApiPrefix() + '/browser-connector/action-result', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: JSON.stringify({ actionId, ...outcome }),
    });
  } catch {
    /* 回传失败由后端 25s 超时兜底如实报 transport_timeout */
  }
}
