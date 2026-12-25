// ============================================================
// LoopStatusPanel — Agent 任务循环状态面板
//
// UI-305 P0.1 从 SimpleChat.tsx 尾部整簇平移（原 2055-2111 行），零行为变化。
// 折叠摘要显示循环状态 + 轮次；展开列出各轮公开结论（不含隐藏推理）。
// ============================================================
import React, { useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { deriveLoopDisplay, loopDecisionLabel } from '@/lib/loop-client';
import type { ConversationLoopState } from '../conversationRunStore';
import { compactStageConclusion } from './helpers';

// 模板套话（petri-kernel run-persistence.js 无文字进度时的兜底）——不作用户可见信息，也不允许连刷 N 遍。
const BOILERPLATE_CONCLUSION_RE = /^本阶段已完成\s*\d+\s*项操作，继续推进。$/;

function isMeaningfulConclusion(text: string | null | undefined): text is string {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  return Boolean(trimmed) && !BOILERPLATE_CONCLUSION_RE.test(trimmed);
}

export function LoopStatusPanel({
  loop,
  pending,
}: {
  loop: ConversationLoopState;
  pending: boolean;
}): React.ReactElement | null {
  const [expanded, setExpanded] = useState(false);
  const display = deriveLoopDisplay(loop, pending);
  // UI-437 v5.17 — completed 态不渲染（用户裁决「已完成条没用就取消」）：
  // 「已完成 · N 轮 · 一句套话」与时间线运行摘要行（执行工具 N 次 · X 轮 · 耗时）
  // 和紧随的回答正文三重冗余，且永久驻留会话。运行中/重试中/已阻断/已取消/
  // 等待中仍渲染——实时反馈与失败可见性才是本面板的真实价值。
  if (display.status === 'completed') return null;
  const iterations = loop.iterations || [];
  // Only surface public conclusions — never hidden reasoning. Drop backend
  // boilerplate filler and collapse consecutive duplicates so the list stays scannable.
  const conclusions: typeof iterations = [];
  for (const it of iterations) {
    if (!isMeaningfulConclusion(it.publicConclusion)) continue;
    const text = it.publicConclusion.trim();
    const prev = conclusions[conclusions.length - 1];
    if (prev && prev.publicConclusion?.trim() === text) continue;
    conclusions.push(it);
  }
  const latestText = isMeaningfulConclusion(loop.latestConclusion)
    ? loop.latestConclusion
    : conclusions[conclusions.length - 1]?.publicConclusion || null;

  const isRunning = display.status === 'running';

  return (
    <div className={`sc-loop-panel sc-loop-tone-${display.tone}`} aria-label="任务循环状态">
      <button
        type="button"
        className="sc-loop-summary"
        aria-expanded={conclusions.length > 0 ? expanded : undefined}
        aria-controls={conclusions.length > 0 ? 'sc-loop-iterations' : undefined}
        aria-label={conclusions.length === 0 ? display.label : expanded ? '收起循环详情' : '展开循环详情'}
        onClick={conclusions.length > 0 ? () => setExpanded((current) => !current) : undefined}
      >
        {isRunning ? (
          <svg
            className="sc-loop-spinner"
            data-testid="loop-running-spinner"
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="none"
            role="img"
            aria-label={display.label}
          >
            <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.75" />
            <path d="M8 2a6 6 0 0 1 6 6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
        ) : (
          <span className="sc-loop-status-dot" aria-hidden="true" />
        )}
        {(!isRunning || !latestText) && (
          <span className="sc-loop-status-label">{isRunning ? '处理中' : display.label}</span>
        )}
        {!isRunning && display.attempts > 0 && (
          <span className="sc-loop-attempts">· {display.attempts} 轮</span>
        )}
        {latestText && (
          <span className="sc-loop-latest">
            {isRunning ? compactStageConclusion(latestText, 80) : `· ${compactStageConclusion(latestText, 80)}`}
          </span>
        )}
        {conclusions.length > 0 && <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={13} />}
      </button>
      {expanded && conclusions.length > 0 && (
        <div className="sc-loop-iterations">
          {conclusions.map((it) => (
            <div
              key={it.iterationId}
              className={`sc-loop-iteration sc-loop-iteration-${it.status}`}
            >
              <span className="sc-loop-iteration-seq" aria-hidden="true">#{it.sequence}</span>
              {it.decision !== 'continue' && loopDecisionLabel(it.decision) && (
                <span className="sc-loop-iteration-decision">{loopDecisionLabel(it.decision)}</span>
              )}
              <span className="sc-loop-iteration-conclusion">
                {compactStageConclusion(it.publicConclusion, 200)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
