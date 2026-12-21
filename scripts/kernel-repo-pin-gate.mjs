#!/usr/bin/env node
/**
 * gate:kernel-repo — 校验 Petri 对本地独立仓 petri-kernel / petri-host-sdk 的 pin 与单源挂载。
 * 约束：不建远端、不发布；本地 Git 版本控制；vendor 为包含 13 个包级符号链接的目录
 * （kernel 6 包 → ../petri-kernel/packages/<pkg>，host 6 包 → ../petri-host-sdk/packages/<pkg>，
 * runtime-kit 1 包 → ../petri-runtime-kit/packages/runtime-kit）。
 * 校验项：三个 pin 文件 schema、三仓 HEAD == pin.commit 且工作区干净（本地 checkout）、包级符号链接指向正确、
 * 包版本与 pin 一致、protocol v1 schema / protocol freeze / host-sdk freeze SHA 一致、runtime-kit src 冻结面一致。
 * 远端 CI / 构建环境没有本地 Git checkout 时，由供给步骤从阿里云受保护镜像解压 packages 并写入
 * `<repoDir>/.provisioned-from-mirror.json`（commit 必须等于 pin.commit），此时跳过 git HEAD/干净校验。
 * 注：petri-host-sdk 为自包含仓，packages/ 下含 vendored 的 kernel 侧快照包（versions.json.vendoredPackages，
 * 镜像供给包缺 versions.json 时回退读 packages/vendor.lock.json groups），这些包不参与 host pin 包集合与
 * vendor 符号链接映射（kernel 侧仍由 petri-kernel pin 单源挂载）。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const fail = (msg) => failures.push(msg);
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const PINS = [
  {
    file: 'kernel-repo.pin.json',
    kind: 'kernel-repo-pin',
    label: 'kernel',
    checks: [
      ['packages/kernel/sdk/protocol.v1.schema.json', 'protocolSchemaSha256'],
      ['packages/kernel/sdk/protocol.v1.freeze.json', 'protocolFreezeSha256'],
    ],
  },
  {
    file: 'host-sdk-repo.pin.json',
    kind: 'host-sdk-repo-pin',
    label: 'host-sdk',
    checks: [
      ['packages/host-sdk/host-sdk.v1.freeze.json', 'hostSdkFreezeSha256'],
    ],
  },
  {
    file: 'runtime-kit-repo.pin.json',
    kind: 'runtime-kit-repo-pin',
    label: 'runtime-kit',
    checks: [],
  },
];

/** runtime-kit src 冻结面（rel\0sha256\0size\n 排序拼接的 sha256）。 */
function computeRuntimeKitSrcDigest(repoDir) {
  const srcDir = path.join(repoDir, 'packages', 'runtime-kit', 'src');
  const walk = (dir, base, out = []) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(abs, base, out);
      else if (entry.isFile()) out.push(path.relative(base, abs).split(path.sep).join('/'));
    }
    return out;
  };
  const files = walk(srcDir, srcDir).sort();
  const lines = files.map((rel) => {
    const buf = fs.readFileSync(path.join(srcDir, rel));
    return `${rel}\0${crypto.createHash('sha256').update(buf).digest('hex')}\0${buf.length}\n`;
  });
  return crypto.createHash('sha256').update(Buffer.from(lines.join(''), 'utf8')).digest('hex');
}

const loaded = [];
const expectedLinkTargets = new Map();
const provisionedLabels = new Set();
const PROVISION_MARKER = '.provisioned-from-mirror.json';

