#!/usr/bin/env node
/**
 * gate:kernel-repo — 校验 Petri 对本地独立内核仓 petri-kernel 的 pin 与单源挂载。
 * 约束：不建远端、不发布；本地 Git 版本控制；host/packages 为指向 petri-kernel/packages 的符号链接。
 * 校验项：pin 文件 schema、petri-kernel HEAD == pin.commit 且工作区干净、符号链接指向正确、
 * 12 包版本与 pin 一致、protocol v1 schema SHA / protocol freeze / host-sdk freeze SHA 一致。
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

let pin = null;
try {
  pin = JSON.parse(fs.readFileSync(path.join(ROOT, 'kernel-repo.pin.json'), 'utf8'));
  if (pin.schemaVersion !== 1 || pin.kind !== 'kernel-repo-pin') fail('pin schemaVersion/kind 非法');
} catch (error) {
  fail('无法读取 kernel-repo.pin.json: ' + (error && error.message ? error.message : String(error)));
}

if (pin) {
  const kernelDir = path.resolve(ROOT, pin.repo || '../petri-kernel');
  if (!fs.existsSync(kernelDir)) {
    fail(`petri-kernel 目录不存在: ${pin.repo}`);
  } else {
    let head = '';
    try {
      head = execFileSync('git', ['-C', kernelDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      if (head !== pin.commit) fail(`petri-kernel HEAD=${head} != pin.commit=${pin.commit}`);
      const dirty = execFileSync('git', ['-C', kernelDir, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
      if (dirty) fail('petri-kernel 工作区不干净（存在未提交改动）');
    } catch (error) {
      fail('读取 petri-kernel git 状态失败: ' + (error && error.message ? error.message : String(error)));
    }
    const linkPath = path.join(ROOT, pin.symlink || 'host/packages');
    try {
      const linkStat = fs.lstatSync(linkPath);
      if (!linkStat.isSymbolicLink()) fail('host/packages 不是符号链接');
      else {
        const realLink = fs.realpathSync(linkPath);
        const realKernelPackages = fs.realpathSync(path.join(kernelDir, 'packages'));
        if (realLink !== realKernelPackages) fail(`host/packages 指向 ${realLink}，期望 ${realKernelPackages}`);
      }
    } catch (error) {
      fail('校验 host/packages 符号链接失败: ' + (error && error.message ? error.message : String(error)));
    }
    const actualPackages = {};
    try {
      for (const d of fs.readdirSync(path.join(kernelDir, 'packages'))) {
        const pj = path.join(kernelDir, 'packages', d, 'package.json');
        if (!fs.existsSync(pj)) continue;
        const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
        actualPackages[j.name] = j.version;
      }
    } catch (error) {
      fail('扫描 petri-kernel 包版本失败: ' + (error && error.message ? error.message : String(error)));
    }
    const actualMap = new Map(Object.entries(actualPackages));
    const expectedMap = new Map(Object.entries(pin.packages && typeof pin.packages === 'object' ? pin.packages : {}));
    const actualNames = [...actualMap.keys()].sort();
    const expectedNames = [...expectedMap.keys()].sort();
    if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) fail(`package 集合不一致: actual=${actualNames.join(',')} expected=${expectedNames.join(',')}`);
    for (const [name, expectedVersion] of expectedMap) {
      const actualVersion = actualMap.get(name);
      if (actualVersion !== expectedVersion) fail(`${name} version=${actualVersion} != pin=${expectedVersion}`);
    }
    const checks = [
      ['packages/kernel/sdk/protocol.v1.schema.json', pin.protocolSchemaSha256],
      ['packages/kernel/sdk/protocol.v1.freeze.json', pin.protocolFreezeSha256],
      ['packages/host-sdk/host-sdk.v1.freeze.json', pin.hostSdkFreezeSha256],
    ];
    for (const [rel, expectedSha] of checks) {
      const file = path.join(kernelDir, rel);
      if (!fs.existsSync(file)) { fail(`缺失 ${rel}`); continue; }
      const actual = sha256(file);
      if (actual !== expectedSha) fail(`${rel} sha256=${actual} != pin=${expectedSha}`);
    }
  }
}

if (failures.length) {
  console.error('[kernel-repo-pin] FAIL');
  for (const f of failures) console.error('  - ' + f);
  process.exitCode = 1;
} else {
  console.log(`[kernel-repo-pin] PASS（commit=${pin.commit.slice(0, 7)} · ${Object.keys(pin.packages).length} packages · host/packages -> ${pin.repo}/packages）`);
}
