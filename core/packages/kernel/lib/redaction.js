'use strict';

const SENSITIVE_VALUE = '[REDACTED]';
const SENSITIVE_KEY = /(?:^|[_-])(?:authorization|x-api-key|api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|passwd|secret|secret[_-]?access[_-]?key|private[_-]?key)$/i;
// W7-06 — 驼峰复合键（openaiApiKey/githubToken/dbPassword/clientSecret/...）。
// 只认「凭据语义后缀」的复合形态：单独 `Token` 结尾（ackToken=审批 token，功能字段，
// 不是凭据）刻意不纳入；`ContextToken`/`remoteComputeToken` 保留原特判。
const CAMEL_CASE_SENSITIVE_KEY = /^[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)*(?:ApiKey|AccessToken|RefreshToken|Password|Passwd|SecretKey|SecretAccessKey|PrivateKey|Secret)$/i;
// 裸 `...Token` 只收编已知凭据语义前缀（github/auth/jwt/session/bearer/api），
// 不碰 ackToken（审批功能字段）/tokenCount 等非凭据字段。
const CREDENTIAL_BARE_TOKEN_KEY = /^(?:github|gitlab|google|auth|jwt|session|bearer|api|access|refresh|provider|remoteCompute)Token$/i;
const LEGACY_CAMEL_KEYS = /^(?:contextToken|remoteComputeToken)$/i;
const CREDENTIAL_NAME = String.raw`(?:remoteComputeToken|contextToken|(?:[A-Za-z][A-Za-z0-9]*[_-])*(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|password|passwd|secret(?:[_-]?access[_-]?key)?|private[_-]?key))`;
// W7-06 — 自由文本里的驼峰复合键名（openaiApiKey = "..."）
const CAMEL_CREDENTIAL_NAME = String.raw`(?:[a-z][a-z0-9]*)(?:[A-Z][a-z0-9]*)*(?:ApiKey|AccessToken|RefreshToken|Password|Passwd|SecretKey|SecretAccessKey|PrivateKey|Secret)`;

function isSensitiveKey(key) {
  return SENSITIVE_KEY.test(key) || LEGACY_CAMEL_KEYS.test(key) || CREDENTIAL_BARE_TOKEN_KEY.test(key) || CAMEL_CASE_SENSITIVE_KEY.test(key);
}

function redactSensitiveText(input) {
  return String(input || '')
    // W7-06 — PEM 私钥/证书整块（多行 body 不得残留）
    .replace(/-----BEGIN (?:[A-Z ]+PRIVATE KEY|CERTIFICATE)-----[\s\S]*?-----END (?:[A-Z ]+PRIVATE KEY|CERTIFICATE)-----/g, SENSITIVE_VALUE)
    // W7-06 — JWT 三段式（header 恒 eyJ）
    .replace(/\beyJ[A-Za-z0-9_-]{6,}\.eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g, SENSITIVE_VALUE)
    // W7-06 — URL userinfo 口令（mongodb://user:pass@host）
    .replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):[^@/\s]+@/gi, `$1$2:${SENSITIVE_VALUE}@`)
    .replace(
      /(\b(?:authorization|x-api-key)\b\s*[:=]\s*)(?:bearer\s+)?[^\s"',}]+/gi,
      `$1${SENSITIVE_VALUE}`,
    )
    .replace(
      new RegExp(`((?:["']?)\\b${CREDENTIAL_NAME}\\b(?:["']?)\\s*[:=]\\s*)(?:"[^"]*"|'[^']*'|[^\\s,;}]+)`, 'gi'),
      `$1${SENSITIVE_VALUE}`,
    )
    // W7-06 — 驼峰复合键文本：openaiApiKey = "..."
    .replace(
      new RegExp(`((?:["']?)\\b${CAMEL_CREDENTIAL_NAME}\\b(?:["']?)\\s*[:=]\\s*)(?:"[^"]*"|'[^']*'|[^\\s,;}]+)`, 'g'),
      `$1${SENSITIVE_VALUE}`,
    )
    .replace(
      /([?&](?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|secret)=)[^&#\s]+/gi,
      `$1${SENSITIVE_VALUE}`,
    )
    .replace(
      /\b(?:sk-[A-Za-z0-9_-]{20,}|sk_live_[A-Za-z0-9]{16,}|rk_live_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[A-Z0-9]{16}|AIza[0-9A-Za-z_-]{20,})\b/g,
      SENSITIVE_VALUE,
    );
}

function redactSensitiveValue(value, ancestors = new WeakSet()) {
  if (typeof value === 'string') return redactSensitiveText(value);
  if (value == null || typeof value !== 'object') return value;
  if (ancestors.has(value)) return '[Circular]';

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => redactSensitiveValue(item, ancestors));
    }
    const output = {};
    for (const [key, child] of Object.entries(value)) {
      output[key] = isSensitiveKey(key)
        ? SENSITIVE_VALUE
        : redactSensitiveValue(child, ancestors);
    }
    return output;
  } finally {
    ancestors.delete(value);
  }
}

// BLOCK-448：内部主键/任务标识的公开投影脱敏。
// 与 P6 验收断言（`g0-rs-p6-recovery-electron-driver.cjs` 的 `rawInternalId`）同源规则：
// 用户可见文本里出现 `job_…` / `p_…` / `rev_…` 等内部 ID 即视为公开投影不干净。
// 典型来源：`ContinueAnalysisMenu` 生成的指令文本带 jobId（发给 Agent 是必需的），
// 该文本再作为 `intent.requestedOutcome` 存进 change set 并被回显到版本面板。
const INTERNAL_ID = /\b(?:p|job|tj|rev|cs|conv|sel|wfg)_[A-Za-z0-9._-]{6,}\b/g;
const INTERNAL_ID_VALUE = '[内部标识]';

function redactInternalIds(input) {
  return String(input || '').replace(INTERNAL_ID, INTERNAL_ID_VALUE);
}

module.exports = {
  redactSensitiveText,
  redactSensitiveValue,
  redactInternalIds,
  SENSITIVE_VALUE,
  INTERNAL_ID_VALUE,
};
