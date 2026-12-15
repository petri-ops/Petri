'use strict';

/**
 * helpers/loop-orchestrator/result-cards.js — runLoop 结果卡与产物文件名提取（纯函数）。
 *
 * UPG-P0-04 从 loop-orchestrator.js 抽出（原 `_extractArtifactFiles` /
 * `_pushUniqueResultCard` / `_buildResultCardFromRunTool`），逐字保留语义：
 *   - extractArtifactFiles：从 job result_json 的 artifacts/outputs/files 提取产物文件名，
 *     过滤内部台账文件（`.tool_manifest.json` 等）；
 *   - pushUniqueResultCard：按 jobId 去重追加前端结果卡；
 *   - buildResultCardFromRunTool：run_tool 真实结果 → 结果卡投影（需要审批/失败不产卡）。
 * 零 IO、零全局状态；不反向 require loop-orchestrator.js。
 */

const path = require('node:path');

const INTERNAL_FILES = new Set([
  '.tool_manifest.json', '.params.json', '.log', '.lock',
  '__MACOSX', '.DS_Store', 'Thumbs.db',
]);

function extractArtifactFiles(parsed) {
  if (!parsed || typeof parsed !== 'object') return [];
  const out = new Set();
  const sources = [parsed.artifacts, parsed.outputs, parsed.files];
  for (const list of sources) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item) continue;
      const name = typeof item === 'string' ? item : item.name || item.filename;
      if (!name) continue;
      const base = typeof name === 'string' ? path.basename(name) : String(name);
      if (base && !INTERNAL_FILES.has(base)) out.add(base);
    }
  }
  return Array.from(out);
}

function pushUniqueResultCard(cards, card) {
  if (!card || !card.jobId) return;
  if (cards.some((item) => item.jobId === card.jobId)) return;
  cards.push(card);
}

function buildResultCardFromRunTool(result, ctx) {
  if (!result || typeof result !== 'object' || !result.toolJobId || result.needApproval) return null;
  const toolId = String(result.toolId || 'analysis');
  const payload = result.result && typeof result.result === 'object' ? result.result : {};
  const artifacts = Array.isArray(payload.artifacts)
    ? payload.artifacts.slice(0, 50).map((item) => {
        if (!item || typeof item !== 'object') return { name: String(item), type: 'file' };
        return {
          id: item.id ? String(item.id) : undefined,
          name: item.name ? String(item.name) : item.filename ? String(item.filename) : undefined,
          filename: item.filename ? String(item.filename) : item.name ? String(item.name) : undefined,
          type: item.type ? String(item.type) : 'file',
          label: item.label ? String(item.label) : item.title ? String(item.title) : undefined,
          title: item.title ? String(item.title) : item.label ? String(item.label) : undefined,
        };
      })
    : [];
  const files = Array.isArray(payload.files)
    ? payload.files.slice(0, 50).map((f) => {
        if (typeof f === 'string') return f;
        if (f && typeof f === 'object') return String(f.name || f.filename || '');
        return String(f);
      }).filter(Boolean)
    : [];
  const outputs = Array.isArray(payload.outputs)
    ? payload.outputs.slice(0, 50).map((item) => {
        if (!item || typeof item !== 'object') return { name: String(item) };
        return {
          id: item.id ? String(item.id) : undefined,
          name: item.name ? String(item.name) : undefined,
          filename: item.filename ? String(item.filename) : undefined,
          type: item.type ? String(item.type) : undefined,
          label: item.label ? String(item.label) : undefined,
        };
      })
    : [];
  return {
    jobId: String(result.toolJobId),
    toolId,
    title: `${toolId} 分析结果`,
    status: result.error || result.ok === false ? 'failed' : 'done',
    projectId: ctx && ctx.projectId ? String(ctx.projectId) : null,
    error: result.error || result.message ? String(result.message || result.error).slice(0, 1200) : undefined,
    artifacts,
    files,
    outputs,
  };
}

module.exports = { extractArtifactFiles, pushUniqueResultCard, buildResultCardFromRunTool };
