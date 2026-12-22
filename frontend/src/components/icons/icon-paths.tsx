// Icon paths aggregator — split into two <700-line modules (2026-12-22 LARGE-FILE-OPT)
import React from 'react';
import type { IconName } from './icon-types';
import { ICON_PATHS_A } from './icon-paths-a';
import { ICON_PATHS_B } from './icon-paths-b';

export const ICON_PATHS: Record<IconName, React.ReactNode> = {
  ...ICON_PATHS_A,
  ...ICON_PATHS_B,
} as Record<IconName, React.ReactNode>;
