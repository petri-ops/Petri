/**
 * GENUI-CROSS-SESSION-PATH-2026-12-25 回归门禁。
 *
 * 事故：带会话状态（分叉/恢复）时，之前会话渲染过的内嵌绘图消失。
 * 根因：resolveFragmentPath 的 basename 回退命中他会话目录时 renameSync 把整个目录
 * 改名搬到自己名下 → 源会话 scheme 协议按旧路径读盘 404。
 *
 * 契约：跨会话命中一律只读（shared=true），绝不 rename 他会话目录；
 * 回退结果仍须落在 <workspace>/.petri/gen-ui 根内（realpath 防符号链接逃逸）。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  resolveFragmentPath,
  resolveScopedFragment,
  assertInsideGenUiRoot,
} = require('../src/main/gen-ui/paths.js');

function makeWorkspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-genui-x-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function writeFragment(workspace, conversationId, name, body = '<div>ok</div>') {
  const dir = path.join(workspace, '.petri', 'gen-ui', conversationId);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, body, 'utf8');
  return file;
}

test('跨会话回退只读命中：绝不 rename 他会话目录', (t) => {
  const workspace = makeWorkspace(t);
  const sourceFile = writeFragment(workspace, 'conv_source-a', 'chart.html', '<h1>销售柱状图</h1>');
  const sourceDir = path.dirname(sourceFile);

  const outcome = resolveFragmentPath({
    workspacePath: workspace,
    conversationId: 'conv_fork-b',
    filePath: 'chart.html',
  });

  assert.ok(outcome, 'basename 回退应命中源会话文件');
  assert.equal(fs.realpathSync(outcome.path), fs.realpathSync(sourceFile));
  assert.equal(outcome.repaired, false);
  assert.equal(outcome.shared, true);
  assert.ok(fs.existsSync(sourceDir), '源会话目录必须原地保留');
  assert.ok(fs.existsSync(sourceFile), '源会话文件必须原地保留');
  assert.equal(fs.existsSync(path.join(workspace, '.petri', 'gen-ui', 'conv_fork-b')), false, '不得凭空改出规范会话目录');
});

test('分叉会话复制消息原文：指令自带绝对路径直读源会话目录', (t) => {
  const workspace = makeWorkspace(t);
  const sourceFile = writeFragment(workspace, 'conv_source-a', 'chart.html', '<h1>销售柱状图</h1>');

  const resolved = resolveScopedFragment({
    workspacePath: workspace,
    conversationId: 'conv_fork-b',
    filePath: sourceFile,
  });

  assert.equal(resolved.path, fs.realpathSync(sourceFile));
  assert.equal(resolved.shared, true);
  assert.ok(fs.existsSync(sourceFile), '源会话文件必须原地保留');
  assert.equal(fs.existsSync(path.join(workspace, '.petri', 'gen-ui', 'conv_fork-b')), false);
});

test('同会话规范位直查不受影响（shared=false）', (t) => {
  const workspace = makeWorkspace(t);
  const ownFile = writeFragment(workspace, 'conv_a', 'own.html', '<div>own</div>');

  const resolved = resolveScopedFragment({
    workspacePath: workspace,
    conversationId: 'conv_a',
    filePath: 'own.html',
  });

  assert.equal(resolved.path, fs.realpathSync(ownFile));
  assert.equal(resolved.shared, false);
});

test('gen-ui 根包含校验拒绝根外路径', (t) => {
  const workspace = makeWorkspace(t);
  writeFragment(workspace, 'conv_a', 'ok.html');
  const outside = path.join(workspace, 'secret.html');
  fs.writeFileSync(outside, 'secret', 'utf8');

  assert.throws(
    () => assertInsideGenUiRoot(workspace, outside),
    (error) => error.code === 'outside-scope',
  );
});

test('gen-ui 根包含校验拒绝符号链接逃逸', (t) => {
  const workspace = makeWorkspace(t);
  const dir = path.join(workspace, '.petri', 'gen-ui', 'conv_a');
  fs.mkdirSync(dir, { recursive: true });
  const outside = path.join(workspace, 'secret.html');
  fs.writeFileSync(outside, 'secret', 'utf8');
  const link = path.join(dir, 'link.html');
  fs.symlinkSync(outside, link);

  assert.throws(
    () => assertInsideGenUiRoot(workspace, link),
    (error) => error.code === 'outside-scope',
  );
});

test('根外绝对路径不得经回退解析放行', (t) => {
  const workspace = makeWorkspace(t);
  writeFragment(workspace, 'conv_a', 'ok.html');
  const outside = path.join(workspace, 'secret.html');
  fs.writeFileSync(outside, 'secret', 'utf8');

  assert.throws(
    () => resolveScopedFragment({
      workspacePath: workspace,
      conversationId: 'conv_fork-b',
      filePath: outside,
    }),
    (error) => error.code === 'outside-scope' || error.code === 'file-not-found',
  );
});

test('静态防回归：paths.js 不再含 renameSync', () => {
  const src = fs.readFileSync(new URL('../src/main/gen-ui/paths.js', import.meta.url), 'utf8');
  assert.equal(/\brenameSync\b/.test(src), false, 'resolveFragmentPath 不得再 rename 任何目录');
});
