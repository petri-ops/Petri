/**
 * UPG-P0-01 — skill 发现桥形态机械门测试（HK-01）。
 *
 * 背景：`.claude/skills/petri-ui-design` 曾被提交为普通文件副本（index 100644），
 * 其余 6 条桥是 120000 symlink；hygiene 检查项 4 只拦「索引 120000 但工作区退化」，
 * 索引本身为普通文件时漏检 → 宿主加载到第二份副本，违反「canonical 只在 .agents/skills」。
 * 本测试锚定 collectSkillBridgeIssues 的检测契约与当前仓库状态。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const MODULE = path.join(ROOT, '.agents/skills/petri-dev-infra/scripts/hygiene-check.mjs');

async function loadModule() {
  return import(pathToFileURL(MODULE).href);
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

test('发现桥检测：目录副本被报 not_a_symlink（索引 100644 漏检盲区）', async () => {
  const mod = await loadModule();
  assert.equal(typeof mod.collectSkillBridgeIssues, 'function', 'hygiene-check 应导出 collectSkillBridgeIssues');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-skill-bridge-'));
  try {
    write(path.join(tmp, '.agents/skills/demo/SKILL.md'), '# demo\n');
    fs.mkdirSync(path.join(tmp, '.claude/skills'), { recursive: true });
    fs.symlinkSync('../../.agents/skills/demo', path.join(tmp, '.claude/skills/demo'), 'dir');
    write(path.join(tmp, '.codebuddy/skills/demo/SKILL.md'), '# demo copy\n');
    const issues = mod.collectSkillBridgeIssues(tmp);
    assert.equal(issues.length, 1, JSON.stringify(issues));
    assert.equal(issues[0].path, '.codebuddy/skills/demo');
    assert.equal(issues[0].reason, 'not_a_symlink');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('发现桥检测：真 symlink 放行，坏目标与错指向被报', async () => {
  const mod = await loadModule();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-skill-bridge-'));
  try {
    write(path.join(tmp, '.agents/skills/demo/SKILL.md'), '# demo\n');
    write(path.join(tmp, '.agents/skills/other/SKILL.md'), '# other\n');
    write(path.join(tmp, '.agents/skills/wrong-target/SKILL.md'), '# wrong target\n');
    fs.mkdirSync(path.join(tmp, '.claude/skills'), { recursive: true });
    fs.symlinkSync('../../.agents/skills/demo', path.join(tmp, '.claude/skills/demo'), 'dir');
    fs.symlinkSync('../../.agents/skills/other', path.join(tmp, '.claude/skills/wrong-target'), 'dir');
    fs.symlinkSync('../../.agents/skills/missing', path.join(tmp, '.claude/skills/broken'), 'dir');
    const issues = mod.collectSkillBridgeIssues(tmp);
    const byPath = Object.fromEntries(issues.map((i) => [i.path, i.reason]));
    assert.equal(byPath['.claude/skills/demo'], undefined, '合法 symlink 不应报');
    assert.equal(byPath['.claude/skills/wrong-target'], 'target_mismatch');
    assert.equal(byPath['.claude/skills/broken'], 'broken_link');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('当前仓库 .claude/.codebuddy 发现桥全部为真 symlink（无目录副本）', async () => {
  const mod = await loadModule();
  const issues = mod.collectSkillBridgeIssues(ROOT);
  assert.deepEqual(issues, [], `发现桥问题: ${JSON.stringify(issues)}`);
});
