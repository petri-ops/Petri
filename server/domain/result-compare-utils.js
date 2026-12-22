// result-compare helpers — extracted from result-compare-service.js (2026-12-22 LARGE-FILE-OPT)
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { isPathContained } = require('./project-run-layout');
const { stableStringify } = require('../../vendor/kernel/lib/canonical-json.js');

const RESULT_COMPARE_SERVICE_VERSION = 1;
const ZERO_OID = '0'.repeat(40);
const MAX_PATCH_CHARS = 200000;
const MAX_JSON_FIELDS = 500;
const MAX_TABLE_BYTES = 4 * 1024 * 1024;
const MAX_TABLE_SAMPLE_ROWS = 20;
const PUBLIC_INTERNAL_ID = /^(?:rev|cs|tj|sel|conv|p)_[a-z0-9_-]{6,}$/i;
const PUBLIC_INTERNAL_ID_EMBEDDED = /\b(?:rev|cs|tj|sel|conv|p)_[a-z0-9_-]{6,}\b/gi;
const PUBLIC_SENSITIVE_FIELD = /(?:api.?key|access.?token|secret|password|credential|private.?key)/i;

class ResultCompareError extends Error {
  constructor(code, message, detail = null) {
    super(message);
    this.name = 'ResultCompareError';
    this.code = code;
    this.detail = detail;
  }
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
}

function stableJson(value) {
  return `${JSON.stringify(JSON.parse(stableStringify(value)), null, 2)}\n`;
}

function projectGitPath(relativePath, gitPathPrefix = '') {
  const prefix = String(gitPathPrefix || '').replace(/^\/+|\/+$/g, '');
  return prefix ? path.posix.join(prefix, relativePath) : relativePath;
}

function boundedText(value, limit = 2000) {
  const text = String(value == null ? '' : value);
  return text.length <= limit ? text : `${text.slice(0, limit)}…`;
}

function publicComparisonValue(value, field = '') {
  if (PUBLIC_SENSITIVE_FIELD.test(field)) return '[redacted]';
  if (typeof value === 'string') {
    if (path.isAbsolute(value)) return '[project file]';
    if (PUBLIC_INTERNAL_ID.test(value)) return '[internal reference]';
    return value.replace(PUBLIC_INTERNAL_ID_EMBEDDED, '[internal reference]');
  }
  if (Array.isArray(value)) return value.map((item) => publicComparisonValue(item, field));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .map(([key, child]) => [key, publicComparisonValue(child, key)]));
  }
  return value;
}

