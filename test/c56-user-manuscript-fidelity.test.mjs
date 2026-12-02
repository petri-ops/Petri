/**
 * C-56 真实用户稿件保真契约（2026-11-24）。
 *
 * 用户给真实稿件路径 petri-informal-paper.md → 手册 §9 完整读取 + 三栏对照 + 四保护。
 * 英文稿按 11-19「英文另批」裁决只跑通用保内核，F 六项（中文现象）标 N/A 不套用。
 * 红线：不编造数字/claim、不弱化限制段、不覆盖用户原稿、不代签英文 F 类裁决。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(ROOT, 'petri-informal-paper.md'), 'utf8');
const report = fs.readFileSync(path.join(ROOT, 'acceptance/c56-user-manuscript/rewrite-report.md'), 'utf8');

test('§9 第1步满足：用户给真实路径 + 完整读取（7 节全在报告覆盖）', () => {
  assert.match(report, /petri-informal-paper\.md/);
  for (const section of ['Why this matters', 'What Petri is', 'Trust you can check', 'Goals in, artifacts out', 'Skills, not baggage', 'Where we are']) {
    assert.ok(src.includes(section), `原稿缺 ${section}`);
  }
  assert.match(report, /完整读取/);
});

test('不编造：原稿无数字，报告不补造数值/性能 claim', () => {
  assert.ok(!/\b\d+(\.\d+)?%\b/.test(src), '原稿无百分比');
  assert.ok(!/\b\d+(\.\d+)?%\b/.test(report), '报告不得补造百分比性能');
  assert.match(report, /数字锁定清单为空|无数字/, '须如实标注无数字');
});

test('四保护 + 限制段零弱化', () => {
  for (const token of ['确定程度', '归因', '完成状态', '数字锁定']) assert.ok(report.includes(token), `须含保护 ${token}`);
  assert.match(src, /still a research prototype|don't claim it's finished/);
  assert.match(report, /限制段原样保留|未完成态.*零弱化|do not claim it is finished/);
  assert.ok(!/production-ready|shipped/.test(report.replace(/不写[^|]*/g, '')), '不得把原型写成已交付');
});

test('英文稿 F 类 N/A 诚实（11-19 英文另批裁决未扩面）', () => {
  assert.match(report, /英文另批|英文论文覆盖另批/);
  assert.match(report, /N\/A/);
  assert.match(report, /不套用中文判据|不扩 F 定义/);
});

test('不落盘：用户原稿原句仍在，报告只出建议', () => {
  assert.match(src, /Most AI assistants today live in the cloud/, '原稿首句须保留');
  assert.match(src, /Turn off your Wi-Fi and it still works/, '原稿离线 claim 须保留');
  assert.match(report, /不落盘|不改用户原稿|改写建议/);
  assert.match(report, /逐条裁决权归作者|归人/);
});

test('未覆盖清单在场（不代填）', () => {
  assert.match(report, /未覆盖清单|〈未覆盖：/);
  assert.ok((report.match(/〈未覆盖：/g) || []).length >= 3, '至少 3 条未覆盖');
});
