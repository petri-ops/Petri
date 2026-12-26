/**
 * UI-706（BLOCK-455 D6/D7）+ UI-707（BLOCK-456）— API Endpoint 主表简化契约（红绿先行）。
 *
 * 主表 11 列 → 8 列 → 7 列（协议/供应商/Base URL/Key/默认模型/连通性/删除）+ 行首展开钮；
 * 「思考/视觉/向量」能力位与「选择器/默认思考」全部移入行详情（EndpointRowDetail），
 * 能力声明模型级化（modelCapabilities 覆写 > 渠道兜底）；
 * BLOCK-456 上下文列退役——上下文窗口跟具体模型走（聊天模型菜单行悬停抽屉）。
 * 源码契约沿用 UI-703 先例（完整面板渲染依赖大量 IPC/store，文本断言更稳）。
 * 宽表头可达性（1146px 容器阈值 + 1180px 豁免）由 settings-redesign.models-exemption.test.ts 锁定，
 * 本契约只要求主表 min-width 不高于阈值。
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../../../../');
const panelSrc = readFileSync(resolve(ROOT, 'frontend/src/components/desktop/DesktopSettingsPanel.tsx'), 'utf8');
const cardSrc = readFileSync(resolve(ROOT, 'frontend/src/components/desktop/DesktopSettingsPanel/EndpointCard.tsx'), 'utf8');
const cardCssSrc = readFileSync(resolve(ROOT, 'frontend/src/components/desktop/DesktopSettingsPanel/EndpointCards.module.css'), 'utf8');
const cssSrc = readFileSync(resolve(ROOT, 'frontend/src/components/desktop/desktop.css'), 'utf8');

describe('UI-706/UI-707/UI-816 API Endpoint 卡片化 + 详情抽屉', () => {
  it('主视图不再出现 思考/视觉/向量/上下文 列（能力入详情抽屉；上下文跟模型走）', () => {
    for (const src of [panelSrc, cardSrc]) {
      expect(src).not.toContain('<span>思考</span>');
      expect(src).not.toContain('<span>视觉</span>');
      expect(src).not.toContain('<span>向量</span>');
      expect(src).not.toContain('<span>上下文</span>');
      expect(src).not.toContain('ContextWindowScale');
    }
    expect(cardSrc).toContain('测试连接');
  });

  it('主视图不再直挂能力开关/选择器控件，改由 EndpointCard 展开抽屉承载 EndpointRowDetail', () => {
    expect(panelSrc).not.toContain('ModelSelectorControls');
    expect(panelSrc).not.toContain('<EndpointCapabilityToggle');
    expect(panelSrc).toContain('<EndpointCard');
    expect(cardSrc).toContain('<EndpointRowDetail');
    expect(cardSrc).toContain('aria-expanded');
  });

  it('角色绑定不再挂在模型面板，向量绑定迁至知识空间', () => {
    expect(panelSrc).not.toContain('VisionRoleBinding');
    expect(panelSrc).not.toContain('<EmbeddingRoleBinding');
    const knowledgePanelSrc = readFileSync(
      resolve(ROOT, 'frontend/src/components/workspace-panels/EmbeddingRoleBindingPanel.tsx'),
      'utf8',
    );
    expect(knowledgePanelSrc).toContain('<EmbeddingRoleBinding');
  });

  it('UI-816 卡片布局：2 列自适应表单网格取代拥挤 8 列横表，无横向最小宽强制', () => {
    expect(panelSrc).not.toContain('petri-endpoint-list-header');
    expect(cardCssSrc).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(cardCssSrc).toContain('.detailDrawer');
  });

  it('行详情样式在场（控件行 + 逐模型能力表）', () => {
    expect(cssSrc).toContain('.petri-endpoint-card__detail');
    expect(cssSrc).toContain('.petri-endpoint-detail__controls');
    expect(cssSrc).toContain('.petri-endpoint-detail__models');
  });
});