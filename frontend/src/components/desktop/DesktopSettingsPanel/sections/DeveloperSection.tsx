import React from 'react';
import { ExperimentalFeaturesSection } from '@/components/settings/ExperimentalFeaturesSection';
import { TerminalPanel } from '@/pages/project-workspace/TerminalPanel';
import type { useBackendStatus } from '@/components/backend/BackendStatusProvider';
import { SettingsField } from '../SettingsField';
import { NetworkSection } from './NetworkSection';
import { UsageResourcePanel } from './UsageResourcePanel';
import { HarnessEnvironment } from './HarnessEnvironment';
import { RuntimeEvolutionPanel } from './RuntimeEvolutionPanel';
import { DiagnosticsFold } from './DiagnosticsFold';
import { ExportDiagnostic } from './ExportDiagnostic';
import { LessonEvidencePanel } from './LessonEvidencePanel';

type AgentWorkbenchFlagBridge = React.ComponentProps<typeof ExperimentalFeaturesSection>['bridge'];

interface Props {
  versionKey: number;
  backendStatus: ReturnType<typeof useBackendStatus>;
  diagnosticsOpen: boolean;
  onToggleDiagnostics: (nextOpen: boolean) => void;
  agentWorkbenchFlagsBridge?: AgentWorkbenchFlagBridge;
}

/**
 * DeveloperSection — 设置页 IA v3「开发者与诊断」高级分区（UI-815 / UI-817）。
 *
 * 集中承载低频网络代理、本机环境、运行时槽位与内部诊断面；
 * 诊断/实验/证据默认折叠（`?section=diagnostics` 自动展开诊断块）。
 */
export function DeveloperSection({
  versionKey,
  backendStatus,
  diagnosticsOpen,
  onToggleDiagnostics,
  agentWorkbenchFlagsBridge,
}: Props): React.ReactElement {
  return (
    <>
      <NetworkSection />
      <section className="petri-settings-section">
        <div className="petri-settings-section__heading">
          <h3>环境与诊断</h3>
        </div>
        <div className="petri-settings-group">
          <details className="petri-settings-advanced-details" data-testid="developer-env-fold">
            <summary>本机资源与环境</summary>
            <UsageResourcePanel />
            <HarnessEnvironment />
          </details>
          <details className="petri-settings-advanced-details" data-testid="runtime-evolution-fold">
            <summary>运行时槽与自进化控制</summary>
            <RuntimeEvolutionPanel />
          </details>
          <DiagnosticsFold open={diagnosticsOpen} onToggle={onToggleDiagnostics}>
            <TerminalPanel backendStatus={backendStatus} active={diagnosticsOpen} />
            <SettingsField icon="download" label="诊断日志" trailing hint="导出本地诊断信息用于排查问题">
              <ExportDiagnostic />
            </SettingsField>
          </DiagnosticsFold>
          <details className="petri-settings-advanced-details">
            <summary>实验特性</summary>
            <ExperimentalFeaturesSection
              key={`experimental-${versionKey}`}
              bridge={agentWorkbenchFlagsBridge}
              showHeading={false}
            />
          </details>
          <details className="petri-settings-advanced-details">
            <summary>Harness 自进化证据（只读）</summary>
            <LessonEvidencePanel />
          </details>
        </div>
      </section>
    </>
  );
}
