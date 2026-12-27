// ============================================================
// SettingsWindowPage — UI-848 设置独立弹出窗（/window/settings）。
// 复用 BackendStatusProvider + WindowShell + DesktopSettingsPanel，零第二套设置真相。
// ============================================================
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { BackendStatusProvider } from '@/components/backend/BackendStatusProvider';
import { WindowShell } from '@/components/window/WindowShell';
import { DesktopSettingsPanel } from '@/components/desktop/DesktopSettingsPanel';
import { normalizeInitialSection } from '@/components/desktop/DesktopSettingsPanel/types';

export function SettingsWindowPage(): React.ReactElement {
  const [searchParams] = useSearchParams();
  const initialSection = normalizeInitialSection(searchParams.get('section') ?? undefined) ?? 'appearance';

  return (
    <BackendStatusProvider>
      <WindowShell title="设置" badge="独立窗口" closeBehavior="close">
        <div
          data-testid="settings-window-host"
          style={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
        >
          <DesktopSettingsPanel
            initialSection={initialSection}
            onClose={() => window.close()}
          />
        </div>
      </WindowShell>
    </BackendStatusProvider>
  );
}
