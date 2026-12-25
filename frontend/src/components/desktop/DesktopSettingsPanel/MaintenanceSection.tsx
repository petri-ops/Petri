import { SettingsField } from './SettingsField';
import { ExportDiagnostic } from './sections/ExportDiagnostic';
import { ConfigTransferPanel } from './sections/ConfigTransferPanel';

/**
 * MaintenanceSection — 「数据与维护」主屏分区（BLOCK-201 W2；UI-774 精简收敛）。
 * 主屏仅保留配置备份、诊断日志导出与错误反馈；低频/研究观测面收敛至折叠区。
 */
interface Props {
  telemetryEnabled: boolean;
  onToggleTelemetry: (next: boolean) => void;
  /** 配置导入成功后通知父层重挂载分区面板。 */
  onConfigChanged: () => void;
}

export function MaintenanceSection({ telemetryEnabled, onToggleTelemetry, onConfigChanged }: Props): React.ReactElement {
  return (
    <section className="petri-settings-section">
      <div className="petri-settings-section__heading">
        <h3>数据与维护</h3>
        {/* L6-6（蓝图 L-72/BLOCK-410）：本地主权说明合并入副标题（UI-774 去冗余段落） */}
        <p role="note" data-testid="local-sovereignty-note">
          本机优先：数据、模型凭据与产物均保存在本机，核心链路本地运行、全程可审计。
        </p>
      </div>
      {/* BLOCK-201 W2 — 设置全景导出/导入（注册表 6 族；凭据与未注册落点显式排除） */}
      <ConfigTransferPanel onChanged={onConfigChanged} />
      <SettingsField icon="download" label="诊断日志" trailing hint="导出本地诊断信息用于排查问题">
        <ExportDiagnostic />
      </SettingsField>
      {/* M2-3：可选错误遥测开关（默认关闭，用户主动开启） */}
      <SettingsField
        icon="shield"
        label="错误反馈"
        htmlFor="petri-telemetry-toggle"
        trailing
        meta={telemetryEnabled ? '已开启' : '已关闭'}
        hint="仅上报错误分类与应用版本，不含用户数据、文件路径或文件名"
      >
        <input
          type="checkbox"
          id="petri-telemetry-toggle"
          className="petri-toggle"
          checked={telemetryEnabled}
          onChange={(event) => onToggleTelemetry(event.target.checked)}
        />
      </SettingsField>
    </section>
  );
}
