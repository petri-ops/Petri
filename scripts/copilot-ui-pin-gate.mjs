#!/usr/bin/env node
/**
 * gate:copilot-ui — 校验 Petri 对本地独立仓 petri-copilot-ui 的 pin 与单源挂载（MAIN-REPO-EXTRACT E5）。
 * 约束：不建远端、不发布；本地 Git 版本控制；与 kernel/host-sdk/runtime-kit/pack-kit/shell-kit/skill-kit 一致：
 * host/packages/copilot-ui 为包级符号链接指向 ../petri-copilot-ui/packages/copilot-ui。
 * 校验项：pin schema、仓库 HEAD == pin.commit 且工作区干净（或镜像供给标记）、
 * packages/copilot-ui/package.json 与 versions.json 版本一致、符号链接指向正确、
 * packages/copilot-ui/src 冻结面 sha256 一致。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PIN_FILE = 'copilot-ui-repo.pin.json';
const PROVISION_MARKER = '.provisioned-from-mirror.json';
const failures = [];
const fail = (msg) => failures.push(msg);

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function listFiles(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(abs, base, out);
    else if (entry.isFile()) out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return out;
}

function computeSrcDigest(repoDir) {
  const srcDir = path.join(repoDir, 'packages', 'copilot-ui', 'src');
  const files = listFiles(srcDir).sort();
  const lines = files.map((rel) => {
    const buf = fs.readFileSync(path.join(srcDir, rel));
    return `${rel}\0${sha256(buf)}\0${buf.length}\n`;
  });
  return { files: files.length, sha256: sha256(Buffer.from(lines.join(''), 'utf8')) };
}

let pin = null;
try {
  pin = JSON.parse(fs.readFileSync(path.join(ROOT, PIN_FILE), 'utf8'));
  if (pin.schemaVersion !== 1 || pin.kind !== 'copilot-ui-repo-pin') fail(`${PIN_FILE} schemaVersion/kind 非法`);
} catch (error) {
  fail(`无法读取 ${PIN_FILE}: ${error && error.message ? error.message : String(error)}`);
}

if (pin) {
  const repoDir = path.resolve(ROOT, pin.repo || '');
  if (!fs.existsSync(repoDir)) {
    fail(`copilot-ui 目录不存在: ${pin.repo}`);
  } else {
    if (fs.existsSync(path.join(repoDir, '.git'))) {
      try {
        const head = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        if (head !== pin.commit) fail(`HEAD=${head} != pin.commit=${pin.commit}`);
        const dirty = execFileSync('git', ['-C', repoDir, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
        if (dirty) fail('工作区不干净（存在未提交改动）');
      } catch (error) {
        fail(`读取 copilot-ui git 状态失败: ${error && error.message ? error.message : String(error)}`);
      }
    } else {
      try {
        const marker = JSON.parse(fs.readFileSync(path.join(repoDir, PROVISION_MARKER), 'utf8'));
        if (marker.schemaVersion !== 1 || typeof marker.commit !== 'string' || !marker.commit) {
          fail(`镜像供给标记 ${PROVISION_MARKER} schema 非法`);
        } else if (marker.commit !== pin.commit) {
          fail(`镜像供给 marker.commit=${marker.commit} != pin.commit=${pin.commit}`);
        }
      } catch (error) {
        fail(`非 git checkout 且缺少合法镜像供给标记 ${PROVISION_MARKER}: ${error && error.message ? error.message : String(error)}`);
      }
    }

    const pinEntries = Object.entries(pin.packages || {});
    const pkgName = pinEntries.length ? pinEntries[0][0] : undefined;
    const pkgVersion = pinEntries.length ? pinEntries[0][1] : undefined;
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(repoDir, 'packages', 'copilot-ui', 'package.json'), 'utf8'));
      if (pkg.name !== pkgName) fail(`package.name=${pkg.name} != pin=${pkgName}`);
      if (pkg.version !== pkgVersion) fail(`package.version=${pkg.version} != pin=${pkgVersion}`);
      if (pkg.private !== true) fail('package.json 必须 private:true（本地不发布）');
    } catch (error) {
      fail(`读取 copilot-ui packages/copilot-ui/package.json 失败: ${error && error.message ? error.message : String(error)}`);
    }

    try {
      const versions = JSON.parse(fs.readFileSync(path.join(repoDir, 'versions.json'), 'utf8'));
      if (versions.localOnly !== true) fail('versions.json 必须 localOnly:true');
      const versionRow = Object.entries(versions.packages || {}).find(([name]) => name === pkgName);
      const v = versionRow ? versionRow[1] : undefined;
      if (v !== pkgVersion) fail(`versions.json ${pkgName}=${v} != pin=${pkgVersion}`);
    } catch (error) {
      fail(`读取 copilot-ui versions.json 失败: ${error && error.message ? error.message : String(error)}`);
    }

    try {
      const digest = computeSrcDigest(repoDir);
      if (digest.sha256 !== pin.copilotUiFreezeSha256) fail(`packages/copilot-ui/src 冻结面 sha256=${digest.sha256} != pin=${pin.copilotUiFreezeSha256}`);
    } catch (error) {
      fail(`计算 copilot-ui src 冻结面失败: ${error && error.message ? error.message : String(error)}`);
    }
  }

  const linkPath = path.join(ROOT, pin.packagesDir || 'host/packages', 'copilot-ui');
  try {
    const stat = fs.lstatSync(linkPath);
    if (!stat.isSymbolicLink()) fail(`${path.relative(ROOT, linkPath)} 不是符号链接`);
    else {
      const realLink = fs.realpathSync(linkPath);
      const realRepo = fs.realpathSync(path.join(repoDir, 'packages', 'copilot-ui'));
      if (realLink !== realRepo) fail(`${path.relative(ROOT, linkPath)} 指向 ${realLink}，期望 ${realRepo}`);
    }
  } catch (error) {
    fail(`校验 ${pin.packagesDir || 'host/packages'}/copilot-ui 失败: ${error && error.message ? error.message : String(error)}`);
  }
}

if (failures.length) {
  console.error('[copilot-ui-pin] FAIL');
  for (const f of failures) console.error('  - ' + f);
  process.exitCode = 1;
} else {
  const [[pkgName, pkgVersion]] = Object.entries(pin.packages || {});
  console.log(
    `[copilot-ui-pin] PASS（${pkgName}@${pkgVersion} commit=${pin.commit.slice(0, 7)} · src 冻结面 sha=${pin.copilotUiFreezeSha256.slice(0, 12)}… · ${pin.packagesDir}/copilot-ui -> ${pin.repo}）`,
  );
}
