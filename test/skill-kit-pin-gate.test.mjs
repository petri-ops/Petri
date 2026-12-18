/**
 * MAIN-REPO-EXTRACT E3 定向测试：skill-kit pin / 符号链接 / 门禁脚本与宿主 adapter 边界。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

test('skill-kit-repo.pin.json 与 host/packages/skill-sdk 包级符号链接一致', () => {
  const pin = JSON.parse(fs.readFileSync(path.join(ROOT, 'skill-kit-repo.pin.json'), 'utf8'));
  assert.equal(pin.schemaVersion, 1);
  assert.equal(pin.kind, 'skill-kit-repo-pin');
  assert.equal(pin.packagesDir, 'host/packages');
  assert.equal(pin.packages['@petri/skill-sdk'], '0.1.0');
  const link = path.join(ROOT, pin.packagesDir, 'skill-sdk');
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(fs.realpathSync(link), fs.realpathSync(path.join(ROOT, pin.repo, 'packages', 'skill-sdk')));
});

test('gate:skill-kit 脚本通过', () => {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/skill-kit-pin-gate.mjs')], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /\[skill-kit-pin\] PASS/);
});

test('Petri 侧 adapter 为薄壳（零实现副本），宿主注入面由 skill-kit-config 集中提供', () => {
  const config = fs.readFileSync(path.join(ROOT, 'host/shared-backend/compat/skill-kit-config.js'), 'utf8');
  assert.match(config, /packages\/skill-sdk\/src\/index\.js/);
  assert.match(config, /builtInSkillsDir/);
  assert.match(config, /resolveInstalledSkillsDir/);
  assert.match(config, /readInstalledPacks/);
  assert.match(config, /resolveUserStateDir/);
  assert.match(config, /prefsSchema/);
  assert.match(config, /kernel-adapters\/lib\/logger\.js/);
  for (const rel of ['skill-registry.js', 'skill-prefs.js', 'skill-runtime.js', 'skill-schema.js', 'skill-preflight.js', 'skills-sdk.js']) {
    const src = fs.readFileSync(path.join(ROOT, 'host/shared-backend/compat', rel), 'utf8');
    assert.ok(src.length < 1800, `${rel} 应为薄 adapter 而非实现副本`);
    assert.match(src, /require\('\.\/skill-kit-config'\)/, `${rel} 必须经 skill-kit-config 注入`);
  }
});

test('宿主注入生效：内置技能发现 / PETRI_USER_DATA_DIR 口径 / 偏好落点与形状表单源', () => {
  const registry = require(path.join(ROOT, 'host/shared-backend/compat/skill-registry.js'));
  const builtIn = registry.loadBuiltInSkills();
  assert.ok(builtIn.length > 0, 'Petri resources/skills 内置技能应可见');
  assert.ok(builtIn.every((s) => s.source === 'built-in'));

  const prefs = require(path.join(ROOT, 'host/shared-backend/compat/skill-prefs.js'));
  const prev = process.env.PETRI_USER_DATA_DIR;
  try {
    process.env.PETRI_USER_DATA_DIR = path.join(ROOT, '.tmp-skill-kit-test-user-data');
    assert.equal(prefs.getUserDataBaseDir(), process.env.PETRI_USER_DATA_DIR);
    assert.equal(prefs.getPrefsFilePath(), path.join(process.env.PETRI_USER_DATA_DIR, 'skills-prefs.json'));
  } finally {
    if (prev === undefined) delete process.env.PETRI_USER_DATA_DIR;
    else process.env.PETRI_USER_DATA_DIR = prev;
  }

  const kit = require(path.join(ROOT, 'host/shared-backend/compat/skill-kit-config.js'));
  const sharedConfig = require(path.join(ROOT, 'host/packages/shared-config/config-schema.js'));
  assert.equal(kit.getConfig().prefsSchema, sharedConfig, 'skills-prefs 形状真相保持 shared-config 单源');
  const runtime = require(path.join(ROOT, 'host/shared-backend/compat/skill-runtime.js'));
  assert.equal(typeof runtime.createSkillRuntime, 'function');
});
