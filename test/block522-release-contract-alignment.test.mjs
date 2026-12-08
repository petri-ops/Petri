/**
 * BLOCK-522 W4 HK-01 — 发布契约与 v0.0.5 实际发布对齐。
 *
 * 背景：README 与 GitHub Release 已声明 v0.0.5 双平台发布，但 release-contract.json
 * 仍写 v0.1.0-beta / 生信 tagline / 「no real Runtime artifact yet」，属发布口径单源漂移。
 * 纪律：未签名/未公证前 supported 一律保持 false，不伪造 runtimeArtifact 字段。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const contract = JSON.parse(read('release-contract.json'));

// W7-OUTBOX（2026-12-08）：版本 bump 0.0.6→0.0.7（W7-09/W7-14 跟进项进包）；channel 仍 beta（不冒充 GA）
test('契约版本与准备发布 tag 一致（0.0.7）；channel 保持 beta（不冒充 GA）', () => {
  assert.equal(contract.version, '0.0.7');
  assert.equal(contract.channel, 'beta');
});

test('tagline 对齐 BLOCK-339 人设一句话，去生信口径', () => {
  for (const term of ['本地主权', '全链可审计', '证据自证']) {
    assert.ok(contract.tagline.includes(term), `tagline 须含人设要素: ${term}`);
  }
  assert.ok(!contract.tagline.includes('全组学'), 'tagline 不得保留已退役的生信口径');
  assert.ok(!contract.tagline.includes('内置全组学'), 'tagline 不得声称内核内置领域包');
});

test('三平台 supported 保持 false；reason 如实登记 v0.0.5 已发布但未签名/未公证', () => {
  assert.equal(contract.platforms.length, 3);
  for (const p of contract.platforms) {
    assert.equal(p.supported, false, `${p.id}: 未签名前 supported 不得翻 true`);
    assert.ok(/v0\.0\.5/.test(p.reason), `${p.id}: reason 须登记已发布版本 v0.0.5`);
    assert.ok(/未签名|unsigned/i.test(p.reason), `${p.id}: reason 须如实说明未签名`);
  }
});

test('knownLimits 不再声称「Windows preview / 无真实 artifact」', () => {
  assert.ok(!contract.knownLimits.some((s) => /Windows is preview only/i.test(s)), 'Windows 已发布，preview 口径过期');
  assert.ok(contract.knownLimits.some((s) => /未签名|unsigned/i.test(s)), '须保留未签名限制');
});

test('docs/releases/v0.0.5.md 登记真实产物、校验和入口与首次打开方式', () => {
  const doc = read('docs/releases/v0.0.5.md');
  for (const asset of [
    'Petri-0.0.5-arm64.dmg',
    'Petri-0.0.5-x64.dmg',
    'Petri-0.0.5-x64.exe',
    'SHA256SUMS-mac.txt',
    'SHA256SUMS-win.txt',
  ]) {
    assert.ok(doc.includes(asset), `发布说明须含真实产物: ${asset}`);
  }
  assert.ok(/未签名|unsigned/i.test(doc), '发布说明须写未签名限制');
  assert.ok(/Gatekeeper|右键/.test(doc), '发布说明须写首次打开方式');
});
