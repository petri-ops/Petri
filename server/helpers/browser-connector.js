'use strict';

/**
 * helpers/browser-connector.js — BLOCK-264（C-40）+ M2-BROWSER-SECURITY 浏览器连接器。
 *
 * 定位：Petri ↔ 用户内置浏览器的受控操作通道与人机共享控制权单源真相。
 *   - 私网/环回/链路本地/CGNAT/云元数据地址硬拒（复用 web-fetch-policy 单源）；
 *   - 每个 mutating 动作（click/fill）必须带审批 token（guard-ack 链）；
 *   - opt-in：会话未显式连接（browser_connect）时所有工具拒绝 browser_not_connected；
 *   - 里程碑 2：人机共享控制权状态机（agent ↔ human、2 分钟无输入自动交还、
 *     仅暂停本浏览器会话而不阻塞其他后台 Agent/任务）、网页文本防 Prompt Injection 消毒、
 *     登录墙/人机验证自动识别与移交。
 */

const {
  sanitizeUntrustedWebText,
  detectPageBarrier,
} = require('./web/web-content-guard');

const SESSION_TTL_MS = 30 * 60 * 1000;
const DEFAULT_TAKEOVER_IDLE_TIMEOUT_MS = 2 * 60 * 1000;
const MAX_CONTROL_HISTORY = 20;
const ACTION_WHITELIST = Object.freeze(new Set(['navigate', 'read_text', 'click', 'fill', 'screenshot']));

/** 进程内连接会话（重启即断，如实反映）；单会话——同一时刻只连一个浏览器上下文。 */
let session = null;
/** 无活动自动交还定时器（unref 防阻塞进程退出）。 */
let idleHandbackTimer = null;
/** 等待人工交还的异步协程集合（仅暂停本浏览器会话的调用，不阻塞其他 Agent/任务）。 */
const handbackWaiters = new Set();
/** 控制权变化订阅者（供 browser-tools 经 event-bus 推送给 BrowserPanel）。 */
const controlListeners = new Set();

