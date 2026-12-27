import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tools from '../server/agent-tools/skill-tools.js';
import { readSkillSection } from '../server/compat/skill-sections.js';
import mcp from '../server/mcp/registry/skill-tools.js';
import { listEvidenceFiles, readEvidenceBuffer, readEvidenceText } from '../scripts/asset-archive.mjs';

test('C57 索引容纳全部内置及额外条目，极长输入也保留发现提示', async () => {
  const result = await tools.tool_skill_discover({ source: 'built-in' });
  const block = tools.buildSkillsIndexBlock(result.skills);
  for (const { id } of result.skills) assert.ok(block.includes('- ' + id + '（'), id);
  const crowded = tools.buildSkillsIndexBlock(Array.from({ length: 80 }, (_, i) => ({
    id: 'example-' + i, category: 'x'.repeat(80), description: '文'.repeat(200),
  })));
  assert.ok(crowded.length <= 2200);
  assert.match(crowded, /skill_discover/);
  assert.match(crowded, /skill_get/);
  assert.equal(tools.buildSkillsIndexBlock([]), null);
});

test('C57 仅读取内置清单声明的单层章节，拦截文件和目录链接', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-c57-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const skill = { source: 'built-in', _baseDir: root, prompts: { refs: ['valid', 'link', '../outside'] } };
  const prompts = path.join(root, 'prompts');
  fs.mkdirSync(prompts);
  fs.writeFileSync(path.join(root, 'outside.md'), 'private');
  fs.writeFileSync(path.join(prompts, 'valid.md'), '字'.repeat(9000));
  fs.writeFileSync(path.join(prompts, 'hidden.md'), 'private');
  for (const ref of ['hidden', '../outside', 'valid.md', 'a\\b', '/tmp/file', '', null, 2, 'toString']) {
    assert.equal(readSkillSection(skill, ref), null);
  }
  assert.equal(readSkillSection({ ...skill, source: 'installed' }, 'valid'), null);
  const text = readSkillSection(skill, 'valid');
  assert.ok(text.length <= 8000 && text.endsWith('…[truncated]'));
  if (os.platform() === 'win32') return;
  fs.symlinkSync('../outside.md', path.join(prompts, 'link.md'));
  assert.equal(readSkillSection(skill, 'link'), null);
  fs.renameSync(prompts, path.join(root, 'other'));
  fs.symlinkSync('other', prompts);
  assert.equal(readSkillSection(skill, 'valid'), null);
});

