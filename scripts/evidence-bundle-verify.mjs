#!/usr/bin/env node
/**
 * scripts/verify-evidence-bundle.mjs — UPG-P1-05 证据包离线校验器（无 DB/无网络/无依赖）。
 *
 * 用法：node scripts/verify-evidence-bundle.mjs <bundle.json>
 * 输出 JSON（ok/checks/issues/contentChecked/contentMissing）；不通过退出码 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { verifyEvidenceBundle } = require(path.join(ROOT, 'core/petri-server/helpers/trust/evidence-bundle.js'));

const file = process.argv[2];
if (!file) {
  console.error('用法：node scripts/verify-evidence-bundle.mjs <bundle.json>');
  process.exit(2);
}
let bundle;
try {
  bundle = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), file), 'utf8'));
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: `read_failed: ${error.message}` }));
  process.exit(2);
}
const result = verifyEvidenceBundle(bundle);
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
