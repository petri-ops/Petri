// ============================================================
// DesktopSettingsPanel — Export diagnostic section
//
// Extracted from src/components/desktop/DesktopSettingsPanel.tsx
// by BLOCK-9.2 PHASE 1. Original location: lines 209-246.
//
// Wraps window.petriDesktop.diagnostic.export() into a button with
// success/failure message. Self-contained.
// ============================================================

import React, { useCallback, useState } from 'react';
import { getBridge } from '@/lib/desktopBridge';

export function ExportDiagnostic(): React.ReactElement | null {
  const [exporting, setExporting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const handleExport = useCallback(async () => {
    const diagnostic = getBridge('diagnostic');
    if (!diagnostic) return;
    setExporting(true);
    setMsg(null);
    try {
      const result = await diagnostic.export();
      if (result.ok) {
        setMsg('已导出到下载文件夹');
      } else if (result.error !== 'cancelled') {
        setMsg(result.error || '导出失败');
      }
    } catch (e) {
      setMsg(String(e));
    }
    setExporting(false);
  }, []);

  if (!getBridge('diagnostic')) return null;

  return (
    <div className="petri-update-section">
      <button
        type="button"
        className="petri-btn petri-btn--ghost petri-btn--sm"
        onClick={() => void handleExport()}
        disabled={exporting}
      >
        {exporting ? '导出中…' : '导出诊断日志'}
      </button>
      {msg && <span className="petri-field__hint">{msg}</span>}
    </div>
  );
}
