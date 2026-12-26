/**
 * UI-815 / HK-01 — 设置页 IA v3 纯粹化重构契约（红绿先行）。
 *
 * 目标：9 分区（core 7 + advanced 2）收敛为 7 分区（core 6 + advanced 1）：
 *   core: appearance(外观与桌面) / models(模型) / speech(语音) / decisions(Agent 与记忆)
 *         / maintenance(数据与用量) / about(关于)
 *   advanced: compute(开发者与诊断)
 * 旧深链全兼容归一；单行清爽导航（无副标题/重复脚注）；MemoryPanel 提升为主屏可见。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const TYPES = 'frontend/src/components/desktop/DesktopSettingsPanel/types.ts';
const NAV = 'frontend/src/components/desktop/DesktopSettingsPanel/SettingsNav.tsx';
const PANEL = 'frontend/src/components/desktop/DesktopSettingsPanel.tsx';
const SEARCH = 'frontend/src/lib/settingsSearch.ts';
const GOV = 'frontend/src/components/desktop/DesktopSettingsPanel/sections/AgentGovernanceSection.tsx';
const DEV = 'frontend/src/components/desktop/DesktopSettingsPanel/sections/DeveloperSection.tsx';

test('UI-815-1: SETTINGS_SECTIONS 收敛为 7 分区（core 6 + advanced 1）', () => {
  const src = read(TYPES);
  const start = src.indexOf('export const SETTINGS_SECTIONS');
  const block = src.slice(start, src.indexOf('];', start));
  const ids = [...block.matchAll(/\{ id: '([a-z-]+)', label:/g)].map((m) => m[1]);
  assert.deepEqual(ids, [
    'appearance',
    'models',
    'speech',
    'decisions',
    'maintenance',
    'about',
    'compute',
  ]);
  const coreIds = [...block.matchAll(/\{ id: '([a-z-]+)',[^}]*tier: 'core'/g)].map((m) => m[1]);
  const advIds = [...block.matchAll(/\{ id: '([a-z-]+)',[^}]*tier: 'advanced'/g)].map((m) => m[1]);
  assert.deepEqual(coreIds, ['appearance', 'models', 'speech', 'decisions', 'maintenance', 'about']);
  assert.deepEqual(advIds, ['compute']);
});

test('UI-815-2: normalizeInitialSection 兼容全部历史深链', () => {
  const src = read(TYPES);
  assert.match(src, /'desktop'[\s\S]{0,80}'keymap'[\s\S]{0,40}return 'appearance'/);
  assert.match(src, /'reasoning'[\s\S]{0,40}return 'models'/);
  assert.match(src, /'usage'[\s\S]{0,80}'general'[\s\S]{0,40}return 'maintenance'/);
  assert.match(src, /'network'[\s\S]{0,100}'diagnostics'[\s\S]{0,100}'experimental'[\s\S]{0,40}return 'compute'/);
});

test('UI-815-3: 搜索索引与 SETTINGS_SECTIONS 逐项对齐并保留迁移关键词', () => {
  const typesSrc = read(TYPES);
  const tStart = typesSrc.indexOf('export const SETTINGS_SECTIONS');
  const tBlock = typesSrc.slice(tStart, typesSrc.indexOf('];', tStart));
  const sections = [...tBlock.matchAll(/id: '([a-z-]+)', label: '([^']+)', description: '([^']+)'/g)]
    .map((m) => ({ id: m[1], label: m[2], description: m[3] }));

  const searchSrc = read(SEARCH);
  const sStart = searchSrc.indexOf('export const SETTINGS_SEARCH_INDEX');
  const sBlock = searchSrc.slice(sStart, searchSrc.indexOf(']);', sStart));
  const entries = [...sBlock.matchAll(/id: '([a-z-]+)',\s*label: '([^']+)',\s*description: '([^']+)'/g)]
    .map((m) => ({ id: m[1], label: m[2], description: m[3] }));

  assert.deepEqual(entries, sections);
  for (const kw of ['快捷键', '成本', '诊断', '实验', '代理', '联邦', '记忆', '审批', '备份', 'Whisper', 'SenseVoice']) {
    assert.ok(sBlock.includes(`'${kw}'`), `搜索索引应保留关键词 ${kw}`);
  }
});

test('UI-815-4: SettingsNav 单行清爽导航（无副标题、无重复脚注）', () => {
  const src = read(NAV);
  assert.doesNotMatch(src, /<small>\{item\.description\}<\/small>/);
  assert.doesNotMatch(src, /petri-settings-nav__footnote/);
  assert.match(src, /label: '工作台', ids: \['appearance', 'models', 'speech', 'decisions'\]/);
  assert.match(src, /label: '系统', ids: \['maintenance', 'about'\]/);
});

test('UI-815-5: DesktopSettingsPanel 瘦身并拆出治理与开发者分区，MemoryPanel 提升至主屏', () => {
  const panelSrc = read(PANEL);
  const lines = panelSrc.split('\n').length;
  assert.ok(lines < 500, `DesktopSettingsPanel 应 < 500 行，实际 ${lines}`);
  assert.ok(fs.existsSync(path.join(ROOT, GOV)), 'AgentGovernanceSection.tsx 应存在');
  assert.ok(fs.existsSync(path.join(ROOT, DEV)), 'DeveloperSection.tsx 应存在');
  assert.match(panelSrc, /<AgentGovernanceSection\b/);
  assert.match(panelSrc, /<DeveloperSection\b/);

  const govSrc = read(GOV);
  assert.match(govSrc, /<MemoryPanel\b/);
  assert.doesNotMatch(govSrc, /<AuditTabs\b/);

  const devSrc = read(DEV);
  assert.match(devSrc, /<RuntimeEvolutionPanel\b/);
  assert.match(devSrc, /<DiagnosticsFold\b/);
  assert.match(devSrc, /<ExportDiagnostic\b/);
  assert.doesNotMatch(devSrc, /原「联网与代理」并入本区/);
});
