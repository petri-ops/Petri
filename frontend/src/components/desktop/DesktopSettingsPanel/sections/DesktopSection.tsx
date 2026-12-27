/**
 * DesktopSection — 通知与桌面分区（BLOCK-424 信息架构拆分）。
 * 从「常规」抽出：系统通知 / 关闭到托盘 / 免打扰时段，与外观关注点分离。
 */
import React, { useState } from 'react';
import { DesktopBehaviorPanel } from './DesktopBehaviorPanel';
import { SettingsField } from '../SettingsField';
import { readStorage, writeStorage } from '@/lib/safeStorage';

/** BLOCK-178 P2 / UI-774 — 从「实验特性」归位至「通知与桌面」（保持 localStorage 键不变）。 */
const NOTIFY_ON_DONE_STORAGE_KEY = 'petri:notify-on-done';
const NOTIFY_ON_DONE_LABEL = '任务完成桌面通知';

export function DesktopSection(): React.ReactElement {
  const [notifyOnDone, setNotifyOnDone] = useState<boolean>(() => {
    try { return readStorage(NOTIFY_ON_DONE_STORAGE_KEY) !== '0'; } catch { return true; }
  });
  return (
    <section className="petri-settings-section petri-settings-section--soft">
      <div className="petri-settings-section__heading">
        <h3>通知与桌面</h3>
        <p>提醒、窗口关闭与免打扰时段。</p>
      </div>
      <div className="petri-settings-group">
        <DesktopBehaviorPanel />
        <SettingsField
          icon="bell"
          label={NOTIFY_ON_DONE_LABEL}
          htmlFor="petri-notify-on-done-toggle"
          trailing
          meta={notifyOnDone ? '已开启' : '已关闭'}
          hint="窗口失焦时，任务完成弹系统通知（点击通知回到窗口）"
        >
          <input
            id="petri-notify-on-done-toggle"
            className="petri-toggle"
            type="checkbox"
            role="switch"
            aria-label={NOTIFY_ON_DONE_LABEL}
            checked={notifyOnDone}
            onChange={(event) => {
              const next = event.target.checked;
              setNotifyOnDone(next);
              try { writeStorage(NOTIFY_ON_DONE_STORAGE_KEY, next ? '1' : '0'); } catch { /* 忽略 */ }
            }}
          />
        </SettingsField>
      </div>
    </section>
  );
}
