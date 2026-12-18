#!/usr/bin/env node
/**
 * RUNTIME-HOTSWAP P3 — 候选槽启动自检（candidate probe）。
 *
 * 由 main 进程以 `NODE_BIN <slot>/server/runtime-probe.js` 执行：
 *   - 不连 DB、不绑业务端口、不写用户数据（纯读 + 内存加载）；
 *   - 校验槽内 12 个包 package.json 可读、`std/atomic-file` 与
 *     `kernel-sdk-ts/protocol` 可加载、PROTOCOL_VERSION 可读；
 *   - 成功向 stdout 输出单行 `__PETRI_RUNTIME_PROBE__ {json}` 并 exit 0，
 *     任何失败输出 `{ok:false,error,detail}` 并 exit 1。
 */
const fs = require('fs');
const path = require('path');

const MARKER = '__PETRI_RUNTIME_PROBE__';
const PACKAGE_DIRS = [
  'kernel',
  'kernel-adapters',
  'kernel-cli',
  'kernel-sdk-ts',
  'shared-config',
  'std',
  'host-policy',
  'host-protocol',
  'host-run-state',
  'host-runtime',
  'host-sdk',
  'host-tools',
];

function finish(payload, code) {
  process.stdout.write(`${MARKER} ${JSON.stringify(payload)}\n`);
  process.exit(code);
}

(function main() {
  const packagesDir = path.join(__dirname, '..', 'host', 'packages');
  const entries = [];
  for (const dir of PACKAGE_DIRS) {
    let pkg;
    try {
      pkg = JSON.parse(fs.readFileSync(path.join(packagesDir, dir, 'package.json'), 'utf8'));
    } catch (e) {
      finish({ ok: false, error: 'package_json_unreadable', detail: `${dir}: ${e.message}` }, 1);
      return;
    }
    if (!pkg || typeof pkg.name !== 'string' || !pkg.name || typeof pkg.version !== 'string') {
      finish({ ok: false, error: 'package_json_invalid', detail: dir }, 1);
      return;
    }
    entries.push([dir, { name: pkg.name, version: pkg.version }]);
  }
  const packages = Object.fromEntries(entries);
  let atomic;
  let protocol;
  try {
    atomic = require(path.join(packagesDir, 'std', 'atomic-file.js'));
  } catch (e) {
    finish({ ok: false, error: 'std_load_failed', detail: e.message }, 1);
    return;
  }
  if (typeof atomic.atomicWriteJson !== 'function') {
    finish({ ok: false, error: 'std_export_missing', detail: 'atomicWriteJson' }, 1);
    return;
  }
  try {
    protocol = require(path.join(packagesDir, 'kernel-sdk-ts', 'protocol.js'));
  } catch (e) {
    finish({ ok: false, error: 'protocol_load_failed', detail: e.message }, 1);
    return;
  }
  if (protocol.PROTOCOL_VERSION === undefined || protocol.PROTOCOL_VERSION === null || protocol.PROTOCOL_VERSION === '') {
    finish({ ok: false, error: 'protocol_version_missing', detail: 'PROTOCOL_VERSION' }, 1);
    return;
  }
  finish({ ok: true, packages, protocolVersion: protocol.PROTOCOL_VERSION }, 0);
})();
