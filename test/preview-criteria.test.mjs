// A4 四档观感预审 — HK-01 红绿先行消费测试。
// 用户裁决「可以的 冲」= 授权四档整体观感预审闭环（≤3 轮、仅呈现面）。
// 判据来自偏好原话「简单文字少，布局和谐」+ 艺术指导 Q1–Q5。
// 材料必须含：四档清单、五条逐条判据、轮次上限、仅呈现面边界、证据路径、签字条件。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../acceptance/a4-harmony-preview');
const CRITERIA = path.join(DIR, 'CRITERIA.md');
const LIVE = path.join(DIR, 'round1/a4-harmony-preview-live-darwin.json');
function checkCriteria(m) {
  for (const tag of ['P1', 'P2', 'P3', 'P4', 'P5']) assert.ok(m.includes(tag), `missing ${tag}`);
}
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');

describe('A4 harmony preview criteria', () => {
  it('criteria material exists and lists all four harmony accents', () => {
    const m = read(CRITERIA);
    assert.ok(m.length > 100, 'criteria material missing');
    for (const id of ['paper-vermilion', 'celadon-ink', 'ultramarine-brass', 'indigo-mist']) {
      assert.ok(m.includes(id), `missing accent ${id}`);
    }
  });

  it('carries the five per-acceptance criteria from user preference', () => {
    const m = read(CRITERIA);
    checkCriteria(m);
    assert.match(m, /简单文字少/);
    assert.match(m, /布局和谐/);
  });

  it('declares ≤3 rounds and presentation-only boundary', () => {
    const m = read(CRITERIA);
    assert.match(m, /≤\s*3\s*轮|最多\s*3\s*轮/);
    assert.match(m, /仅呈现面|不改功能/);
  });

  it('requires per-accent screenshots as evidence', () => {
    const m = read(CRITERIA);
    assert.match(m, /round1/);
    assert.match(m, /\.png/);
  });

  // 一次性取证脚本已退役，检查留存的实机断言。
  it('all four accents and surfaces passed distinctness checks', () => {
    const live = JSON.parse(read(LIVE));
    assert.equal(live.allPass, true);
    const passed = new Set(live.assertions.filter(a => a.pass === true).map(a => a.name));
    assert.equal(passed.size, 46);
    assert.equal(live.assertions.length, passed.size);
    for (const id of ['paper-vermilion', 'celadon-ink', 'ultramarine-brass', 'indigo-mist']) {
      assert.ok(passed.has(`P3_${id}_accent_applied`));
      assert.ok(passed.has(`P3_${id}_surface_applied`));
    }
    assert.ok(passed.has('four_accents_distinct'));
    assert.ok(passed.has('four_surfaces_distinct'));
  });

  it('criteria require offscreen capture and exclude the main window', () => {
    assert.match(read(CRITERIA), /9223 离屏.*绝不碰用户主窗 9222.*绝不开可见窗/);
  });

  it('tamper negative: dropping a criterion fails closed', () => {
    assert.throws(() => checkCriteria(read(CRITERIA).replaceAll('P5', 'P-X')), /missing P5/);
  });
});
