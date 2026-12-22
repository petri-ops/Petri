/**
 * 技能引用完整性与治理契约守护（HK-01 / G6 门禁）。
 *
 * 防止仓内重构、脚本退役或文档归档后 `.agents/skills/` 再次出现：
 *  1) 不存在的 `npm run <script>`；
 *  2) 不存在的反引号仓库文件路径；
 *  3) 已迁移/退役的旧路径字面量（如 `host/server`、`petri-logo-concepts_assets`）；
 *  4) `.claude/skills` / `.codebuddy/skills` 符号链接发现桥漂移；
 *  5) 已废除的强制 Jev / 旧 Q-MATRIX 模板 / 缺少轻重变更分级回写。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SKILLS_DIR = path.join(ROOT, '.agents', 'skills');

function walkMarkdown(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkMarkdown(full, out);
    else if (entry.name.endsWith('.md')) out.push(full);
  }
  return out;
}

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');
const read = (r) => fs.readFileSync(path.join(ROOT, r), 'utf8');

const MD_FILES = walkMarkdown(SKILLS_DIR);
const PKG_SCRIPTS = new Set(Object.keys(JSON.parse(read('package.json')).scripts || {}));

const REPO_PATH_RE = /`((?:docs|scripts|test|server|src|libs|vendor|frontend\/src)\/[a-zA-Z0-9_./-]+\.(?:md|mjs|cjs|js|ts|tsx|json|sql|sh|ps1))`/g;
const NPM_RUN_RE = /npm run ([a-zA-Z0-9:_-]+)/g;

const FORBIDDEN_LITERALS = [
  'host/server',
  'host' + '/packages',
  'core/petri-server',
  'core/shared-backend',
  'petri-logo-concepts_assets',
  'auto-sync-remote.sh',
  'auto-sync-mac-setup.sh',
  'decision:report',
];

test('skills 引用的 npm run 脚本均在 package.json 存在', () => {
  const missing = [];
  for (const file of MD_FILES) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(NPM_RUN_RE)) {
      const name = m[1];
      if (!PKG_SCRIPTS.has(name)) missing.push(`${rel(file)} -> npm run ${name}`);
    }
  }
  assert.deepEqual(missing, [], `存在失效 npm script 引用:\n${missing.join('\n')}`);
});

test('skills 反引号引用的仓库文件路径均存在', () => {
  const missing = [];
  for (const file of MD_FILES) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(REPO_PATH_RE)) {
      const target = m[1];
      if (target.includes('<') || target.includes('*') || target.includes('YYYY')) continue;
      if (!fs.existsSync(path.join(ROOT, target))) {
        missing.push(`${rel(file)} -> ${target}`);
      }
    }
  }
  assert.deepEqual(missing, [], `存在失效仓库路径引用:\n${missing.join('\n')}`);
});

test('skills 不含已迁移或退役的旧路径字面量', () => {
  const hits = [];
  for (const file of MD_FILES) {
    const text = fs.readFileSync(file, 'utf8');
    for (const lit of FORBIDDEN_LITERALS) {
      if (text.includes(lit)) hits.push(`${rel(file)} -> ${lit}`);
    }
  }
  assert.deepEqual(hits, [], `残留旧路径或退役引用:\n${hits.join('\n')}`);
});

test('.claude/skills 与 .codebuddy/skills 发现桥与 .agents/skills 双向一致', () => {
  const expected = fs
    .readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();

  for (const bridgeRel of ['.claude/skills', '.codebuddy/skills']) {
    const bridgeDir = path.join(ROOT, bridgeRel);
    const entries = fs.readdirSync(bridgeDir).sort();
    assert.deepEqual(entries, expected, `${bridgeRel} 条目与 .agents/skills 不一致`);
    for (const name of entries) {
      const linkPath = path.join(bridgeDir, name);
      const stat = fs.lstatSync(linkPath);
      assert.ok(stat.isSymbolicLink(), `${bridgeRel}/${name} 必须为符号链接`);
      assert.equal(
        fs.readlinkSync(linkPath),
        `../../.agents/skills/${name}`,
        `${bridgeRel}/${name} 目标必须是相对路径 ../../.agents/skills/${name}`,
      );
      assert.ok(fs.existsSync(path.join(linkPath, 'SKILL.md')), `${bridgeRel}/${name}/SKILL.md 可达`);
    }
  }
});

test('决策建议器改为按需可选且收口清单具备轻重分级', () => {
  const devTools = read('.agents/skills/petri-dev-infra/references/DEV-DECISION-TOOLS.md');
  assert.match(devTools, /按需可选|opt-in/, 'DEV-DECISION-TOOLS 必须声明按需可选/opt-in');
  assert.ok(!devTools.includes('到点即跑'), 'DEV-DECISION-TOOLS 不得再强制到点即跑');

  const brief = read('.agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md');
  assert.ok(!brief.includes('Q-MATRIX'), 'NEXT-STEP-BRIEF 不得再绑定已收官的 Q-MATRIX');
  assert.ok(!brief.includes('P4-REM'), 'NEXT-STEP-BRIEF 不得再残留旧 Q 波次代号');

  const checklist = read('.agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md');
  assert.match(checklist, /变更分级/, 'STAGE-CLOSEOUT-CHECKLIST 必须包含变更分级');
  assert.match(checklist, /轻量改动/, 'STAGE-CLOSEOUT-CHECKLIST 必须定义轻量改动豁免规则');

  const handoff = read('.agents/skills/petri-project-governance/references/NEXT-PHASE-PROMPT-HANDOFF.md');
  assert.ok(!handoff.includes('next-work-blueprint-2026-11-16.md'), 'NEXT-PHASE-PROMPT-HANDOFF 不得再列已归档蓝图作为输入');
});
