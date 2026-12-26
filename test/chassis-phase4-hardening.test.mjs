import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const readText = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Phase 4 desktop-bridge ratchet is reduced to low-level bootstrap exceptions only (<= 2)', () => {
  const baseline = readJson('test/desktop-bridge-baseline.json');
  assert.ok(baseline.total <= 2, `expected desktop-bridge total <= 2, got ${baseline.total}`);
  for (const file of Object.keys(baseline.files)) {
    assert.ok(
      file === 'frontend/src/lib/env.ts' || file === 'frontend/src/lib/projectionTerminalBridge.ts',
      `unexpected direct window.petri* consumer remaining: ${file}`,
    );
  }
});

test('Phase 4 ESLint suppressions eliminate all no-unused-vars and react-hooks/refs and drop <= 45', () => {
  const suppressions = readJson('eslint-suppressions.json');
  let total = 0;
  for (const [file, rules] of Object.entries(suppressions)) {
    for (const [rule, meta] of Object.entries(rules)) {
      assert.notEqual(rule, 'no-unused-vars', `no-unused-vars suppression must be zero: ${file}`);
      assert.notEqual(rule, 'react-hooks/refs', `react-hooks/refs suppression must be zero: ${file}`);
      total += meta.count;
    }
  }
  assert.ok(total <= 45, `expected total ESLint suppressions <= 45, got ${total}`);
});

test('Phase 4 CI workflow executes scripts/test-affected.mjs with --base and --run', () => {
  const ci = readText('.github/workflows/ci.yml');
  assert.match(ci, /scripts\/test-affected\.mjs\s+--base\s+"\$BASE_REF"\s+--run/);
  assert.equal(ci.includes('test:changed 仍待 W3 清存量红后接入'), false, 'stale CI comment must be updated');
});