for (const spec of PINS) {
  let pin = null;
  try {
    pin = JSON.parse(fs.readFileSync(path.join(ROOT, spec.file), 'utf8'));
    if (pin.schemaVersion !== 1 || pin.kind !== spec.kind) fail(`${spec.file} schemaVersion/kind 非法`);
  } catch (error) {
    fail(`无法读取 ${spec.file}: ${error && error.message ? error.message : String(error)}`);
    continue;
  }
  loaded.push({ spec, pin });
  const repoDir = path.resolve(ROOT, pin.repo || '');
  if (!fs.existsSync(repoDir)) {
    fail(`${spec.label} 目录不存在: ${pin.repo}`);
    continue;
  }
  if (fs.existsSync(path.join(repoDir, '.git'))) {
    try {
      const head = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      if (head !== pin.commit) fail(`${spec.label} HEAD=${head} != pin.commit=${pin.commit}`);
      const dirty = execFileSync('git', ['-C', repoDir, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
      if (dirty) fail(`${spec.label} 工作区不干净（存在未提交改动）`);
    } catch (error) {
      fail(`读取 ${spec.label} git 状态失败: ${error && error.message ? error.message : String(error)}`);
    }
  } else {
    try {
      const marker = JSON.parse(fs.readFileSync(path.join(repoDir, PROVISION_MARKER), 'utf8'));
      if (marker.schemaVersion !== 1 || typeof marker.commit !== 'string' || !marker.commit) {
        fail(`${spec.label} 镜像供给标记 ${PROVISION_MARKER} schema 非法`);
      } else if (marker.commit !== pin.commit) {
        fail(`${spec.label} 镜像供给 marker.commit=${marker.commit} != pin.commit=${pin.commit}`);
      } else {
        provisionedLabels.add(spec.label);
      }
    } catch (error) {
      fail(`${spec.label} 非 git checkout 且缺少合法镜像供给标记 ${PROVISION_MARKER}: ${error && error.message ? error.message : String(error)}`);
    }
  }
  const vendoredVersions = new Map();
  try {
    const versionsPath = path.join(repoDir, 'versions.json');
    if (fs.existsSync(versionsPath)) {
      const repoVersions = JSON.parse(fs.readFileSync(versionsPath, 'utf8'));
      for (const [name, version] of Object.entries(repoVersions.vendoredPackages && typeof repoVersions.vendoredPackages === 'object' ? repoVersions.vendoredPackages : {})) {
        vendoredVersions.set(name, version);
      }
    } else {
      const lockPath = path.join(repoDir, 'packages', 'vendor.lock.json');
      if (fs.existsSync(lockPath)) {
        const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        for (const rel of Object.keys(lock.groups && typeof lock.groups === 'object' ? lock.groups : {})) {
          const dir = String(rel).split('/')[1];
          if (!dir) continue;
          const pj = path.join(repoDir, 'packages', dir, 'package.json');
          if (!fs.existsSync(pj)) continue;
          const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
          vendoredVersions.set(j.name, j.version);
        }
      }
    }
  } catch (error) {
    fail(`读取 ${spec.label} versions.json 失败: ${error && error.message ? error.message : String(error)}`);
  }
  const actualPackages = new Map();
  try {
    for (const entry of fs.readdirSync(path.join(repoDir, 'packages'), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pj = path.join(repoDir, 'packages', entry.name, 'package.json');
      if (!fs.existsSync(pj)) continue;
      const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
      if (vendoredVersions.has(j.name)) {
        if (vendoredVersions.get(j.name) !== j.version) {
          fail(`${spec.label} vendored ${j.name} version=${j.version} != versions.json=${vendoredVersions.get(j.name)}`);
        }
        continue;
      }
      actualPackages.set(j.name, { version: j.version, dir: entry.name });
      expectedLinkTargets.set(entry.name, path.join(repoDir, 'packages', entry.name));
    }
  } catch (error) {
    fail(`扫描 ${spec.label} 包版本失败: ${error && error.message ? error.message : String(error)}`);
  }
  const expectedMap = new Map(Object.entries(pin.packages && typeof pin.packages === 'object' ? pin.packages : {}));
  const actualNames = [...actualPackages.keys()].sort();
  const expectedNames = [...expectedMap.keys()].sort();
  if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) {
    fail(`${spec.label} package 集合不一致: actual=${actualNames.join(',')} expected=${expectedNames.join(',')}`);
  }
  for (const [name, expectedVersion] of expectedMap) {
    const actual = actualPackages.get(name);
    if (!actual) continue;
    if (actual.version !== expectedVersion) fail(`${spec.label} ${name} version=${actual.version} != pin=${expectedVersion}`);
  }
  for (const [rel, shaKey] of spec.checks) {
    const file = path.join(repoDir, rel);
    if (!fs.existsSync(file)) { fail(`${spec.label} 缺失 ${rel}`); continue; }
    const actual = sha256(file);
    if (actual !== pin[shaKey]) fail(`${spec.label} ${rel} sha256=${actual} != pin=${pin[shaKey]}`);
  }
  if (spec.label === 'runtime-kit') {
    try {
      const digest = computeRuntimeKitSrcDigest(repoDir);
      if (digest !== pin.runtimeKitFreezeSha256) {
        fail(`runtime-kit packages/runtime-kit/src 冻结面 sha256=${digest} != pin=${pin.runtimeKitFreezeSha256}`);
      }
    } catch (error) {
      fail(`计算 runtime-kit 冻结面失败: ${error && error.message ? error.message : String(error)}`);
    }
  }
}

// 其它独立仓（pack-kit / shell-kit / skill-kit / copilot-ui）的链接由各自 pin gate 校验；
// 本门禁只校验 kernel / host-sdk / runtime-kit 三 pin 声明的链接，不把其它仓的合法链接判为未声明。
const OTHER_PIN_FILES = ['pack-kit-repo.pin.json', 'shell-kit-repo.pin.json', 'skill-kit-repo.pin.json', 'copilot-ui-repo.pin.json'];
const otherLinkNames = new Set();
for (const file of OTHER_PIN_FILES) {
  try {
    const other = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    const repoDir = path.resolve(ROOT, other.repo || '');
    const names = new Set(Object.keys(other.packages && typeof other.packages === 'object' ? other.packages : {}));
    const pkgsDir = path.join(repoDir, 'packages');
    if (fs.existsSync(pkgsDir)) {
      for (const dir of fs.readdirSync(pkgsDir)) {
        try {
          const pj = JSON.parse(fs.readFileSync(path.join(pkgsDir, dir, 'package.json'), 'utf8'));
          if (names.has(pj.name)) otherLinkNames.add(dir);
        } catch { /* 非包目录 */ }
      }
    }
  } catch { /* 该独立仓 pin 尚未建立 */ }
}

// 包级符号链接布局校验（vendor 目录 + 每包一个符号链接）
const packagesDir = path.join(ROOT, 'vendor');
try {
  const stat = fs.lstatSync(packagesDir);
  if (stat.isSymbolicLink() || !stat.isDirectory()) fail('vendor 应为目录（内含包级符号链接），不再是单一符号链接');
  const entries = fs.readdirSync(packagesDir, { withFileTypes: true });
  const seen = new Set();
  // vendor/ 根允许 provenance 元数据文件（README.md / VENDORED.lock.json）；其余条目必须是包级符号链接。
  const VENDOR_META_FILES = new Set(['README.md', 'VENDORED.lock.json']);
  for (const entry of entries) {
    const linkPath = path.join(packagesDir, entry.name);
    if (!entry.isSymbolicLink()) { if (VENDOR_META_FILES.has(entry.name)) continue; fail(`vendor/${entry.name} 不是符号链接`); continue; }
    seen.add(entry.name);
    const expected = expectedLinkTargets.get(entry.name);
    if (!expected) {
      if (otherLinkNames.has(entry.name)) continue;
      fail(`vendor/${entry.name} 未在任一 pin 中声明`);
      continue;
    }
    const realLink = fs.realpathSync(linkPath);
    const realExpected = fs.realpathSync(expected);
    if (realLink !== realExpected) fail(`vendor/${entry.name} 指向 ${realLink}，期望 ${realExpected}`);
  }
  for (const dir of expectedLinkTargets.keys()) {
    if (!seen.has(dir)) fail(`vendor 缺少包级符号链接 ${dir}`);
  }
} catch (error) {
  fail(`校验 vendor 布局失败: ${error && error.message ? error.message : String(error)}`);
}

// 跨仓一致性：host freeze 锁定的 protocol schema SHA 必须与 kernel pin 一致
if (loaded.some((x) => x.spec.label === 'kernel') && loaded.some((x) => x.spec.label === 'host-sdk')) {
  const kernelPin = loaded.find((x) => x.spec.label === 'kernel').pin;
  const hostPin = loaded.find((x) => x.spec.label === 'host-sdk').pin;
  if (kernelPin.protocolSchemaSha256 !== hostPin.protocolSchemaSha256) {
    fail('host-sdk-repo.pin.json protocolSchemaSha256 与 kernel-repo.pin.json 不一致');
  }
  try {
    const hostFreeze = JSON.parse(fs.readFileSync(path.join(ROOT, hostPin.repo, 'packages/host-sdk/host-sdk.v1.freeze.json'), 'utf8'));
    if (hostFreeze.protocolSchemaSha256 !== kernelPin.protocolSchemaSha256) {
      fail('host-sdk.v1.freeze.json 锁定的 protocol schema SHA 与 kernel pin 不一致');
    }
  } catch (error) {
    fail('读取 host-sdk.v1.freeze.json 失败: ' + (error && error.message ? error.message : String(error)));
  }
}

if (failures.length) {
  console.error('[kernel-repo-pin] FAIL');
  for (const f of failures) console.error('  - ' + f);
  process.exitCode = 1;
} else {
  const parts = loaded.map(({ spec, pin }) => `${spec.label} commit=${pin.commit.slice(0, 7)} · ${Object.keys(pin.packages).length} packages${provisionedLabels.has(spec.label) ? ' · mirror' : ''}`);
  console.log(`[kernel-repo-pin] PASS（${parts.join('；')} · vendor -> ../petri-kernel + ../petri-host-sdk + ../petri-runtime-kit）`);
}
