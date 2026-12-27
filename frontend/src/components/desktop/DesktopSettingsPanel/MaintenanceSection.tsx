import { ExternalImportPanel } from '@/components/settings/ExternalImportPanel';
import { ConfigTransferPanel } from './sections/ConfigTransferPanel';
import { DataManagement } from './sections/DataManagement';
import { TrashManagement } from './sections/TrashManagement';
import { UsageCostPanel } from './sections/UsageCostPanel';

/**
 * MaintenanceSection — 设置页 IA v3「数据与用量」分区（UI-815）。
 *
 * 汇集模型成本统计、本地数据目录、统一的配置备份与导入入口以及回收站；
 * 低频的外部导入与回收站默认收起。
 */
interface Props {
  versionKey: number;
  /** 配置导入成功后通知父层重挂载分区面板。 */
  onConfigChanged: () => void;
}

export function MaintenanceSection({ versionKey, onConfigChanged }: Props): React.ReactElement {
  return (
    <>
      <section className="petri-settings-section petri-settings-section--soft">
        <div className="petri-settings-section__heading">
          <h3>用量与本机数据</h3>
          <p role="note" data-testid="local-sovereignty-note">
            本地主权：数据、凭据与产物均保存在本机，核心链路可审计。
          </p>
        </div>
        <div className="petri-settings-group">
          <UsageCostPanel key={`usage-cost-${versionKey}`} />
          <DataManagement />
        </div>
      </section>
      <section className="petri-settings-section petri-settings-section--soft">
        <div className="petri-settings-section__heading">
          <h3>配置备份与导入</h3>
          <p>导出或恢复当前配置；凭据与未登记字段默认排除。</p>
        </div>
        <div className="petri-settings-group">
          <ConfigTransferPanel onChanged={onConfigChanged} />
        </div>
      </section>
      <section className="petri-settings-section">
        <div className="petri-settings-section__heading">
          <h3>导入与恢复</h3>
        </div>
        <div className="petri-settings-group">
          <details className="petri-settings-advanced-details">
            <summary>从其他 Agent 导入</summary>
            <ExternalImportPanel />
          </details>
          <details className="petri-settings-advanced-details">
            <summary>回收站</summary>
            <TrashManagement />
          </details>
        </div>
      </section>
    </>
  );
}
