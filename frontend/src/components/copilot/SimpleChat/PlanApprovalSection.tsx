// BLOCK-55 P1/P3 — 计划批准卡 + 修订批准条（仅在有待批准内容时渲染）。
// JSX 子块自 SimpleChat.tsx 原样平移（DOM/文案/样式/交互零变化）。
import { Icon } from '@/components/icons/Icon';
import { petriEvents, dispatchPetriEvent } from '@/lib/events';
import { PlanApprovalCard } from './PlanApprovalCard';
import type { usePlanApprovalFlow } from './hooks/usePlanApprovalFlow';

type PlanFlow = ReturnType<typeof usePlanApprovalFlow>;

export function PlanApprovalSection({
  pendingPlan,
  planCardBusy,
  handlePlanApprove,
  setPendingPlan,
  pendingRevision,
  handleRevisionApprove,
}: Pick<
  PlanFlow,
  'pendingPlan' | 'planCardBusy' | 'handlePlanApprove' | 'setPendingPlan' | 'pendingRevision' | 'handleRevisionApprove'
>) {
  return (
    <>
      {pendingPlan && (
        <PlanApprovalCard
          plan={pendingPlan}
          busy={planCardBusy}
          onApprove={(action, options) => void handlePlanApprove(action, options)}
          onDismiss={() => setPendingPlan(null)} onOpenInTab={(planId) => dispatchPetriEvent(petriEvents.planSurfaceOpen, { planId })}
        />
      )}
      {pendingRevision && !pendingPlan && (
        <div className="sc-plan-revision-banner" role="status">
          <Icon name="git-branch" size={14} />
          <span className="sc-plan-revision-text">
            计划「{pendingRevision.title}」有待批准修订案 #{pendingRevision.revNo}
          </span>
          <button
            type="button"
            className="sc-plan-approval-btn sc-plan-approval-btn-primary"
            disabled={planCardBusy}
            onClick={() => void handleRevisionApprove()}
          >
            批准修订
          </button>
        </div>
      )}
    </>
  );
}
