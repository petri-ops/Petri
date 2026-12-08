#!/usr/bin/env node
// W6-19（repair-roadmap-2026-12-07）— 发布清单同源断言门。
//
// 缺陷：latest-win.yml / latest-mac.yml 是手工文件，没有门禁保证与实际产物一致
// （发布文档的三个产物大小与线上全部不符——审查实测）。本门在"上传前"断言
// 清单的 sha512/size 与本地 dist/ 产物逐条一致；不一致即阻断上传。
//
// 用法：
//   node scripts/release-manifest-assert.mjs --exe dist/Petri-0.0.6-x64.exe --manifest release/latest-win.yml
//   node scripts/release-manifest-assert.mjs --dmg dist/Petri-0.0.6-arm64.dmg --manifest release/latest-mac.yml
//   也可多对参数同时校验。
//
// 输出：PASS（全部一致）/ FAIL（列出不一致条目，exit 1）。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 解析 electron-builder YAML 清单的最小字段（version/files[].url/sha512/size）。 */
function parseManifestYaml(text) {
  const version = (text.match(/^version:\s*(\S+)/m) || [])[1] || null;
  const files = [];
  // files: 块内逐条 - url: ... sha512: ... size: ...
  const fileBlock = text.slice(text.indexOf('files:'));
  const entryRe = /-\s*url:\s*(\S+)[\s\S]*?sha512:\s*(\S+)[\s\S]*?size:\s*(\d+)/g;
  let m;
  while ((m = entryRe.exec(fileBlock)) !== null) {
    files.push({ url: m[1], sha512: m[2], size: Number(m[3]) });
  }
  return { version, files };
}

function sha512Of(filePath) {
  return createHash('sha512').update(fs.readFileSync(filePath)).digest('base64');
}

function main() {
  const args = process.argv.slice(2);
  const pairs = [];
  for (let i = 0; i < args.length; i += 2) {
    if (args[i] === '--exe' || args[i] === '--dmg') {
      pairs.push({ artifact: path.resolve(ROOT, args[i + 1]), manifest: null });
    } else if (args[i] === '--manifest') {
      if (pairs.length > 0 && !pairs[pairs.length - 1].manifest) {
        pairs[pairs.length - 1].manifest = path.resolve(ROOT, args[i + 1]);
      }
    }
  }
  if (pairs.length === 0 || pairs.some((p) => !p.manifest || !p.artifact)) {
    console.error('用法：node scripts/release-manifest-assert.mjs --exe <dist/*.exe> --manifest <latest-win.yml> [--dmg <dist/*.dmg> --manifest <latest-mac.yml> …]');
    process.exitCode = 2;
    return;
  }

  const issues = [];
  for (const pair of pairs) {
    if (!fs.existsSync(pair.artifact)) {
      issues.push(`产物缺席：${pair.artifact}`);
      continue;
    }
    if (!fs.existsSync(pair.manifest)) {
      issues.push(`清单缺席：${pair.manifest}`);
      continue;
    }
    const manifestText = fs.readFileSync(pair.manifest, 'utf8');
    const manifest = parseManifestYaml(manifestText);
    const artifactName = path.basename(pair.artifact);
    const actualSize = fs.statSync(pair.artifact).size;
    const actualSha512 = sha512Of(pair.artifact);

    // 清单里找同名 url 条目
    const entry = manifest.files.find((f) => f.url === artifactName);
    if (!entry) {
      issues.push(`${pair.manifest}：清单无 ${artifactName} 条目（files url 不匹配）`);
      continue;
    }
    if (entry.size !== actualSize) {
      issues.push(`${artifactName}: 清单 size=${entry.size} vs 产物 ${actualSize}（不一致）`);
    }
    if (entry.sha512 !== actualSha512) {
      issues.push(`${artifactName}: 清单 sha512=${entry.sha512.slice(0, 16)}… vs 产物 ${actualSha512.slice(0, 16)}…（不一致）`);
    }
  }

  if (issues.length > 0) {
    console.error('[release-manifest] FAIL 清单与产物不一致（阻断上传）：');
    for (const i of issues) console.error('  - ' + i);
    process.exitCode = 1;
    return;
  }
  console.log(`[release-manifest] PASS（${pairs.length} 对 产物↔清单 sha512+size 逐条一致）`);
}

main();
