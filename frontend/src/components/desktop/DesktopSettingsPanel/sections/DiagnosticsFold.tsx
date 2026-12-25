import React from 'react';

export function DiagnosticsFold({
  open = false,
  onToggle,
  children,
}: {
  open?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <details
      className="petri-settings-advanced-details"
      data-testid="diagnostics-fold"
      open={open}
      onToggle={(event) => onToggle?.(event.currentTarget.open)}
    >
      <summary>本地服务诊断与日志（按需展开）</summary>
      {children}
    </details>
  );
}