function newSessionId() {
  return `bc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function createInitialControl() {
  return {
    owner: 'agent',
    reason: null,
    message: '',
    url: null,
    takenAt: null,
    lastActivityAt: null,
    idleTimeoutMs: DEFAULT_TAKEOVER_IDLE_TIMEOUT_MS,
    lastOutcome: null,
    lastBarrier: null,
    lastSecurity: null,
    history: [],
  };
}

function clearIdleTimer() {
  if (idleHandbackTimer) {
    clearTimeout(idleHandbackTimer);
    idleHandbackTimer = null;
  }
}

function resolveAllWaiters(payload) {
  if (handbackWaiters.size === 0) return;
  const list = Array.from(handbackWaiters);
  handbackWaiters.clear();
  for (const waiter of list) {
    waiter.resolve(payload);
  }
}

function emitControlChange() {
  const snapshot = getControlState();
  const connected = Boolean(session);
  for (const listener of controlListeners) {
    try {
      listener({ connected, sessionId: session ? session.sessionId : null, control: snapshot });
    } catch {
      /* 单监听失败不影响其余订阅者 */
    }
  }
}

function subscribeControlChange(listener) {
  if (typeof listener !== 'function') return () => {};
  controlListeners.add(listener);
  return () => {
    controlListeners.delete(listener);
  };
}

function recordControlTransition(control, entry) {
  control.history.push({ at: new Date().toISOString(), ...entry });
  if (control.history.length > MAX_CONTROL_HISTORY) {
    control.history.splice(0, control.history.length - MAX_CONTROL_HISTORY);
  }
}

function scheduleIdleHandback(active) {
  clearIdleTimer();
  if (!active || active.control.owner !== 'human') return;
  const timeoutMs = Math.max(50, Number(active.control.idleTimeoutMs) || DEFAULT_TAKEOVER_IDLE_TIMEOUT_MS);
  idleHandbackTimer = setTimeout(() => {
    idleHandbackTimer = null;
    if (!session || session.sessionId !== active.sessionId) return;
    if (session.control.owner !== 'human') return;
    releaseTakeover({ outcome: 'idle_timeout', note: '超过无输入时长自动交还给 Agent', actor: 'system' });
  }, timeoutMs);
  if (idleHandbackTimer.unref) idleHandbackTimer.unref();
}

/**
 * W7-14 — URL 安全校验：真正复用 web-fetch-policy 单源（parseTargetUrl 词法 +
 * resolveHostAddresses DNS 复检 + isPublicAddress 分类），不再有 normalizeUrl 死回落
 * 与手写正则第二份（foo.localhost / 数字 IP / DNS→私网 均须在此拒绝）。
 */
async function assertPublicUrl(rawUrl) {
  const policy = require('./web-fetch-policy');
  const parsed = policy.parseTargetUrl(rawUrl);
  if (!parsed.ok) {
    // 保留 BLOCK-264 既有错误码契约（scheme_not_allowed / web_url_private_host）。
    return { ok: false, error: parsed.code === 'web_url_scheme' ? 'scheme_not_allowed' : 'web_url_private_host' };
  }
  const resolved = await policy.resolveHostAddresses(parsed.host);
  // DNS 不可达（离线/沙箱）时不放行私网字面量——parseTargetUrl 已拒所有私网 IP 与
  // .local/.internal/.localhost 形态；域名交给浏览器导航时自行解析（与既有行为一致）。
  if (!resolved.ok && resolved.code !== 'web_host_unresolved') {
    return { ok: false, error: 'web_url_private_host', host: parsed.host };
  }
  if (resolved.ok && (!resolved.addresses.length || !resolved.addresses.every((a) => policy.isPublicAddress(a)))) {
    return { ok: false, error: 'web_url_private_host', host: parsed.host };
  }
  return { ok: true, url: parsed.url.toString() };
}

function requireSession() {
  if (!session || Date.now() - session.connectedAt > SESSION_TTL_MS) {
    if (session) {
      clearIdleTimer();
      session = null;
      resolveAllWaiters({ ok: false, error: 'browser_not_connected' });
    }
    return null;
  }
  return session;
}

function getControlState() {
  const active = requireSession();
  const c = active ? active.control : createInitialControl();
  const now = Date.now();
  const remainingMs = c.owner === 'human' && c.lastActivityAt
    ? Math.max(0, (c.lastActivityAt + c.idleTimeoutMs) - now)
    : 0;
  return {
    owner: c.owner,
    active: c.owner === 'human',
    reason: c.reason,
    message: c.message,
    url: c.url,
    takenAt: c.takenAt,
    lastActivityAt: c.lastActivityAt,
    idleTimeoutMs: c.idleTimeoutMs,
    remainingMs,
    lastOutcome: c.lastOutcome,
    lastBarrier: c.lastBarrier,
    lastSecurity: c.lastSecurity,
    waitingActions: handbackWaiters.size,
    historyCount: c.history.length,
  };
}

/** 连接（opt-in）：建立会话并登记允许的动作域。 */
function connect({ allowedOrigins = [] } = {}) {
  clearIdleTimer();
  resolveAllWaiters({ ok: false, error: 'browser_session_reset' });
  session = {
    sessionId: newSessionId(),
    connectedAt: Date.now(),
    allowedOrigins: Array.isArray(allowedOrigins)
      ? allowedOrigins.filter((o) => typeof o === 'string').map(String).slice(0, 20)
      : [],
    lastUrl: null,
    actionsPerformed: 0,
    control: createInitialControl(),
  };
  emitControlChange();
  return { ok: true, sessionId: session.sessionId, ttlMs: SESSION_TTL_MS };
}

function disconnect() {
  const had = Boolean(session);
  clearIdleTimer();
  session = null;
  resolveAllWaiters({ ok: false, error: 'browser_not_connected' });
  if (had) emitControlChange();
  return { ok: true, disconnected: had };
}

/**
 * 切入人工接管（用户主动点「接管」或系统检测到登录墙/人机校验自动触发）。
 * 若尚未建立会话且由用户主动发起，则自动创建一个无限制会话以承接共享控制权状态。
 */
function requestTakeover({
  reason = 'manual',
  message = '',
  url = null,
  idleTimeoutMs = DEFAULT_TAKEOVER_IDLE_TIMEOUT_MS,
  actor = 'user',
  ensureSession = false,
} = {}) {
  let active = requireSession();
  if (!active) {
    if (!ensureSession) return { ok: false, error: 'browser_not_connected' };
    connect({ allowedOrigins: [] });
    active = requireSession();
  }
  const now = Date.now();
  const timeout = Number.isFinite(Number(idleTimeoutMs)) && Number(idleTimeoutMs) >= 50
    ? Math.floor(Number(idleTimeoutMs))
    : DEFAULT_TAKEOVER_IDLE_TIMEOUT_MS;
  const fallbackMessage = reason === 'auth_wall'
    ? '检测到登录墙，请接管浏览器完成登录后点击「完成并交还」'
    : reason === 'captcha_challenge'
      ? '检测到人机验证，请亲自完成验证后点击「完成并交还」'
      : '人工接管中，完成后点击「完成并交还」（其余后台任务继续运行）';

  active.control.owner = 'human';
  active.control.reason = String(reason || 'manual');
  active.control.message = typeof message === 'string' && message.trim() ? message.trim() : fallbackMessage;
  active.control.url = typeof url === 'string' && url ? url : active.lastUrl;
  active.control.takenAt = active.control.takenAt || now;
  active.control.lastActivityAt = now;
  active.control.idleTimeoutMs = timeout;
  active.control.lastOutcome = null;
  recordControlTransition(active.control, {
    event: 'takeover_started',
    actor: String(actor || 'user'),
    reason: active.control.reason,
    url: active.control.url,
  });
  scheduleIdleHandback(active);
  emitControlChange();
  return { ok: true, control: getControlState() };
}

/** 刷新人工操作活跃时间（用户在浏览器内点击/输入/导航时续期无输入超时）。 */
function touchTakeoverActivity() {
  const active = requireSession();
  if (!active || active.control.owner !== 'human') {
    return { ok: false, error: 'takeover_not_active', control: getControlState() };
  }
  active.control.lastActivityAt = Date.now();
  scheduleIdleHandback(active);
  return { ok: true, control: getControlState() };
}

/** 人工完成操作并交还控制权给 Agent（唤醒所有仅等待本浏览器会话的异步动作）。 */
function releaseTakeover({ outcome = 'completed', note = '', actor = 'user' } = {}) {
  const active = requireSession();
  if (!active) {
    clearIdleTimer();
    return { ok: true, released: false, control: getControlState() };
  }
  const wasHuman = active.control.owner === 'human';
  clearIdleTimer();
  active.control.owner = 'agent';
  active.control.reason = null;
  active.control.message = '';
  active.control.takenAt = null;
  active.control.lastActivityAt = null;
  active.control.lastOutcome = String(outcome || 'completed');
  if (wasHuman) {
    recordControlTransition(active.control, {
      event: 'takeover_released',
      actor: String(actor || 'user'),
      outcome: active.control.lastOutcome,
      note: typeof note === 'string' ? note.slice(0, 200) : '',
    });
  }
  resolveAllWaiters({ ok: true, outcome: active.control.lastOutcome });
  emitControlChange();
  return { ok: true, released: wasHuman, control: getControlState() };
}

/**
 * 仅暂停等待本浏览器会话的交还 Promise（绝不阻塞事件循环或其他 Agent/任务）。
 * @param {{ timeoutMs?: number }} [options]
 */
function waitForHandback(options) {
  const timeoutMs = options && options.timeoutMs;
  const active = requireSession();
  if (!active) return Promise.resolve({ ok: false, error: 'browser_not_connected' });
  if (active.control.owner !== 'human') return Promise.resolve({ ok: true, outcome: 'already_agent' });
  const maxWait = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
    ? Math.floor(Number(timeoutMs))
    : Math.max(active.control.idleTimeoutMs + 5_000, 125_000);

  return new Promise((resolve) => {
    let settled = false;
    const waiter = {
      resolve(payload) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        handbackWaiters.delete(waiter);
        resolve(payload);
      },
    };
    const timer = setTimeout(() => {
      waiter.resolve({ ok: false, error: 'human_takeover_timeout' });
    }, maxWait);
    if (timer.unref) timer.unref();
    handbackWaiters.add(waiter);
  });
}

function status() {
  const active = requireSession();
  return {
    ok: true,
    connected: Boolean(active),
    sessionId: active ? active.sessionId : null,
    allowedOrigins: active ? active.allowedOrigins : [],
    lastUrl: active ? active.lastUrl : null,
    actionsPerformed: active ? active.actionsPerformed : 0,
    control: getControlState(),
  };
}

function extractPageSnapshot(action, result, fallbackUrl) {
  if (result && typeof result === 'object') {
    return {
      url: typeof result.url === 'string' ? result.url : fallbackUrl || '',
      title: typeof result.title === 'string' ? result.title : '',
      text: typeof result.text === 'string' ? result.text : '',
      status: Number(result.status) || 0,
      hasPasswordInput: result.hasPasswordInput === true,
      hasCaptchaElement: result.hasCaptchaElement === true,
      hasLoginForm: result.hasLoginForm === true,
    };
  }
  if (action === 'read_text' && typeof result === 'string') {
    return { url: fallbackUrl || '', title: '', text: result };
  }
  return { url: fallbackUrl || '', title: '', text: '' };
}

/**
 * 执行动作（白名单 + 安全校验 + 共享控制权门 + mutating 审批门 + 消毒与登录墙识别）。
 * transport 由调用方注入（垂直切片=BrowserPanel 事件桥；后续=native messaging）——
 * 本模块不碰 Electron/网络，纯编排（测试可全 mock）。
 *
 * @param {{ action:string, url?:string, selector?:string, text?:string, ackToken?:string, waitForHandback?:boolean, waitTimeoutMs?:number }} params
 * @param {{ perform: (params) => Promise<{ok:boolean, result?:unknown, error?:string}> }} deps
 */
async function act(params, deps) {
  let active = requireSession();
  if (!active) return { ok: false, error: 'browser_not_connected' };
  const { action } = params || {};
  if (!ACTION_WHITELIST.has(action)) return { ok: false, error: 'action_not_allowed', action };

  let target = null;
  if (action === 'navigate') {
    if (!params.url) return { ok: false, error: 'url_required' };
    const check = await assertPublicUrl(params.url);
    if (!check.ok) return check;
    target = check.url;
    if (active.allowedOrigins.length > 0) {
      const origin = new URL(target).origin;
      if (!active.allowedOrigins.includes(origin)) {
        return { ok: false, error: 'origin_not_allowed', origin };
      }
    }
  }

  const mutating = action === 'click' || action === 'fill';
  if (mutating && !params.ackToken) {
    return { ok: false, error: 'ack_token_required', hint: 'mutating 动作需经审批（guard-ack）后携带 ackToken' };
  }

  // 共享控制权门：人工接管中时，仅本浏览器会话按需等待交还或立即返回状态（绝不阻塞其他 Agent）
  if (active.control.owner === 'human') {
    if (params.waitForHandback === false) {
      return { ok: false, error: 'human_takeover_active', takeover: getControlState() };
    }
    const resumed = await waitForHandback({ timeoutMs: params.waitTimeoutMs });
    if (!resumed || resumed.ok !== true) {
      return {
        ok: false,
        error: (resumed && resumed.error) || 'human_takeover_timeout',
        takeover: getControlState(),
      };
    }
    active = requireSession();
    if (!active) return { ok: false, error: 'browser_not_connected' };
  }

  if (!deps || typeof deps.perform !== 'function') {
    return { ok: false, error: 'transport_unavailable', hint: '浏览器面未打开（垂直切片：打开工作区浏览器面板后重试）' };
  }

  let outcome;
  try {
    outcome = await deps.perform({ ...params, url: target || params.url });
  } catch (e) {
    return { ok: false, error: 'transport_error', message: String(e && e.message || e) };
  }
  if (!outcome || outcome.ok !== true) {
    return { ok: false, error: (outcome && outcome.error) || 'action_failed' };
  }
  active.actionsPerformed += 1;
  /** @type {Record<string, any> | null} */
  const rawResultObj = outcome.result && typeof outcome.result === 'object' ? outcome.result : null;
  const effectiveUrl = (rawResultObj && typeof rawResultObj.url === 'string' && rawResultObj.url)
    || target
    || active.lastUrl;
  if (action === 'navigate' && effectiveUrl) active.lastUrl = effectiveUrl;

  let result = outcome.result;
  let security = null;
  let barrier = null;
  let takeover = null;

  if (action === 'read_text') {
    const snapshot = extractPageSnapshot(action, result, effectiveUrl);
    const guard = sanitizeUntrustedWebText(snapshot.text, {
      sourceUrl: snapshot.url || effectiveUrl || '',
      maxChars: 20_000,
      wrapBoundary: true,
    });
    barrier = detectPageBarrier({ ...snapshot, text: guard.text });
    security = {
      sanitized: true,
      boundaryWrapped: guard.boundaryWrapped,
      strippedHiddenChars: guard.strippedHiddenChars,
      boundaryBreakoutsEscaped: guard.boundaryBreakoutsEscaped,
      injectionDetected: guard.injectionDetected,
      injectionSignals: guard.injectionSignals,
    };
    active.control.lastSecurity = security;
    active.control.lastBarrier = barrier.detected ? barrier : null;
    result = {
      text: guard.sanitizedText,
      rawText: guard.text,
      truncated: guard.truncated,
      untrusted: true,
      source: guard.source,
      ...(snapshot.title ? { title: snapshot.title } : {}),
      ...(snapshot.url ? { url: snapshot.url } : {}),
    };
  } else if (action === 'navigate') {
    const snapshot = extractPageSnapshot(action, result, effectiveUrl);
    barrier = detectPageBarrier(snapshot);
    active.control.lastBarrier = barrier.detected ? barrier : null;
  }

  if (barrier && barrier.requiresHumanTakeover) {
    const switched = requestTakeover({
      reason: barrier.kind,
      message: barrier.summary,
      url: effectiveUrl,
      actor: 'system',
    });
    takeover = switched.ok ? switched.control : getControlState();
  } else if (security && security.injectionDetected) {
    emitControlChange();
  }

  return {
    ok: true,
    action,
    result: result === undefined ? null : result,
    ...(security ? { security } : {}),
    ...(barrier && barrier.detected ? { barrier } : {}),
    ...(takeover ? { takeover } : {}),
  };
}

module.exports = {
  ACTION_WHITELIST,
  SESSION_TTL_MS,
  DEFAULT_TAKEOVER_IDLE_TIMEOUT_MS,
  connect,
  disconnect,
  status,
  act,
  assertPublicUrl,
  requestTakeover,
  releaseTakeover,
  touchTakeoverActivity,
  getControlState,
  waitForHandback,
  subscribeControlChange,
  _internals: { requireSession, clearIdleTimer },
};
