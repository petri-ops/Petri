/**
 * CI-PROVISION-HYGIENE-2026-12-18 — CI provision 扩到 7 仓 + hygiene 死链消除契约（HK-01）。
 *
 * 契约：
 *  1) provision action 覆盖 7 个 sibling 仓（kernel/host-sdk/runtime-kit +
 *     copilot-ui/shell-kit/pack-kit/skill-kit）：按各自 pin 文件读 commit、拉 packages-<commit>.tar.gz、
 *     解压到同级目录、写 .provisioned-from-mirror.json 供 4 仓 pin gate 镜像模式校验；
 *  2) 5 条新包级软链（copilot-ui/electron-backend/electron-security/pack-sdk/skill-sdk）
 *     在解压后有 test -e 解析断言（hygiene 死链消除的直接保障）；
 *  3) 4 个 workflow 的 provision step 名同步 7 仓；
 *  4) hygiene 门禁未被放宽（死符号链接检查仍在）；
 *  5) 六件套回写 + 证据落盘。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));
const reg = (id) => JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === id);

const ACTION = '.github/actions/provision-kernel-packages/action.yml';
const SEVEN_PINS = [
  ['kernel-repo.pin.json', '../petri-kernel'],
  ['host-sdk-repo.pin.json', '../petri-host-sdk'],
  ['runtime-kit-repo.pin.json', '../petri-runtime-kit'],
  ['copilot-ui-repo.pin.json', '../petri-copilot-ui'],
  ['shell-kit-repo.pin.json', '../petri-shell-kit'],
  ['pack-kit-repo.pin.json', '../petri-pack-kit'],
  ['skill-kit-repo.pin.json', '../petri-skill-kit'],
];
const NEW_LINKS = ['copilot-ui', 'electron-backend', 'electron-security', 'pack-sdk', 'skill-sdk'];
const NEW_PKGS = [
  '../petri-copilot-ui/packages/copilot-ui/package.json',
  '../petri-shell-kit/packages/electron-backend/package.json',
  '../petri-shell-kit/packages/electron-security/package.json',
  '../petri-pack-kit/packages/pack-sdk/package.json',
  '../petri-skill-kit/packages/skill-sdk/package.json',
];
const WORKFLOWS = [
  '.github/workflows/ci.yml',
  '.github/workflows/release.yml',
  '.github/workflows/release-windows.yml',
  '.github/workflows/pkg-1-build-only.yml',
];

test('provision action 覆盖 7 仓：7 pin 读取 + 7 解压 + 7 marker + 5 新链断言', () => {
  const action = read(ACTION);
  for (const [pinFile, repoDir] of SEVEN_PINS) {
    assert.ok(action.includes(pinFile), `action 需读取 ${pinFile}`);
    assert.ok(action.includes(`-C ${repoDir}`), `action 需解压到 ${repoDir}`);
    assert.ok(action.includes(`write('${repoDir}'`), `action 需写 ${repoDir} 的镜像 marker`);
    assert.ok(action.includes(repoDir), `action 需 mkdir ${repoDir}`);
  }
  assert.ok((action.match(/curl -fsSL -u/g) || []).length >= 7, '7 个仓各一条 curl 拉取');
  for (const link of NEW_LINKS) {
    assert.ok(action.includes(`test -e vendor/${link}`), `需 test -e vendor/${link}`);
  }
  for (const pkg of NEW_PKGS) {
    assert.ok(action.includes(`test -f ${pkg}`), `需 test -f ${pkg}`);
  }
  assert.ok(action.includes('set -euo pipefail'), 'fail-fast 保留');
  assert.ok(action.includes('.provisioned-from-mirror.json'), 'marker 名保留');
});

test('4 个 workflow 的 provision step 名同步 7 仓且仍引用复合 action', () => {
  const STEP = 'Provision sibling repo packages (7 pins, Aliyun release mirror)';
  for (const wf of WORKFLOWS) {
    const text = read(wf);
    assert.ok(text.includes('uses: ./.github/actions/provision-kernel-packages'), `${wf} 仍引用复合 action`);
    assert.ok(text.includes(STEP), `${wf} 需同步新 step 名`);
    assert.ok(!text.includes('Provision sibling petri-kernel + petri-host-sdk + petri-runtime-kit packages'), `${wf} 不得残留旧 3 仓 step 名`);
  }
});

test('hygiene 门禁未被放宽：死符号链接检查仍在', () => {
  const hygiene = read('.agents/skills/petri-dev-infra/scripts/hygiene-check.mjs');
  assert.ok(hygiene.includes('collectDeadSymlinks'), '死链检查函数仍在');
  assert.ok(hygiene.includes('死符号链接'), '死链检查项仍在');
});

test('六件套回写 + 证据落盘', () => {
  const d = reg('CI-PROVISION-HYGIENE-2026-12-18');
  assert.ok(d, 'registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.status, 'completed');
  assert.equal(d.path, 'docs/ci-provision-hygiene-plan-2026-12-18.md');
  assert.equal(d.truthDomain, 'ci-provision-hygiene');
  const plan = read(d.path);
  assert.match(plan, /completed/, 'plan 状态 completed');
  assert.match(read('docs/README.md'), /ci-provision-hygiene-plan-2026-12-18\.md/);
  assert.match(read('docs/README.md'), /CI-PROVISION-HYGIENE-2026-12-18[^\n]*completed|completed[^\n]*CI-PROVISION-HYGIENE-2026-12-18/);
  const auditCorpus = [read('docs/AUDIT-LOG.md'), ...fs.readdirSync(path.join(ROOT, 'docs/archive/checkpoints')).filter((f) => f.endsWith('.md')).map((f) => read(`docs/archive/checkpoints/${f}`))].join('\n');
  assert.match(auditCorpus, /CI-PROVISION-HYGIENE-2026-12-18/);
  assert.match(read('docs/next-steps-roadmap.md'), /CI-PROVISION-HYGIENE-2026-12-18/);
  assert.match(read('docs/project-workspace-handoff.md'), /CI-PROVISION-HYGIENE-2026-12-18/);
  for (const f of ['REPORT.md', 'hk01-red.txt', 'hk01-green.txt', 'targeted-tests.txt']) {
    assert.ok(exists(`acceptance/ci-provision-hygiene-2026-12-18/${f}`), `证据 ${f} 在场`);
  }
});
