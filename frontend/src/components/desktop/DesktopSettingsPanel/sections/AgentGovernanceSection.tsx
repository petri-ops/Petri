import React from 'react';
import { AgentRulesPanel } from './AgentRulesPanel';
import { MemoryPanel } from './MemoryPanel';
import { ToolApprovalPanel } from './ToolApprovalPanel';
import { RuntimePolicyPanel } from './RuntimePolicyPanel';
import { GuardAckHistoryPanel } from '@/components/copilot/SimpleChat/GuardAckCard';

interface Props {
  versionKey: number;
}

/**
 * AgentGovernanceSection — 设置页 IA v3「Agent 与记忆」分区（UI-815）。
 *
 * 将规则、长期记忆（自旧 AuditTabs 提升为主屏可见）与工具审批/策略收敛至一处；
 * 低频的审批历史记录保持默认折叠。
 */
export function AgentGovernanceSection({ versionKey }: Props): React.ReactElement {
  return (
    <>
      <section className="petri-settings-section petri-settings-section--soft">
        <div className="petri-settings-section__heading">
          <h3>用户规则</h3>
        </div>
        <div className="petri-settings-group">
          <AgentRulesPanel />
        </div>
      </section>
      <section className="petri-settings-section petri-settings-section--soft">
        <div className="petri-settings-section__heading">
          <h3>长期记忆</h3>
        </div>
        <div className="petri-settings-group">
          <MemoryPanel />
        </div>
      </section>
      <section className="petri-settings-section petri-settings-section--soft">
        <div className="petri-settings-section__heading">
          <h3>工具审批与编排</h3>
        </div>
        <div className="petri-settings-group">
          <ToolApprovalPanel />
          <RuntimePolicyPanel key={`runtime-policy-${versionKey}`} />
        </div>
      </section>
      <section className="petri-settings-section">
        <div className="petri-settings-section__heading">
          <h3>审计记录</h3>
        </div>
        <div className="petri-settings-group">
          <details className="petri-settings-advanced-details" data-testid="governance-audit-fold">
            <summary>审批记录</summary>
            <GuardAckHistoryPanel />
          </details>
        </div>
      </section>
    </>
  );
}
