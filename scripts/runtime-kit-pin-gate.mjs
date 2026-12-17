#!/usr/bin/env node
/**
 * gate:runtime-kit — 校验 Petri 对本地独立仓 petri-runtime-kit 的 pin 与单源挂载。
 * 约束：不建远端、不发布；本地 Git 版本控制；host/runtime-kit 为符号链接指向 ../petri-runtime-kit。
 * 校验项：pin schema、仓库 HEAD == pin.commit 且工作区干净（或镜像供给标记）、package/versions 版本一致、
 * 符号链接指向正确、src/ 冻结面 sha256 与文件数一致。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PIN_FILE = 'runtime-kit-repo.pin.json';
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
  const srcDir = path.join(repoDir, 'src');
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
  if (pin.schemaVersion !== 1 || pin.kind !== 'runtime-kit-repo-pin') fail(`${PIN_FILE} schemaVersion/kind 非法`);
} catch (error) {
  fail(`无法读取 ${PIN_FILE}: ${error && error.message ? error.message : String(error)}`);
}

if (pin) {
  const repoDir = path.resolve(ROOT, pin.repo || '');
  if (!fs.existsSync(repoDir)) {
    fail(`runtime-kit 目录不存在: ${pin.repo}`);
  } else {
    if (fs.existsSync(path.join(repoDir, '.git'))) {
      try {
        const head = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
        if (head !== pin.commit) fail(`HEAD=${head} != pin.commit=${pin.commit}`);
        const dirty = execFileSync('git', ['-C', repoDir, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
        if (dirty) fail('工作区不干净（存在未提交改动）');
      } catch (error) {
        fail(`读取 runtime-kit git 状态失败: ${error && error.message ? error.message : String(error)}`);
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

    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(repoDir, 'package.json'), 'utf8'));
      if (!pin.package || pkg.name !== pin.package.name) fail(`package.name=${pkg.name} != pin=${pin.package && pin.package.name}`);
      if (!pin.package || pkg.version !== pin.package.version) fail(`package.version=${pkg.version} != pin=${pin.package && pin.package.version}`);
    } catch (error) {
      fail(`读取 runtime-kit package.json 失败: ${error && error.message ? error.message : String(error)}`);
    }

    try {
      const versions = JSON.parse(fs.readFileSync(path.join(repoDir, 'versions.json'), 'utf8'));
      const v = versions.packages && versions.packages[pin.package.name];
      if (v !== pin.package.version) fail(`versions.json ${pin.package.name}=${v} != pin=${pin.package.version}`);
    } catch (error) {
      fail(`读取 runtime-kit versions.json 失败: ${error && error.message ? error.message : String(error)}`);
    }

    try {
      const digest = computeSrcDigest(repoDir);
      if (digest.files !== pin.srcFiles) fail(`src 文件数=${digest.files} != pin.srcFiles=${pin.srcFiles}`);
      if (digest.sha256 !== pin.srcSha256) fail(`src 冻结面 sha256=${digest.sha256} != pin=${pin.srcSha256}`);
    } catch (error) {
      fail(`计算 runtime-kit src 冻结面失败: ${error && error.message ? error.message : String(error)}`);
    }
  }

  const linkPath = path.join(ROOT, pin.symlink || 'host/runtime-kit');
  try {
    const stat = fs.lstatSync(linkPath);
    if (!stat.isSymbolicLink()) fail(`${pin.symlink} 不是符号链接`);
    else {
      const realLink = fs.realpathSync(linkPath);
      const realRepo = fs.realpathSync(repoDir);
      if (realLink !== realRepo) fail(`${pin.symlink} 指向 ${realLink}，期望 ${realRepo}`);
    }
  } catch (error) {
    fail(`校验 ${pin.symlink} 失败: ${error && error.message ? error.message : String(error)}`);
  }
}

if (failures.length) {
  console.error('[runtime-kit-pin] FAIL');
  for (const f of failures) console.error('  - ' + f);
  process.exitCode = 1;
} else {
  console.log(
    `[runtime-kit-pin] PASS（@petri/runtime-kit@${pin.package.version} commit=${pin.commit.slice(0, 7)} · src ${pin.srcFiles} files sha=${pin.srcSha256.slice(0, 12)}… · host/runtime-kit -> ${pin.repo}）`,
  );
}
