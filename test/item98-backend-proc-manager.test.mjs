/**
 * item98 Wave 0B HK-01 — backend-proc-manager：重启时关旧 log stream + NODE_BIN 单源去重。
 *
 * 红测先行：旧 _createLogStream 直接覆盖 _logStreams[name]，旧 stream 永不 close（FD 泄漏）；
 * 同时本地复制了一份 core-utils.resolveNodeBin（平台分支镜像，双真相源）。
 */
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module from 'node:module';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src/main/backend-proc-manager.js');
const source = fs.readFileSync(SRC, 'utf8');
const KIT_SRC = path.join(ROOT, 'host/packages/electron-backend/src/backend-proc-manager.js');
const kitSource = fs.readFileSync(KIT_SRC, 'utf8');

test('HK-98-proc-1：NODE_BIN 走 core-utils 单源，不再本地镜像 resolveNodeBin', () => {
  assert.match(source, /const \{[^\n]*\bNODE_BIN\b[^\n]*\} = require\(["']\.\/core-utils(?:\.js)?["']\)/);
  assert.doesNotMatch(source, /function resolveNodeBinLocal\s*\(/);
  assert.doesNotMatch(source, /getNodeLocator/);
});

test('HK-98-proc-2：重建同名 log stream 前关闭旧 stream（FD 不泄漏）', () => {
  assert.match(kitSource, /_logStreams\[name\]/);
  // 必须存在「取旧 stream → end/destroy → 覆盖」的顺序，而不是裸覆盖。
  const createBlock = kitSource.slice(kitSource.indexOf('function _createLogStream'), kitSource.indexOf('function _writeLog'));
  assert.match(createBlock, /previous|\bold\b/, '取旧 stream 再关闭');
  assert.match(createBlock, /\.end\(|\.destroy\(/, '旧 stream 必须被关闭');
  const closeIdx = createBlock.search(/\.end\(|\.destroy\(/);
  const assignIdx = createBlock.indexOf('_logStreams[name] = stream');
  assert.ok(closeIdx >= 0 && assignIdx > closeIdx, '关闭必须发生在新 stream 覆盖之前');
});

test('HK-98-proc-3：行为验证——两次 spawn 触发两次建流，旧 stream 被 end', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'item98-proc-'));
  const previousDataDir = process.env.PETRI_LOCAL_DATA_DIR;
  process.env.PETRI_LOCAL_DATA_DIR = dir;
  const streams = [];
  const realCreateWriteStream = fs.createWriteStream;
  fs.createWriteStream = () => {
    const fake = { writes: [], ended: 0, write(text) { this.writes.push(text); }, end() { this.ended += 1; }, on() { return this; } };
    streams.push(fake);
    return fake;
  };
  const origLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'electron') {
      return { app: { isPackaged: false, getPath: () => dir, getAppPath: () => ROOT }, ipcMain: { handle() {} }, BrowserWindow: class {} };
    }
    if (request === 'child_process') {
      const real = origLoad.call(this, request, parent, isMain);
      return {
        ...real,
        spawn: () => {
          const child = new EventEmitter();
          child.pid = 4242;
          child.killed = false;
          child.stdout = new EventEmitter();
          child.stderr = new EventEmitter();
          child.kill = () => { child.killed = true; return true; };
          return child;
        },
      };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const mgr = require_(SRC);
    const first = mgr.rServerSupervisor.start('hk1');
    assert.equal(first.ok, true);
    // exit 77 = no-retry 绑定失败，supervisor 收桩且不排程重启，便于第二次 start。
    mgr.getProcs().rServerProc.emit('exit', 77, null);
    const second = mgr.rServerSupervisor.start('hk2');
    assert.equal(second.ok, true);
    assert.equal(streams.length, 2, '两次 spawn 各建一次 log stream');
    assert.equal(streams[0].ended, 1, '第一次的 log stream 必须已关闭');
    assert.equal(streams[1].ended, 0);
    mgr.rServerSupervisor.shutdown('teardown');
  } finally {
    Module._load = origLoad;
    fs.createWriteStream = realCreateWriteStream;
    if (previousDataDir === undefined) delete process.env.PETRI_LOCAL_DATA_DIR;
    else process.env.PETRI_LOCAL_DATA_DIR = previousDataDir;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
