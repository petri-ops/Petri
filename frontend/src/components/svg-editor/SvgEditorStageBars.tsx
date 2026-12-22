/**
 * SvgEditorStageBars.tsx — 画布上方浮层条（版本对比 / 渲染回验 / agent 提案 / 脱敏提示）。
 * 自 SvgEditorViewer.tsx 抽出（LARGE-FILE-OPT W2C，纯结构抽取零视觉改动）。
 */

import button from '../ui/controls/button.module.css';
import styles from './SvgEditorViewer.module.css';
import { opLabel } from './svgChangeList';
import type {
  SvgCompareState,
  SvgProposalState,
  SvgRenderCheckState,
} from './svgEditorViewerHelpers';

interface StageBarsProps {
  compare: SvgCompareState | null;
  onCompareOpacityChange: (opacity: number) => void;
  onCloseCompare: () => void;
  renderCheck: SvgRenderCheckState | null;
  onAskRenderCheck: () => void;
  onCloseRenderCheck: () => void;
  proposal: SvgProposalState | null;
  onAcceptProposal: (only?: number) => void;
  onRejectProposal: () => void;
  removed: number;
}

export function SvgEditorStageBars({
  compare,
  onCompareOpacityChange,
  onCloseCompare,
  renderCheck,
  onAskRenderCheck,
  onCloseRenderCheck,
  proposal,
  onAcceptProposal,
  onRejectProposal,
  removed,
}: StageBarsProps) {
  return (
    <>
      {compare ? (
        <div className={styles.proposalBar} data-testid="svg-editor-compare">
          <span className={styles.proposalTitle}>版本对比 · {compare.revision.slice(-24)}</span>
          <div className={styles.fieldRow}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={compare.opacity}
              data-attr="compare-opacity"
              aria-label="对比层透明度"
              onChange={(event) => onCompareOpacityChange(Number(event.target.value))}
            />
            <span className={styles.changeKind}>{Math.round(compare.opacity * 100)}%</span>
          </div>
          <div className={styles.rowActions}>
            <button type="button" className={button.ghost} data-action="compare-close" onClick={onCloseCompare}>关闭对比</button>
          </div>
        </div>
      ) : null}
      {renderCheck ? (
        <div className={styles.proposalBar} data-testid="svg-editor-render-check">
          <span className={styles.proposalTitle}>渲染回验快照（{renderCheck.width}×{renderCheck.height}）</span>
          <img
            className={styles.renderCheckPreview}
            src={renderCheck.png}
            alt="当前视图渲染快照"
            data-testid="svg-editor-render-check-img"
          />
          <div className={styles.rowActions}>
            <button type="button" className={button.ghost} data-action="render-check-ask" onClick={onAskRenderCheck}>请 agent 回验</button>
            <button type="button" className={button.ghost} data-action="render-check-close" onClick={onCloseRenderCheck}>关闭</button>
          </div>
        </div>
      ) : null}
      {proposal ? (
        <div className={styles.proposalBar} data-testid="svg-editor-proposal">
          <span className={styles.proposalTitle}>agent 提案（{proposal.ops.length} 项 op）</span>
          <div className={styles.proposalOps}>
            {proposal.ops.map((op, i) => (
              <div key={i} className={styles.changeRow}>
                <span className={styles.changeLabel} title={opLabel(op)}>{opLabel(op)}</span>
                <button type="button" className={button.ghost} data-action={`proposal-accept-${i}`} onClick={() => onAcceptProposal(i)}>接受</button>
              </div>
            ))}
          </div>
          <div className={styles.rowActions}>
            <button type="button" className={button.ghost} data-action="proposal-accept-all" onClick={() => onAcceptProposal()}>全部接受</button>
            <button type="button" className={button.ghost} data-action="proposal-reject" onClick={onRejectProposal}>拒绝</button>
          </div>
        </div>
      ) : null}
      {removed > 0 ? (
        <div className={styles.warn} data-testid="svg-editor-sanitized">
          视图已脱敏 {removed} 处（script/事件属性/危险链接）；真值未被删除。
        </div>
      ) : null}
    </>
  );
}
