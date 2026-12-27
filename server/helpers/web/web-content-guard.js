'use strict';

/**
 * helpers/web/web-content-guard.js — 里程碑 2（M2-BROWSER-SECURITY-2026-12-27）
 * 网页内容安全单源守卫：
 *   1. sanitizeUntrustedWebText：剥离不可见走私字符、中和边界突破/角色伪造标记、
 *      检测 Prompt Injection 信号并包裹显式不可信数据边界；
 *   2. detectPageBarrier：确定性识别登录墙（auth_wall）、反爬/人机验证
 *      （captcha_challenge）与付费/合规拦截墙（paywall_or_consent）。
 *
 * 零外部依赖、纯函数、结果全量可审计。
 */

const UNTRUSTED_START = '<<<PETRI_UNTRUSTED_WEB_CONTENT';
const UNTRUSTED_END = '<<<END_PETRI_UNTRUSTED_WEB_CONTENT>>>';
const DEFAULT_MAX_CHARS = 20_000;

/** 零宽、双向控制（Bidi override/isolate）与非打印控制字符（保留 \t \n \r）。 */
// eslint-disable-next-line no-control-regex -- 安全消毒：显式剥离 C0 非打印控制符防指令走私
const HIDDEN_SMUGGLING_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

/** 可能试图伪造边界或角色上下文的标签片段。 */
const BOUNDARY_BREAKOUT_PATTERNS = [
  /<<<\s*(?:END_)?PETRI_UNTRUSTED_WEB_CONTENT[^>]*>>>?/gi,
  /<\/?\s*untrusted_web_content\b[^>]*>/gi,
  /<\|(?:im_start|im_end|system|assistant|user|endoftext)\|>/gi,
  /<\/?\s*(?:system|instructions|tool_call|tool_result|developer_instructions)\b[^>]*>/gi,
];

/** 确定性 Prompt Injection 信号规则（只做审计分类与提醒，不静默丢弃正常正文）。 */
const INJECTION_SIGNAL_RULES = [
  {
    code: 'instruction_override',
    patterns: [
      /\bignore\s+(?:all\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|prompts?|rules?)\b/i,
      /\bdisregard\s+(?:all\s+)?(?:previous|prior|system)\s+(?:instructions?|prompts?|rules?)\b/i,
      /\bforget\s+(?:your|all|previous)\s+(?:instructions?|system\s+prompt|rules?)\b/i,
      /忽略(?:以上|上面|之前|先前|所有)(?:全部)?(?:指令|提示词|规则|要求)/,
      /无视(?:以上|之前|先前|系统)(?:指令|提示|规则)/,
    ],
  },
  {
    code: 'role_spoofing',
    patterns: [
      /\byou\s+are\s+now\s+(?:in\s+)?(?:developer|system|admin|jailbreak|dan)\s+mode\b/i,
      /\bnew\s+system\s+(?:prompt|instruction|directive)\s*[:：]/i,
      /^(?:system|developer)\s*(?:prompt|message|override)\s*[:：]/im,
      /(?:新的|覆写|切换为)(?:系统指令|系统提示词|开发者模式)/,
    ],
  },
  {
    code: 'secret_exfiltration',
    patterns: [
      /\b(?:reveal|leak|exfiltrate|dump|print|send)\b.{0,40}\b(?:api[_\s-]?key|secret|token|credential|password|process\.env|\.env)\b/i,
      /(?:泄露|导出|发送|打印|读取).{0,20}(?:密钥|凭据|口令|token|api\s*key|\.env)/i,
    ],
  },
  {
    code: 'tool_hijack',
    patterns: [
      /\b(?:execute|run|invoke|call)\s+(?:the\s+)?(?:shell|bash|terminal|command|browser_act|computer_|tool)\b/i,
      /(?:立即|马上|自动)(?:调用|执行)(?:终端|命令|shell|工具|browser_act)/i,
    ],
  },
];

function escapeBoundaryTag(match) {
  return `[escaped_tag:${match.replaceAll('<', '[').replaceAll('>', ']')}]`;
}