test('C57 产品与 MCP 共用按需章节，主手册与样例离线可达', async () => {
  const id = 'ui-craft';
  const { skill } = await tools.tool_skill_get({ id });
  assert.ok(skill.prompts.refs.length >= 3);
  const api = mcp.createSkillTools({ noteRegistryIssue() {}, clearRegistryIssue() {} });
  for (const ref of skill.prompts.refs) {
    const result = await tools.tool_skill_get({ id, ref });
    assert.ok(result.ok);
    assert.ok(result.skill.prompts.system.length > 150);
    assert.ok(!skill.prompts.system.includes(result.skill.prompts.system));
    const response = await api._skillGet({ id, ref });
    assert.equal(JSON.parse(response.content[0].text).prompts.system, result.skill.prompts.system);
  }
  assert.equal((await api._skillGet({ id, ref: '../outside' })).isError, true);
  assert.equal((await tools.tool_skill_get({ id, ref: '../outside' })).ok, false);
  const visual = await tools.tool_skill_get({ id: 'visualize' });
  assert.match(visual.skill.prompts.system, /comparison/);
  const html = fs.readFileSync('resources/gen-ui/templates/comparison.html', 'utf8');
  assert.doesNotMatch(html, /https?:\/\/|fetch\(|@import|innerHTML|\bsrc=/i);
  assert.match(html, /<svg/);
  assert.match(html, /<table/);
});

function readEvidence(file) {
  return JSON.parse(readEvidenceText(file));
}

function webpSize(bytes, file) {
  assert.equal(bytes.subarray(0, 4).toString('ascii'), 'RIFF', file);
  assert.equal(bytes.subarray(8, 12).toString('ascii'), 'WEBP', file);
  const chunk = bytes.subarray(12, 16).toString('ascii');
  let width = 0;
  let height = 0;
  if (chunk === 'VP8X') {
    width = bytes.readUIntLE(24, 3) + 1;
    height = bytes.readUIntLE(27, 3) + 1;
  } else if (chunk === 'VP8L') {
    assert.equal(bytes.at(20), 0x2f, file);
    const bits = bytes.readUInt32LE(21);
    width = (bits & 0x3fff) + 1;
    height = ((bits >>> 14) & 0x3fff) + 1;
  } else if (chunk === 'VP8 ') {
    assert.equal(bytes.subarray(23, 26).toString('hex'), '9d012a', file);
    width = bytes.readUInt16LE(26) & 0x3fff;
    height = bytes.readUInt16LE(28) & 0x3fff;
  } else {
    assert.fail(`未知 WebP 块 ${chunk}: ${file}`);
  }
  assert.ok(width > 0 && height > 0, file);
  return { width, height };
}

function imageSize(file) {
  const bytes = readEvidenceBuffer(file);
  const isWebp = bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (isWebp) return webpSize(bytes, file);
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', file);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  assert.ok(width > 0 && height > 0, file);
  return { width, height };
}

test('C57 浮窗对照：既有主题、关闭与布局证据，新三种动效模式截图同尺寸', () => {
  const before = 'acceptance/ui-827-budget-browser-polish-2026-12-27';
  const old = readEvidence(before + '/measurements.json');
  assert.ok(old.assertions.budgetPopoverFitsStageAndEscCloses && old.assertions.budgetPopoverTokenizedNoHex);
  for (const mode of [old.budgetLight, old.budgetDark]) {
    assert.equal(mode.hasDialog, true);
    assert.equal(mode.overflowInsideStage, false);
  }
  for (const file of listEvidenceFiles(before).filter(name => /\.(png|webp)$/.test(name))) imageSize(file);
  const current = 'acceptance/c57-ui-craft';
  const report = readEvidence(current + '/ui-828-budget-live-darwin.json');
  const full = imageSize(current + '/full.png');
  for (const mode of ['full', 'reduced', 'system']) {
    assert.deepEqual(imageSize(current + '/' + mode + '.png'), full);
    for (const check of ['focus', 'motion', 'return']) {
      assert.ok(report.assertions.some(item => item.name === mode + '_' + check && item.pass));
    }
  }
});

test('C57 明暗配色巡检：同一输入的主题对必须齐全、可见、等宽，代码色阶保持分层', () => {
  const root = 'acceptance/ui-821-syntax-2026-12-26';
  for (const stage of ['before', 'after', 'final', 'verified']) {
    const dir = path.join(root, stage);
    const rows = readEvidence(path.join(dir, 'measurements.json'));
    if (stage === 'verified') rows.push(...readEvidence(path.join(dir, 'scripts.json')));
    const sources = new Set(rows.map(row => row.name));
    assert.equal(sources.size, stage === 'verified' ? 8 : 4);
    for (const name of sources) {
      const pair = rows.filter(row => row.name === name);
      assert.deepEqual(pair.map(row => row.theme).sort(), ['dark', 'light']);
      assert.equal(pair[0].width, pair[1].width);
      for (const row of pair) {
        assert.ok(row.visible !== false && row.width > 0 && row.height > 0);
        if (stage === 'verified') assert.ok(Object.keys(row.colors).length >= 2, name);
        imageSize(path.join(dir, path.basename(name) + '-' + row.theme + '.png'));
      }
    }
  }
  for (const theme of ['dark', 'light']) imageSize(path.join(root, 'verified', 'markdown-code-' + theme + '.png'));
});

test('比较图离屏证据：明暗两套同一尺度，缺测与全零可区分', () => {
  const modes = readEvidence('acceptance/c57-ui-craft/comparison.json');
  const get = name => modes.find(item => item.mode === name);
  for (const theme of ['light', 'dark']) {
    const view = get(theme);
    assert.ok(view.fit && view.folded && view.expanded);
    assert.deepEqual(view.positions, ['95%', '60%', '35%', '50%']);
    imageSize('acceptance/c57-ui-craft/comparison-' + theme + '.png');
  }
  assert.equal(get('missing').positions.length, 3);
  assert.match(get('missing').labels[0], /缺测/);
  assert.ok(get('empty').empty);
  assert.deepEqual(get('zero').positions, Array(4).fill('5%'));
});

test('正文截断标记计入 8000 字符，截断不污染注册表原件', () => {
  const skill = { prompts: { system: '文'.repeat(8100) } };
  const projected = tools.boundSkillPrompts(skill);
  assert.equal(projected.prompts.system.length, 8000);
  assert.match(projected.prompts.system, /…\[truncated\]$/);
  assert.equal(skill.prompts.system.length, 8100);
  assert.equal(tools.boundSkillPrompts(skill, 4).prompts.system.length, 4);
});

test('本地手册与模板巡检，拒绝外链、全属性过渡、装饰循环与失效章节', () => {
  const root = 'resources/skills/ui-craft';
  const css = fs.readFileSync('frontend/src/components/copilot/ContextBudgetBar.module.css', 'utf8');
  const template = fs.readFileSync('resources/gen-ui/templates/comparison.html', 'utf8');
  assert.doesNotMatch(css + template, /transition\s*:\s*all\b|\binfinite\b|background-clip\s*:\s*text|#[0-9a-f]{6}\b/i);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /:focus-visible/);
  const docs = fs.readdirSync(root + '/prompts').map(file => 'prompts/' + file);
  const refs = readEvidence(root + '/skill.json').prompts.refs;
  assert.deepEqual(docs.sort(), ['prompts/system.md', ...refs.map(ref => 'prompts/' + ref + '.md')].sort());
  for (const file of ['README.md', ...docs]) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(text, /https?:\/\/|\b(?:GSAP|Finesse)\b/i);
    for (const [, link] of text.matchAll(/\]\(([^)]+)\)/g)) assert.ok(docs.includes(link), link);
  }
});
