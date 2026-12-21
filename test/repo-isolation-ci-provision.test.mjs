/**
 * gate:repo-isolation CI 供给态回归（CI-FIX · 2026-12-21）。
 *
 * CI run 50565086021 在 provision 环境红：host-sdk 快照 docs/orch-2-swarm-adr-2026-12-15.md
 * 不在 packages/ tarball 内（CI 只解压 packages/），门禁对 host-sdk 侧缺失文件硬判违规；
 * kernel 侧已有 CI 不可比分支（:165），host-sdk 侧漏了同语义处理。
 * 修复：CI 供给态（kernel 无 .git 且 kernel 侧同路径也不存在）下 host-sdk 的 docs/ 快照
 * 文件走不可比；完整检出（kernel 有 .git 或 kernel 侧文件在场）仍硬校验缺失。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { scanRepoIsolation } from '../scripts/repo-isolation-gate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REAL_HOST = path.resolve(ROOT, '..', 'petri-host-sdk');
const PIN_NAMES = ['kernel', 'host-sdk', 'runtime-kit', 'pack-kit', 'shell-kit', 'skill-kit', 'copilot-ui'];
const DOC_REL = 'docs/orch-2-swarm-adr-2026-12-15.md';

function buildCiFixture({ withKernelGit = false } = {}) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-repo-iso-ci-'));
  const rootDir = path.join(parent, 'root');
  fs.mkdirSync(rootDir, { recursive: true });
  for (const name of PIN_NAMES) {
    const pinFile = `${name}-repo.pin.json`;
    fs.copyFileSync(path.join(ROOT, pinFile), path.join(rootDir, pinFile));
    const pin = JSON.parse(fs.readFileSync(path.join(rootDir, pinFile), 'utf8'));
    const repoDir = path.resolve(rootDir, pin.repo);
    fs.mkdirSync(path.join(repoDir, 'packages'), { recursive: true });
    for (const [pkgName, version] of Object.entries(pin.packages || {})) {
      const short = pkgName.replace(/^@petri\//, '');
      fs.mkdirSync(path.join(repoDir, 'packages', short), { recursive: true });
      fs.writeFileSync(
        path.join(repoDir, 'packages', short, 'package.json'),
        JSON.stringify({ name: pkgName, version })
      );
    }
  }
  const hostDir = path.resolve(rootDir, '../petri-host-sdk');
  const kernelDir = path.resolve(rootDir, '../petri-kernel');
  fs.copyFileSync(path.join(REAL_HOST, 'packages/vendor.lock.json'), path.join(hostDir, 'packages/vendor.lock.json'));
  const lock = JSON.parse(fs.readFileSync(path.join(hostDir, 'packages/vendor.lock.json'), 'utf8'));
  let copied = 0;
  let skippedDocs = 0;
  for (const group of Object.values(lock.groups || {})) {
    for (const rel of Object.keys(group || {})) {
      if (rel === DOC_REL) { skippedDocs += 1; continue; } // CI provision 不含 docs/
      for (const dir of [hostDir, kernelDir]) {
        const dest = path.join(dir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(path.join(REAL_HOST, rel), dest);
      }
      copied += 1;
    }
  }
  if (withKernelGit) fs.mkdirSync(path.join(kernelDir, '.git'), { recursive: true });
  return { parent, rootDir, copied, skippedDocs };
}

test('CI 供给态：host-sdk 的 docs/ 快照文件缺失走不可比（不判违规）', () => {
  const fx = buildCiFixture();
  try {
    assert.equal(fx.skippedDocs, 1, 'fixture 剔除 1 个 docs 快照文件');
    const result = scanRepoIsolation(fx.rootDir);
    assert.deepEqual(result.violations, [], `CI 供给态不应有违规：\n${result.violations.join('\n')}`);
    assert.equal(result.ok, true);
    assert.equal(result.vendorLockFiles, 115);
    assert.equal(result.verifiedSnapshotFiles + result.uncomparableSnapshotFiles, 115, '快照文件全部被核对或不可比');
    assert.equal(result.uncomparableSnapshotFiles, 1, 'CI 不可比恰为 docs/ ADR 1 件');
    assert.equal(result.verifiedSnapshotFiles, 114, 'packages/ 内 114 件逐文件对齐');
  } finally {
    fs.rmSync(fx.parent, { recursive: true, force: true });
  }
});

test('完整检出（kernel 有 .git）：host-sdk 快照缺失仍硬判违规', () => {
  const fx = buildCiFixture({ withKernelGit: true });
  try {
    const result = scanRepoIsolation(fx.rootDir);
    assert.equal(result.ok, false, '完整检出缺失快照文件必须红');
    assert.ok(
      result.violations.some((v) => v.includes(`host-sdk 快照缺失 ${DOC_REL}`)),
      `违规应点名缺失文件：\n${result.violations.join('\n')}`
    );
  } finally {
    fs.rmSync(fx.parent, { recursive: true, force: true });
  }
});
