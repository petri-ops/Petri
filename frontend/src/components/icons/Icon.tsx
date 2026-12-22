// ============================================================
// Icon — minimal inline-SVG icon component (paths split 2026-12-22 LARGE-FILE-OPT)
// ============================================================

import React from 'react';
import { ICON_PATHS } from './icon-paths';
import type { IconName } from './icon-types';

export type { IconName } from './icon-types';

interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  /** Optional aria-label. If omitted, the icon is decorative (aria-hidden). */
  label?: string;
  strokeWidth?: number;
}

export function Icon({
  name,
  size = 16,
  className,
  label,
  strokeWidth = 1.75,
}: IconProps): React.ReactElement {
  const isDecorative = !label;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={isDecorative ? undefined : 'img'}
      aria-hidden={isDecorative ? true : undefined}
      aria-label={label}
      focusable="false"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}


