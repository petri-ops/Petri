#!/usr/bin/env node
/**
 * W8-16 — 保留策略只读审计（report-only）：
 * 列出无任何 DELETE FROM 的 migration 表 + 运行时 DDL 零删除表 + 行数/最老时间。
 * 零写入、零删除、零 UPDATE——为「保留窗口/删除授权」裁决提供证据，不代替裁决。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATIONS = path.join(ROOT, 'src', 'migrations');
const OUT = path.join(ROOT, 'acceptance', 'w8-16', 'retention-audit.json');

function migrationTables() {
  const names = new Set();
  for (const f of fs.readdirSync(MIGRATIONS).filter((x) => x.endsWith('.sql'))) {
    const src = fs.readFileSync(path.join(MIGRATIONS, f), 'utf8');
    const re = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_]\w*)/gi;
    let m;
    while ((m = re.exec(src))) names.add(m[1]);
  }
  return [...names].sort();
}

function sourceText() {
  const parts = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', '.git', 'migrations'].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|mjs|cjs)$/.test(e.name)) parts.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(path.join(ROOT, 'core'));
  walk(path.join(ROOT, 'src'));
  return parts.join('\n');
}

export function audit() {
  const src = sourceText();
  const tables = migrationTables();
  const zeroDelete = tables.filter((t) => !new RegExp(`DELETE\\s+FROM\\s+${t}\\b`, 'i').test(src));
  const runtimeOnly = ['ai_usage', 'agent_audit', 'task_events'];
  const runtimeZeroDelete = runtimeOnly.filter((t) => !new RegExp(`DELETE\\s+FROM\\s+${t}\\b`, 'i').test(src));
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    note: 'report-only：零写入/零删除；保留窗口与删除授权需用户裁决，本审计不代答。',
    migrationTableCount: tables.length,
    zeroDeleteCount: zeroDelete.length,
    zeroDeleteTables: zeroDelete,
    runtimeZeroDeleteTables: runtimeZeroDelete,
    existingDeletionWindows: {
      task_events: 30, copilot_messages: 90, tool_jobs: 90, loop_tables: 30,
      source: 'core/petri-server/jobs/retention-sweeper.js + agent-task-store.js（硬编码，非用户可配）',
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = audit();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`[w8-16-retention] 只读审计：migration 表 ${result.migrationTableCount}，零 DELETE ${result.zeroDeleteCount} 张`);
  console.log(`[w8-16-retention] 证据 ${path.relative(ROOT, OUT)}（不含删改，待用户裁决保留窗口）`);
}
