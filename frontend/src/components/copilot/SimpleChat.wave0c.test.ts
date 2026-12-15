/**
 * item 99 / Wave 0C HK-01 — SimpleChat 补传 activeContextWindow。
 *
 * ContextBudgetButton 的 activeContextWindow prop 语义是「上次 active run 缓存的
 * 上下文窗口」，待机时用它显示有意义的分母。旧实现硬编码 `undefined`，该缓存
 * 通道从未接通。本测试为源码契约（SimpleChat 体量巨大，不做整树挂载）：
 *   HK-0C-SC-1：不再硬编码 undefined；
 *   HK-0C-SC-2：透传来自 useTokenBudgetState 的 activeContextWindow。
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const source = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/copilot/SimpleChat/SimpleChatComposer.tsx'),
  'utf8',
);

describe('item 99 / Wave 0C — SimpleChat activeContextWindow 接线', () => {
  it('HK-0C-SC-1：ContextBudgetButton 不再硬编码 activeContextWindow={undefined}', () => {
    expect(source).not.toMatch(/activeContextWindow=\{undefined\}/);
  });

  it('HK-0C-SC-2：把 useTokenBudgetState 的 activeContextWindow 透传给按钮', () => {
    expect(source).toMatch(/activeContextWindow=\{tokenBudgetState\.activeContextWindow\}/);
    expect(source).toMatch(/useTokenBudgetState\(\)/);
  });
});