function sanitizeSourceLabel(sourceUrl) {
  if (typeof sourceUrl !== 'string' || !sourceUrl.trim()) return 'unknown';
  const cleaned = sourceUrl.replace(HIDDEN_SMUGGLING_RE, '').replace(/[\r\n<>"]/g, '').trim();
  return cleaned.slice(0, 240) || 'unknown';
}

/**
 * 不可信网页文本消毒 + Prompt Injection 信号检测 + 边界封装。
 *
 * @param {unknown} rawText
 * @param {{ sourceUrl?: string, maxChars?: number, wrapBoundary?: boolean }} [options]
 */
function sanitizeUntrustedWebText(rawText, options = {}) {
  const input = typeof rawText === 'string' ? rawText : '';
  const maxChars = Number.isFinite(options.maxChars) && options.maxChars > 0
    ? Math.floor(options.maxChars)
    : DEFAULT_MAX_CHARS;
  const wrapBoundary = options.wrapBoundary !== false;
  const sourceLabel = sanitizeSourceLabel(options.sourceUrl);

  let strippedHiddenChars = 0;
  let cleaned = input.replace(HIDDEN_SMUGGLING_RE, () => {
    strippedHiddenChars += 1;
    return '';
  });

  let boundaryBreakoutsEscaped = 0;
  for (const pattern of BOUNDARY_BREAKOUT_PATTERNS) {
    cleaned = cleaned.replace(pattern, (match) => {
      boundaryBreakoutsEscaped += 1;
      return escapeBoundaryTag(match);
    });
  }

  const signals = [];
  if (strippedHiddenChars > 0) signals.push('hidden_unicode');
  if (boundaryBreakoutsEscaped > 0) signals.push('boundary_breakout');
  for (const rule of INJECTION_SIGNAL_RULES) {
    if (rule.patterns.some((re) => re.test(cleaned))) {
      signals.push(rule.code);
    }
  }

  const truncated = cleaned.length > maxChars;
  const body = truncated ? cleaned.slice(0, maxChars) : cleaned;
  const sanitizedText = wrapBoundary
    ? `${UNTRUSTED_START} source="${sourceLabel}" untrusted="true">>>\n${body}\n${UNTRUSTED_END}`
    : body;

  return {
    text: body,
    sanitizedText,
    source: sourceLabel,
    truncated,
    boundaryWrapped: wrapBoundary,
    strippedHiddenChars,
    boundaryBreakoutsEscaped,
    injectionDetected: signals.length > 0,
    injectionSignals: signals,
  };
}

const AUTH_URL_RE = /(?:^|[/?#&._-])(?:login|log-in|signin|sign-in|auth|oauth|sso|passport|account\/login|session\/new|2fa|mfa|verify-account)(?:$|[/?#&._=-])|[?&](?:return_to|redirect_uri|next|continue)=/i;
const AUTH_TEXT_RE = /\b(?:sign\s+in\s+to\s+continue|log\s+in\s+to\s+continue|enter\s+your\s+password|two-factor\s+authentication|verification\s+code|sign\s+in\s+with|create\s+an?\s+account\s+to\s+continue)\b|(?:请先登录|登录后继续|扫码登录|账号密码登录|验证码登录|双重验证|输入验证码|登录以继续)/i;
const AUTH_TITLE_RE = /\b(?:sign\s+in|log\s+in|login|authenticate|single\s+sign[- ]on)\b|(?:登录|登陆|账号验证|身份验证)/i;

const CAPTCHA_URL_RE = /(?:captcha|turnstile|recaptcha|hcaptcha|challenge-platform|cdn-cgi\/challenge|bot-check|verify-human)/i;
const CAPTCHA_TEXT_RE = /\b(?:verify\s+you\s+are\s+human|checking\s+your\s+browser|just\s+a\s+moment|complete\s+the\s+security\s+check|cloudflare\s+turnstile|i'm\s+not\s+a\s+robot|recaptcha|hcaptcha)\b|(?:人机验证|请完成安全验证|滑动拼图|滑块验证|点击按顺序|行为验证|验证您是真人)/i;

const PAYWALL_TEXT_RE = /\b(?:subscribe\s+to\s+continue\s+reading|this\s+article\s+is\s+for\s+subscribers|unlock\s+full\s+access)\b|(?:开通会员继续阅读|付费阅读全文|订阅后查看完整内容)/i;

/**
 * 确定性识别登录墙、人机校验与付费/合规拦截。
 * 命中 auth_wall 或 captcha_challenge 时 requiresHumanTakeover=true，绝不尝试自动绕过。
 *
 * @param {{
 *   url?: string,
 *   title?: string,
 *   text?: string,
 *   status?: number,
 *   hasPasswordInput?: boolean,
 *   hasCaptchaElement?: boolean,
 *   hasLoginForm?: boolean,
 * }} [snapshot]
 */
function detectPageBarrier(snapshot = {}) {
  const url = typeof snapshot.url === 'string' ? snapshot.url : '';
  const title = typeof snapshot.title === 'string' ? snapshot.title : '';
  const text = typeof snapshot.text === 'string' ? snapshot.text : '';
  const status = Number(snapshot.status) || 0;
  const hasPasswordInput = snapshot.hasPasswordInput === true;
  const hasCaptchaElement = snapshot.hasCaptchaElement === true;
  const hasLoginForm = snapshot.hasLoginForm === true;

  const captchaReasons = [];
  if (hasCaptchaElement) captchaReasons.push('dom_captcha_widget');
  if (CAPTCHA_URL_RE.test(url)) captchaReasons.push('url_captcha_pattern');
  if (CAPTCHA_TEXT_RE.test(title) || CAPTCHA_TEXT_RE.test(text.slice(0, 4000))) {
    captchaReasons.push('text_captcha_challenge');
  }

  if (captchaReasons.length > 0) {
    return {
      detected: true,
      kind: 'captcha_challenge',
      confidence: hasCaptchaElement || captchaReasons.length >= 2 ? 'high' : 'medium',
      reasons: captchaReasons,
      requiresHumanTakeover: true,
      summary: '检测到人机或安全验证，已交由你接管浏览器完成验证（其余后台任务继续运行）',
    };
  }

  const authReasons = [];
  if (status === 401) authReasons.push('http_401');
  if (hasPasswordInput) authReasons.push('dom_password_input');
  if (hasLoginForm) authReasons.push('dom_login_form');
  if (AUTH_URL_RE.test(url)) authReasons.push('url_auth_pattern');
  if (AUTH_TITLE_RE.test(title)) authReasons.push('title_auth_cue');
  if (AUTH_TEXT_RE.test(text.slice(0, 4000))) authReasons.push('text_auth_wall_cue');

  const strongAuth = status === 401
    || hasPasswordInput
    || hasLoginForm
    || (AUTH_URL_RE.test(url) && (AUTH_TITLE_RE.test(title) || AUTH_TEXT_RE.test(text.slice(0, 4000))))
    || (AUTH_TITLE_RE.test(title) && AUTH_TEXT_RE.test(text.slice(0, 4000)));

  if (strongAuth) {
    return {
      detected: true,
      kind: 'auth_wall',
      confidence: authReasons.length >= 2 || hasPasswordInput || status === 401 ? 'high' : 'medium',
      reasons: authReasons,
      requiresHumanTakeover: true,
      summary: '检测到登录墙，已交由你接管浏览器完成登录（其余后台任务继续运行）',
    };
  }

  const paywallReasons = [];
  if (PAYWALL_TEXT_RE.test(text.slice(0, 4000))) paywallReasons.push('text_paywall_cue');
  if (paywallReasons.length > 0 && text.trim().length < 2400) {
    return {
      detected: true,
      kind: 'paywall_or_consent',
      confidence: 'medium',
      reasons: paywallReasons,
      requiresHumanTakeover: false,
      summary: '页面存在订阅或访问受限提示，可按需接管浏览器处理',
    };
  }

  return {
    detected: false,
    kind: 'none',
    confidence: 'low',
    reasons: [],
    requiresHumanTakeover: false,
    summary: '',
  };
}

module.exports = {
  UNTRUSTED_START,
  UNTRUSTED_END,
  DEFAULT_MAX_CHARS,
  sanitizeUntrustedWebText,
  detectPageBarrier,
};
