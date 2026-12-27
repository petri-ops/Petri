import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '..');
const CSS_PATH = path.join(ROOT, 'frontend/src/components/copilot/ChatCraft.module.css');
const WRAPPER_PATH = path.join(ROOT, 'frontend/src/components/copilot/copilotMarkdown.tsx');

function readIfExists(filePath) {
  return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('ChatCraft.module.css exists and is imported by host copilotMarkdown wrapper', () => {
  assert.ok(fs.existsSync(CSS_PATH), 'ChatCraft.module.css must exist');
  const wrapper = readIfExists(WRAPPER_PATH);
  assert.ok(wrapper, 'copilotMarkdown.tsx must exist');
  assert.match(wrapper, /import\s+(?:\w+\s+from\s+)?['"]\.\/ChatCraft\.module\.css['"]/);
});

test('cp-file-ref renders inline chip with ::before mask-image file-type icons', () => {
  const css = readIfExists(CSS_PATH);
  assert.ok(css, 'ChatCraft.module.css must exist');
  const stripped = stripComments(css);

  assert.match(stripped, /:global\(\.cp-md\s+a\.cp-file-ref\)\s*\{[^}]*display:\s*inline-flex/s);
  assert.match(stripped, /:global\(\.cp-md\s+a\.cp-file-ref\)::before\s*\{[^}]*mask-image:\s*url\("data:image\/svg\+xml,/s);
  assert.match(stripped, /-webkit-mask-image:\s*url\("data:image\/svg\+xml,/);

  // Per-file-type semantic token colors (theme-aware, zero raw hex / accent).
  for (const token of [
    'var(--petri-teal)',
    'var(--petri-info)',
    'var(--petri-status-info)',
    'var(--petri-status-warning-fg)',
    'var(--petri-status-loading)',
    'var(--petri-status-success-fg)',
    'var(--petri-status-error-fg)',
    'var(--petri-teal-dark)',
    'var(--petri-teal-bright)',
  ]) {
    assert.ok(stripped.includes(token), `expected semantic icon color token ${token}`);
  }

  // Distinct categories covering direct suffixes and #L line-anchor fragments.
  const requiredPatterns = [
    /\[data-reference-kind='artifact'\]/i,
    /\[href\$='\.md'\s+i\]/,
    /\[href\*='\.md#'\s+i\]/,
    /\[href\$='\.mdx'\s+i\]/,
    /\[href\$='\.txt'\s+i\]/,
    /\[href\$='\.ts'\s+i\]/,
    /\[href\$='\.tsx'\s+i\]/,
    /\[href\$='\.js'\s+i\]/,
    /\[href\$='\.jsx'\s+i\]/,
    /\[href\$='\.mjs'\s+i\]/,
    /\[href\$='\.py'\s+i\]/,
    /\[href\$='\.html'\s+i\]/,
    /\[href\$='\.css'\s+i\]/,
    /\[href\$='\.sql'\s+i\]/,
    /\[href\$='\.go'\s+i\]/,
    /\[href\$='\.rs'\s+i\]/,
    /\[href\$='\.json'\s+i\]/,
    /\[href\$='\.yml'\s+i\]/,
    /\[href\$='\.yaml'\s+i\]/,
    /\[href\$='\.toml'\s+i\]/,
    /\[href\$='\.csv'\s+i\]/,
    /\[href\$='\.tsv'\s+i\]/,
    /\[href\$='\.xlsx'\s+i\]/,
    /\[href\$='\.parquet'\s+i\]/,
    /\[href\$='\.png'\s+i\]/,
    /\[href\$='\.jpg'\s+i\]/,
    /\[href\$='\.svg'\s+i\]/,
    /\[href\$='\.webp'\s+i\]/,
    /\[href\$='\.excalidraw'\s+i\]/,
    /\[href\$='\.pdf'\s+i\]/,
    /\[href\$='\.sh'\s+i\]/,
    /\[href\$='\.bash'\s+i\]/,
    /\[href\$='\.zsh'\s+i\]/,
    /\[href\$='\/'\]/,
  ];
  for (const pat of requiredPatterns) {
    assert.match(stripped, pat, `missing file-type selector matching ${pat}`);
  }
});

test('ChatCraft.module.css obeys Petri token, color, motion, and z-index ratchets', () => {
  const css = readIfExists(CSS_PATH);
  assert.ok(css, 'ChatCraft.module.css must exist');
  const stripped = stripComments(css);

  assert.doesNotMatch(stripped, /var\(--petri-font-size-(?:xs|sm)\)/);
  assert.doesNotMatch(stripped, /var\(--petri-accent\)/);
  assert.doesNotMatch(stripped, /font-size:\s*\d+(?:\.\d+)?px/);
  assert.doesNotMatch(stripped, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(stripped, /rgba?\s*\(/i);
  assert.doesNotMatch(stripped, /transition\s*:\s*all\b/i);
  assert.doesNotMatch(stripped, /z-index\s*:\s*-?\d+/i);
  assert.doesNotMatch(stripped, /button|btn/i);

  // Dark overrides must use dual html[data-theme='dark'], [data-theme='dark'] selectors.
  const darkLines = stripped.match(/:global\([^)]*\[data-theme='dark'\][^)]*\)/g) ?? [];
  assert.ok(darkLines.length >= 2, 'expected dual dark-mode overrides');
  assert.ok(
    darkLines.some((s) => s.includes("html[data-theme='dark']")),
    'dark-mode overrides must include html[data-theme=\'dark\']',
  );
});

test('ChatCraft.module.css polishes center chat typography, code blocks, tables, and composer focus', () => {
  const css = readIfExists(CSS_PATH);
  assert.ok(css, 'ChatCraft.module.css must exist');
  const stripped = stripComments(css);

  assert.match(stripped, /:global\(\.sc-msg-assistant\s+\.sc-msg-body\)/);
  assert.match(stripped, /:global\(\.cp-md\s+\.cp-h\)/);
  assert.match(stripped, /:global\(\.cp-md\s+\.cp-inline-code\)/);
  assert.match(stripped, /:global\(\.cp-md\s+\.cp-table td code\.cp-inline-code\)\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(stripped, /:global\(\.cp-md\s+\.cp-table td\)\s*\{[^}]*word-break:\s*normal/s);
  assert.match(stripped, /data-path-capsule='true'/);
  assert.match(stripped, /data-expanded='true'/);
  assert.match(stripped, /:global\(\.cp-md\s+\.cp-code-block\)/);
  assert.match(stripped, /:global\(\.cp-md\s+\.cp-code-block\.cp-code-block-plain\)/);
  assert.match(stripped, /:global\(\.cp-md\s+\.cp-table-scroll\)/);
  assert.match(stripped, /:global\(\.sc-msg-user\s+\.sc-msg-body\)/);
  assert.match(stripped, /:global\(\.sc-composer:focus-within\)/);
});

test('UI-826 upgrades chat file refs to borderless blue icon links, distinct language glyphs, external arrows, and full-width floating tables', () => {
  const css = readIfExists(CSS_PATH);
  assert.ok(css, 'ChatCraft.module.css must exist');
  const stripped = stripComments(css);

  // Borderless blue file-reference links (matching UI-825 & chat screenshot).
  const fileRefBlock = stripped.match(/:global\(\.cp-md\s+a\.cp-file-ref\)\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(fileRefBlock, /color:\s*var\(--petri-code-function\)/);
  assert.match(fileRefBlock, /border:\s*0\b/);
  assert.match(fileRefBlock, /background:\s*transparent\b/);

  // Distinct icon rules for .tsx, .jsx, .ts, .js/.mjs/.cjs, .md/.mdx, and .css/.scss/.less.
  assert.match(stripped, /:global\(\.cp-md\s+a\.cp-file-ref:is\([^)]*\.tsx'[^)]*\)\)::before/s);
  assert.match(stripped, /:global\(\.cp-md\s+a\.cp-file-ref:is\([^)]*\.jsx'[^)]*\)\)::before/s);
  assert.match(stripped, /:global\(\.cp-md\s+a\.cp-file-ref:is\([^)]*\.ts'[^)]*\)\)::before/s);
  assert.match(stripped, /:global\(\.cp-md\s+a\.cp-file-ref:is\([^)]*\.js'[^)]*\.mjs'[^)]*\.cjs'[^)]*\)\)::before/s);
  assert.match(stripped, /:global\(\.cp-md\s+a\.cp-file-ref:is\([^)]*\.md'[^)]*\.mdx'[^)]*\)\)::before/s);
  assert.match(stripped, /:global\(\.cp-md\s+a\.cp-file-ref:is\([^)]*\.css'[^)]*\.scss'[^)]*\.less'[^)]*\)\)::before/s);

  // External link arrow + GitHub mark.
  assert.match(stripped, /\[href\^='https:\/\/'\][^{]*::after/);
  assert.match(stripped, /github\.com[^{]*::before/);

  // Floating table tools + full-width display: table override.
  assert.match(stripped, /:global\(\.cp-md\s+\.cp-table-tools\)\s*\{[^}]*position:\s*absolute/s);
  assert.match(stripped, /:global\(\.cp-md\s+\.cp-table\)\s*\{[^}]*display:\s*table/s);
});

test('copilot-ui-repo.pin.json remains untouched (zero cross-repo freeze-hash mutation)', () => {
  const diff = execFileSync('git', ['diff', '--', 'copilot-ui-repo.pin.json'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.equal(diff.trim(), '', 'copilot-ui-repo.pin.json must not be modified');
});
