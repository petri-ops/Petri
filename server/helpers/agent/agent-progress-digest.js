'use strict';

/**
 * helpers/agent-progress-digest.js — 中断前执行进度摘要（从 task_events 重建，保尾部）。
 *
 * S-07（2026-12-19）：由 routes/ai-agent/resume.js 抽出——helpers 不再反向 require routes；
 * routes/ai-agent/resume.js 原样 re-export（旧导出面不变），helpers/agent-fallback.js 直引本模块。
 */

const DIGEST_MAX_LINES = 40;
const DIGEST_LINE_CHARS = 220;

function clip(text, max = DIGEST_LINE_CHARS) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  return raw.length > max ? `${raw.slice(0, max)}…` : raw;
}

/** 从 task_events 重建中断前执行进度摘要（工具调用 + 结果，保尾部）。 */
function buildProgressDigest(events) {
  const lines = [];
  for (const ev of events || []) {
    const p = (ev && ev.payload) || {};
    if (ev.eventType === 'tool_call') {
      lines.push(`· 第${p.iteration || '?'}轮 调用 ${p.name}(${clip(JSON.stringify(p.args || {}))})`);
    } else if (ev.eventType === 'tool_result') {
      lines.push(`· 第${p.iteration || '?'}轮 结果 ${p.name}: ${clip(p.summary || 'ok')}`);
    } else if (ev.eventType === 'agent_progress' && p.content) {
      lines.push(`· 进度: ${clip(p.content)}`);
    }
  }
  return lines.slice(-DIGEST_MAX_LINES).join('\n');
}

module.exports = { buildProgressDigest, clip, DIGEST_MAX_LINES, DIGEST_LINE_CHARS };
