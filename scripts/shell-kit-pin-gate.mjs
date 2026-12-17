#!/usr/bin/env node
/**
 * gate:shell-kit — 校验 Petri 对本地独立仓 petri-shell-kit 的 pin 与单源挂载（MAIN-REPO-EXTRACT E2）。
 * 约束：不建远端、不发布；本地 Git 版本控制；与三仓一致：host/packages/<pkg> 为包级符号链接
 * 指向 ../petri-shell-kit/packages/<pkg>。校验 pin schema / HEAD / 干净 / 版本 / 链接 / 冻结面 sha256。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PIN_FILE = 'shell-kit-repo.pin.json';
const PROVISION_MARKER = '.provisioned-from-mirror.json';
const failures = [];
const fail = (msg) => failures.push(msg);

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function listFiles(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(abs, base, out);
    else if (entry.isFile()) out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return out;
}

function computeSrcDigest(repoDir) {
  const pkgsDir = path.join(repoDir, 'packages');
  const lines = [];
  for (const pkg of fs.readdirSync(pkgsDir).sort()) {
    const srcDir = path.join(pkgsDir, pkg, 'src');
    if (!fs.existsSync(srcDir)) continue;
    for (const rel of listFiles(srcDir).sort()) {
      const buf = fs.readFileSync(path.join(srcDir, rel));
      lines.push(`${pkg}/src/${rel}\0${sha256(buf)}\0${buf.length}\n`);
    }
  }
  return { sha256: sha256(Buffer.from(lines.join(''), 'utf8')) };
}

let pin = null;
try {
  pin = JSON.parse(fs.readFileSync(path.join(ROOT, PIN_FILE), 'utf8'));
  if (pin.schemaVersion !== 1 || pin.kind !== 'shell-kit-repo-pin') fail(`${PIN_FILE} schemaVersion/kind 非法`);
} catch (error) {
  fail(`无法读取 ${PIN_FILE}: ${error && error.message ? error.message : String(error)}`);
}

if (pin) {
  const repoDir = path.resolve(ROOT, pin.repo || '');
  if (!fs.existsSync(repoDir)) {
    fail(`shell-kit 目录不存在: ${pin.repo}`);
  } else {
    if (fs.existsSync(path.join(repoDir, '.git'))) {
      try {
        const head = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        if (head !== pin.commit) fail(`HEAD=${head} != pin.commit=${pin.commit}`);
        const dirty = execFileSync('git', ['-C', repoDir, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
        if (dirty) fail('工作区不干净（存在未提交改动）');
      } catch (error) {
        fail(`读取 shell-kit git 状态失败: ${error && error.message ? error.message : String(error)}`);
      }
    } else {
      try {
        const marker = JSON.parse(fs.readFileSync(path.join(repoDir, PROVISION_MARKER), 'utf8'));
        if (marker.schemaVersion !== 1 || typeof marker.commit !== 'string' || !marker.commit) fail(`镜像供给标记 ${PROVISION_MARKER} schema 非法`);
        else if (marker.commit !== pin.commit) fail(`镜像供给 marker.commit=${marker.commit} != pin.commit=${pin.commit}`);
      } catch (error) {
        fail(`非 git checkout 且缺少合法镜像供给标记 ${PROVISION_MARKER}: ${error && error.message ? error.message : String(error)}`);
      }
    }

    const expected = new Map(Object.entries(pin.packages && typeof pin.packages === 'object' ? pin.packages : {}));
    const actual = new Map();
    const pkgsDir = path.join(repoDir, 'packages');
    try {
      for (const dir of fs.readdirSync(pkgsDir)) {
        const pjPath = path.join(pkgsDir, dir, 'package.json');
        if (!fs.existsSync(pjPath)) continue;
        const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
        actual.set(pj.name, { version: pj.version, dir });
        if (pj.private !== true) fail(`${pj.name} 必须 private:true（本地不发布）`);
      }
      const actualNames = [...actual.keys()].sort();
      const expectedNames = [...expected.keys()].sort();
      if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) {
        fail(`package 集合不一致: actual=${actualNames.join(',')} expected=${expectedNames.join(',')}`);
      }
      for (const [name, version] of expected) {
        const row = actual.get(name);
        if (!row) continue;
        if (row.version !== version) fail(`${name} version=${row.version} != pin=${version}`);
      }
    } catch (error) {
      fail(`扫描 shell-kit 包版本失败: ${error && error.message ? error.message : String(error)}`);
    }

    try {
      const versions = JSON.parse(fs.readFileSync(path.join(repoDir, 'versions.json'), 'utf8'));
      if (versions.localOnly !== true) fail('versions.json 必须 localOnly:true');
      for (const [name, version] of expected) {
        const row = Object.entries(versions.packages || {}).find(([pkgName]) => pkgName === name);
        const v = row ? row[1] : undefined;
        if (v !== version) fail(`versions.json ${name}=${v} != pin=${version}`);
      }
    } catch (error) {
      fail(`读取 shell-kit versions.json 失败: ${error && error.message ? error.message : String(error)}`);
    }

    try {
      const digest = computeSrcDigest(repoDir);
      if (digest.sha256 !== pin.shellKitFreezeSha256) fail(`packages/*/src 冻结面 sha256=${digest.sha256} != pin=${pin.shellKitFreezeSha256}`);
    } catch (error) {
      fail(`计算 shell-kit src 冻结面失败: ${error && error.message ? error.message : String(error)}`);
    }

    for (const [name] of expected) {
      const row = actual.get(name);
      if (!row) continue;
      const linkPath = path.join(ROOT, pin.packagesDir || 'host/packages', row.dir);
      try {
        const stat = fs.lstatSync(linkPath);
        if (!stat.isSymbolicLink()) fail(`${path.relative(ROOT, linkPath)} 不是符号链接`);
        else {
          const realLink = fs.realpathSync(linkPath);
          const realRepo = fs.realpathSync(path.join(repoDir, 'packages', row.dir));
          if (realLink !== realRepo) fail(`${path.relative(ROOT, linkPath)} 指向 ${realLink}，期望 ${realRepo}`);
        }
      } catch (error) {
        fail(`校验 ${pin.packagesDir || 'host/packages'}/${row.dir} 失败: ${error && error.message ? error.message : String(error)}`);
      }
    }
  }
}

if (failures.length) {
  console.error('[shell-kit-pin] FAIL');
  for (const f of failures) console.error('  - ' + f);
  process.exitCode = 1;
} else {
  const names = Object.entries(pin.packages).map(([n, v]) => `${n}@${v}`).join(' + ');
  console.log(`[shell-kit-pin] PASS（${names} commit=${pin.commit.slice(0, 7)} · src 冻结面 sha=${pin.shellKitFreezeSha256.slice(0, 12)}… · ${pin.packagesDir}/electron-* -> ${pin.repo}）`);
}
