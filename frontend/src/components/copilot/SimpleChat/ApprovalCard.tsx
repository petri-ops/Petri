// ============================================================
// ApprovalCard — Harness 自动校正批准卡 + 修复建议提示
//
// UI-305 P0.1 从 SimpleChat.tsx 尾部整簇平移（原 2211-2343 行），零行为变化。
// ApprovalRepairHint 仅被 ApprovalCard 使用，随卡同文件。
// ============================================================
import { unknownText } from '@/lib/unknownText';
import React from 'react';
import { Icon } from '@/components/icons/Icon';
import type { HarnessNextAction } from '@/lib/harness-client';
import type { ApprovalRepairState, PendingApproval } from './types';
import {
  formatHarnessRepair,
  formatHarnessWarning,
  formatHarnessDiagnosticIssue,
} from './formatHarness';

export function ApprovalCard({
  approval,
  repairState,
  onApprove,
  onReject,
  busy,
}: {
  approval: PendingApproval;
  repairState: ApprovalRepairState;
  onApprove: () => void;
  onReject: () => void;
  busy: boolean;
}): React.ReactElement {
  const control = approval.toolId?.startsWith('computer_');
  const repairItems = repairState.status === 'ready' ? repairState.repair.repairs || [] : [];
  const warningItems = repairState.status === 'ready' ? repairState.repair.warnings || [] : [];
  const diagnostics = repairState.status === 'ready' ? repairState.diagnostics : null;
  const nextActions = diagnostics?.nextActions || [];
  return (
    <div className="sc-approval-card">
      <div className="sc-approval-header">
        <div className="sc-approval-icon">
          <Icon name="shield" size={16} />
        </div>
        <div className="sc-approval-title-wrap">
          <div className="sc-approval-title">{control ? '确认桌面操作' : 'Harness 自动校正'}</div>
          <div className="sc-approval-sub">
            {approval.toolId || 'analysis'}{approval.toolJobId ? ` · ${approval.toolJobId}` : ''}
          </div>
        </div>
      </div>
      <div className="sc-approval-message">
        {control ? unknownText(approval.params?.summary || approval.toolId) : approval.message && !/确认参数|请确认|confirm/i.test(approval.message)
          ? approval.message
          : 'Harness 已接管参数校正，系统将自动启动该分析。'}
      </div>
      {!control && <ApprovalRepairHint
        state={repairState}
        repairItems={repairItems}
        warningItems={warningItems}
        nextActions={nextActions}
      />}
      <div className="sc-approval-risk">
        {control ? '请核对目标窗口和操作，仅本次有效。' : '正式分析会写入项目任务记录，并生成可复现的参数、输入和结果产物。'}
      </div>
      <div className="sc-approval-actions">
        <button
          type="button"
          className="petri-btn sc-approval-btn sc-approval-approve"
          onClick={onApprove}
          disabled={busy}
        >
          <Icon name="check" size={13} />
          {control ? '确认执行' : '开始'}
        </button>
        <button
          type="button"
          className="petri-btn sc-approval-btn sc-approval-cancel"
          onClick={onReject}
          disabled={busy}
        >
          <Icon name="x" size={13} />
          取消
        </button>
      </div>
    </div>
  );
}

function ApprovalRepairHint({
  state,
  repairItems,
  warningItems,
  nextActions,
}: {
  state: ApprovalRepairState;
  repairItems: Array<Record<string, unknown>>;
  warningItems: Array<Record<string, unknown>>;
  nextActions: HarnessNextAction[];
}): React.ReactElement | null {
  if (state.status === 'idle') return null;
  if (state.status === 'loading') {
    return <div className="sc-approval-harness">Harness 正在根据项目文件探测并校正参数…</div>;
  }
  if (state.status === 'skipped') {
    return <div className="sc-approval-harness sc-approval-harness-muted">{state.message}</div>;
  }
  if (state.status === 'error') {
    return <div className="sc-approval-harness sc-approval-harness-warning">Harness 建议暂不可用：{state.message}</div>;
  }
  const diagnostics = state.diagnostics || null;
  const diagnosticIssues = diagnostics?.issues || [];
  if (!repairItems.length && !warningItems.length && !diagnosticIssues.length) {
    return <div className="sc-approval-harness">Harness 已检查项目文件，当前参数无需自动修正。</div>;
  }
  const blocked = diagnostics?.status === 'blocked';
  const needsReview = diagnostics?.status === 'needs_review';
  return (
    <div className={`sc-approval-harness ${blocked ? 'sc-approval-harness-blocked' : ''}`}>
      <div className="sc-approval-harness-title">
        {blocked ? 'Harness 阻塞项' : needsReview ? 'Harness 需确认项' : 'Harness 参数建议'}
      </div>
      {repairItems.length > 0 && (
        <ul className="sc-approval-harness-list">
          {repairItems.slice(0, 4).map((item, index) => (
            <li key={`${unknownText(item.code || 'repair')}-${index}`}>{formatHarnessRepair(item)}</li>
          ))}
        </ul>
      )}
      {diagnosticIssues.length > 0 && (
        <ul className="sc-approval-harness-list">
          {diagnosticIssues.slice(0, 3).map((item, index) => (
            <li key={`${String(item.code || 'issue')}-${index}`}>{formatHarnessDiagnosticIssue(item)}</li>
          ))}
        </ul>
      )}
      {warningItems.length > 0 && (
        <div className="sc-approval-harness-warning">
          {warningItems.slice(0, 2).map((item) => formatHarnessWarning(item)).join('；')}
        </div>
      )}
      {nextActions.length > 0 && (
        <div className="sc-approval-harness-next">
          {nextActions.slice(0, 4).map((action) => action.label).join(' · ')}
        </div>
      )}
      {blocked && (
        <div className="sc-approval-harness-warning">
          当前参数暂不可执行，请先补齐文件、修正格式或配置运行时。
        </div>
      )}
    </div>
  );
}