function redactWindowsCoordinates(value) {
  let output = '';
  let index = 0;
  while (index < value.length) {
    const code = value.charCodeAt(index);
    const startsCoordinate = ((code >= 65 && code <= 90) || (code >= 97 && code <= 122))
      && value[index + 1] === ':' && value.charCodeAt(index + 2) === 92;
    if (!startsCoordinate) {
      output += value[index];
      index += 1;
      continue;
    }
    const quote = index > 0 && (value[index - 1] === '"' || value[index - 1] === "'")
      ? value[index - 1]
      : null;
    let end = index + 3;
    while (end < value.length) {
      const character = value[end];
      if (character === '\r' || character === '\n'
          || (quote ? character === quote : /\s|["'`<>]/.test(character))) break;
      end += 1;
    }
    output += '[project file]';
    index = end;
  }
  return output;
}

function publicPatch(rawPatch) {
  return redactWindowsCoordinates(String(rawPatch || '')
    .replace(/^diff --git a\/(.+) b\/(.+)$/gm,
      (_line, before, after) => `diff ${path.posix.basename(before)} -> ${path.posix.basename(after)}`)
    .replace(/^--- (?:a\/)?(.+)$/gm, (_line, file) => `--- ${path.posix.basename(file)}`)
    .replace(/^\+\+\+ (?:b\/)?(.+)$/gm, (_line, file) => `+++ ${path.posix.basename(file)}`)
    .replace(/(["'])(?:\/Users\/|\/home\/)[^"'\r\n]*\1/g, '$1[project file]$1')
    .replace(/(?:\/Users\/|\/home\/)[^\s"'`<>]*/g, '[project file]')
    .replace(PUBLIC_INTERNAL_ID_EMBEDDED, '[internal reference]'));
}

function countPatch(patch) {
  let additions = 0;
  let deletions = 0;
  for (const line of String(patch || '').split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) additions += 1;
    if (line.startsWith('-') && !line.startsWith('---')) deletions += 1;
  }
  return { additions, deletions };
}

function flattenJson(value, prefix = '', output = {}, state = { truncated: false }) {
  if (Object.keys(output).length >= MAX_JSON_FIELDS) {
    state.truncated = true;
    return { fields: output, truncated: true };
  }
  if (Array.isArray(value)) {
    value.slice(0, 100).forEach((entry, index) => flattenJson(entry, `${prefix}[${index}]`, output, state));
    if (value.length > 100) state.truncated = true;
    return { fields: output, truncated: state.truncated };
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    if (keys.length === 0 && prefix) output[prefix] = {};
    for (const key of keys) {
      if (Object.keys(output).length >= MAX_JSON_FIELDS) { state.truncated = true; break; }
      flattenJson(value[key], prefix ? `${prefix}.${key}` : key, output, state);
    }
    return { fields: output, truncated: state.truncated };
  }
  if (prefix) output[prefix] = typeof value === 'string' ? boundedText(value, 500) : value;
  return { fields: output, truncated: state.truncated };
}

function compareJsonValues(beforeText, afterText, relativePath) {
  let before;
  let after;
  try {
    before = beforeText == null ? null : JSON.parse(beforeText);
    after = afterText == null ? null : JSON.parse(afterText);
  } catch {
    return { relativePath, status: 'unavailable', reason: 'json_parse_failed', changes: [], truncated: false };
  }
  const left = flattenJson(before);
  const right = flattenJson(after);
  const keys = [...new Set([...Object.keys(left.fields), ...Object.keys(right.fields)])].sort();
  const changes = [];
  for (const key of keys) {
    const a = left.fields[key];
    const b = right.fields[key];
    if (stableStringify(a) === stableStringify(b)) continue;
    changes.push({
      field: key,
      changeType: !(key in left.fields) ? 'added' : !(key in right.fields) ? 'removed' : 'changed',
      before: a === undefined ? null : publicComparisonValue(a, key),
      after: b === undefined ? null : publicComparisonValue(b, key),
    });
    if (changes.length >= MAX_JSON_FIELDS) break;
  }
  return {
    relativePath,
    status: 'available',
    changes,
    truncated: left.truncated || right.truncated || changes.length >= MAX_JSON_FIELDS,
  };
}

function splitDelimitedLine(line, delimiter) {
  const cells = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') { current += '"'; index += 1; continue; }
      quoted = !quoted;
      continue;
    }
    if (char === delimiter && !quoted) { cells.push(current); current = ''; continue; }
    current += char;
  }
  cells.push(current);
  return cells;
}

function readTableSummary(filePath) {
  const stat = fs.statSync(filePath);
  const truncated = stat.size > MAX_TABLE_BYTES;
  const length = Math.min(stat.size, MAX_TABLE_BYTES);
  const handle = fs.openSync(filePath, 'r');
  let raw;
  try {
    const buffer = Buffer.alloc(length);
    const read = fs.readSync(handle, buffer, 0, length, 0);
    raw = buffer.subarray(0, read).toString('utf8');
  } finally {
    fs.closeSync(handle);
  }
  if (truncated) raw = raw.slice(0, Math.max(0, raw.lastIndexOf('\n')));
  const lines = raw.split(/\r?\n/).filter((line) => line.trim() !== '');
  const delimiter = /\.tsv$/i.test(filePath)
    ? '\t'
    : ((lines[0]?.match(/\t/g) || []).length > (lines[0]?.match(/,/g) || []).length ? '\t' : ',');
  const columns = lines[0] ? splitDelimitedLine(lines[0], delimiter).map((cell) => cell.trim()) : [];
  const rows = lines.slice(1, 1 + MAX_TABLE_SAMPLE_ROWS).map((line) => splitDelimitedLine(line, delimiter));
  return {
    columns,
    rowCount: Math.max(0, lines.length - 1),
    rowCountIsLowerBound: truncated,
    sampleRows: rows,
    bytes: stat.size,
    truncated,
  };
}

function compareTables(beforePath, afterPath) {
  const before = readTableSummary(beforePath);
  const after = readTableSummary(afterPath);
  const beforeColumns = new Set(before.columns);
  const afterColumns = new Set(after.columns);
  const sampleChanges = [];
  const limit = Math.min(MAX_TABLE_SAMPLE_ROWS, Math.max(before.sampleRows.length, after.sampleRows.length));
  for (let index = 0; index < limit; index += 1) {
    const left = before.sampleRows[index] || null;
    const right = after.sampleRows[index] || null;
    if (stableStringify(left) !== stableStringify(right)) sampleChanges.push({ row: index + 1, before: left, after: right });
  }
  return {
    status: 'available',
    before: { columns: before.columns, rowCount: before.rowCount, rowCountIsLowerBound: before.rowCountIsLowerBound, bytes: before.bytes },
    after: { columns: after.columns, rowCount: after.rowCount, rowCountIsLowerBound: after.rowCountIsLowerBound, bytes: after.bytes },
    addedColumns: after.columns.filter((column) => !beforeColumns.has(column)),
    removedColumns: before.columns.filter((column) => !afterColumns.has(column)),
    sampleChanges,
    truncated: before.truncated || after.truncated,
  };
}

function resolveRevisionFile(workspaceRoot, revision) {
  const workspace = fs.realpathSync(workspaceRoot);
  const file = fs.realpathSync(path.join(workspace, revision.outputPath));
  if (!isPathContained(workspace, file)) throw new ResultCompareError('artifact_path_escape', 'Revision Artifact escaped the project.');
  const actualHash = sha256(fs.readFileSync(file));
  if (!revision.outputHash || actualHash !== revision.outputHash) {
    throw new ResultCompareError('artifact_hash_mismatch', 'Revision Artifact hash no longer matches its immutable record.');
  }
  return file;
}

function revisionParametersForComparison(revision, adapter, gitPathPrefix) {
  if (!revision?.sourceCommit || !revision.parametersRef || !revision.parametersHash) return null;
  const text = adapter.showFile({
    ref: revision.sourceCommit,
    filePath: projectGitPath(revision.parametersRef, gitPathPrefix),
  });
  if (text == null || sha256(text) !== revision.parametersHash) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}


module.exports = {
  RESULT_COMPARE_SERVICE_VERSION,
  ZERO_OID,
  MAX_PATCH_CHARS,
  MAX_JSON_FIELDS,
  MAX_TABLE_BYTES,
  MAX_TABLE_SAMPLE_ROWS,
  PUBLIC_INTERNAL_ID,
  PUBLIC_INTERNAL_ID_EMBEDDED,
  PUBLIC_SENSITIVE_FIELD,
  ResultCompareError,
  sha256,
  randomId,
  stableJson,
  projectGitPath,
  boundedText,
  publicComparisonValue,
  redactWindowsCoordinates,
  publicPatch,
  countPatch,
  flattenJson,
  compareJsonValues,
  splitDelimitedLine,
  readTableSummary,
  compareTables,
  resolveRevisionFile,
  revisionParametersForComparison
};
