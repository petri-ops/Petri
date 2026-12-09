/**
 * W11-04 — 测试实例验收面尺寸契约固化 + 截图基座加固：
 *
 * 审查报告（2026-12-06）称「隐藏窗内容视口实测 1602×1000，不是 UI-410 设定的
 * 1280×800」——实机复现（2026-12-09 探针）证实这是**两层设计的误读**：
 *   - 窗口外框 = 1280×800（UI-410 设定生效；outerWidth 实测 1300×811=外框+chrome）；
 *   - 内容 = UI-412 固定逻辑视口 1600×1000（用户裁决「窗口拖拽应该是缩放」：
 *     布局恒按 1600×1000 渲染，窗口缩放由 zoomFactor=min(w/1600, h/1000)=0.8
 *     等比吸收，CSS 视口宽恒 1600、响应式断点永不触发）——CDP innerWidth 实测
 *     1602×1000 即该逻辑视口。
 * 两层尺寸均系用户裁决，自洽且在位。本契约固化三件套防再误报。
 *
 * 截图超时：当前环境不可复现（fromSurface=true 2/2 OK 2.5-3.1s；fromSurface=false
 * 全败「Unable to capture screenshot」——隐藏窗无合成帧，正确模式即 true）。
 * lib.cjs 已显式锁定 fromSurface:true + 一次重试。HK-01 豁免登记：本契约是
 * 现状设计的固化（无行为变化），红绿由实测探针证据承担（见 acceptance）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('W11-04 测试实例两层尺寸三件套在位（UI-410 外框 + UI-412 逻辑视口）', () => {
  const src = read('src/main/_window-create.js');
  // UI-410：测试实例覆盖窗口尺寸 1280×800（排在默认尺寸之后，后键胜出）
  assert.ok(src.includes('testWindowSize.width = 1280'), 'UI-410 外框 1280 在位');
  assert.ok(src.includes('testWindowSize.height = 800'), 'UI-410 外框 800 在位');
  // UI-412：固定逻辑视口 + zoomFactor 等比吸收
  assert.ok(src.includes('const TEST_BASE_WIDTH = 1600'), 'UI-412 逻辑视口宽 1600 在位');
  assert.ok(src.includes('const TEST_BASE_HEIGHT = 1000'), 'UI-412 逻辑视口高 1000 在位');
  assert.ok(
    src.includes('setZoomFactor(Math.min(w / TEST_BASE_WIDTH, h / TEST_BASE_HEIGHT))'),
    'zoomFactor 等比吸收在位',
  );
  // 覆盖确实作用于测试实例且排在默认尺寸之后（后键胜出语义）
  const spreadIdx = src.indexOf('...(IS_TEST_INSTANCE ? { ...testWindowBounds, ...testWindowSize } : {})');
  const defaultIdx = src.indexOf('width: 1600');
  assert.ok(spreadIdx > defaultIdx, '测试实例覆盖必须排在默认尺寸之后（后键胜出）');
});

test('W11-04 dev-verify 截图基座：fromSurface 显式 true + 一次重试', () => {
  const lib = read('.agents/skills/petri-dev-infra/dev-verify/lib.cjs');
  assert.ok(lib.includes('fromSurface: true'), 'fromSurface 显式锁定正确模式');
  const fn = lib.slice(lib.indexOf('async function screenshotPng'), lib.indexOf('async function screenshotPng') + 2200);
  assert.ok(fn.includes('attempt <= 2'), '一次自动重试在位');
  // 不允许 fromSurface=false 混入（隐藏窗实测必败）
  assert.ok(!fn.includes('fromSurface: false'), '不得回退到 fromSurface=false');
});
