// Icon path entries (part B) — extracted from Icon.tsx (2026-12-22 LARGE-FILE-OPT)
import React from 'react';
import type { IconName } from './icon-types';

export const ICON_PATHS_B: Partial<Record<IconName, React.ReactNode>> = {
  'seal-square': (
    <>
      <rect x="4" y="4" width="16" height="16" rx="1.5" />
      <line x1="4" y1="9" x2="9" y2="9" />
      <line x1="15" y1="15" x2="20" y2="15" />
    </>
  ),
  // Clock — recent runs (Lucide clock)
  clock: (
    <>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </>
  ),
  // Bell — notification center (Lucide bell)
  bell: (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </>
  ),
  // Folder — project / resource (Lucide folder)
  folder: <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" />,
  // File — generic file (Lucide file)
  file: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </>
  ),
  'file-text': (
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6v6h6M8 12h8m-8 4h6" />
  ),
  'file-pdf': (
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6v6h6M9 17c3-4 4-10 2-10s1 9 5 9c3 0 0-4-7 0-3 2-1 3 0 1Z" />
  ),
  markdown: (
    <>
      <rect x="1.5" y="4.5" width="21" height="15" rx="2" />
      <path d="M5 15.5v-7l3.5 4 3.5-4v7m5-7v7m-2.5-3 2.5 3 2.5-3" />
    </>
  ),
  code: <path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16" />,
  braces: <path d="M9 3Q6 3 6 6v3q0 3-3 3 3 0 3 3v3q0 3 3 3m6-18q3 0 3 3v3q0 3 3 3-3 0-3 3v3q0 3-3 3" />,
  hash: <path d="M4 8h17M3 16h17M10 3 7 21M17 3l-3 18" />,
  // SVG — vector file / chart artifact
  svg: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <path d="M8.5 13.5 10.5 11l2 2.5 2-3 1.5 2" />
      <circle cx="8.5" cy="13.5" r="0.75" />
      <circle cx="10.5" cy="11" r="0.75" />
      <circle cx="12.5" cy="13.5" r="0.75" />
      <circle cx="14.5" cy="10.5" r="0.75" />
      <circle cx="16" cy="12.5" r="0.75" />
    </>
  ),
  // Database — dataset / storage (Lucide database)
  database: (
    <>
      <ellipse cx="12" cy="5" rx="9" ry="3" />
      <path d="M3 5v14a9 3 0 0 0 18 0V5" />
      <path d="M3 12a9 3 0 0 0 18 0" />
    </>
  ),
  // Globe — browser / web surface
  globe: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20" />
      <path d="M12 2c3.5 3.5 3.5 16.5 0 20" />
      <path d="M12 2c-3.5 3.5-3.5 16.5 0 20" />
    </>
  ),
  // Terminal — agent / console (Lucide terminal)
  terminal: (
    <>
      <polyline points="4 17 10 11 4 5" />
      <line x1="12" y1="19" x2="20" y2="19" />
    </>
  ),
  // Bot — sub-agent independence marker (Lucide bot)
  bot: (
    <>
      <path d='M12 8V4H8' />
      <rect width='16' height='12' x='4' y='8' rx='2' />
      <path d='M2 14h2' />
      <path d='M20 14h2' />
      <path d='M15 13v2' />
      <path d='M9 13v2' />
    </>
  ),
  // Arrow left — back navigation (Lucide arrow-left)
  'arrow-left': (
    <>
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </>
  ),
  // Panel left — toggle left sidebar (Lucide panel-left)
  'panel-left': (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="9" y1="3" x2="9" y2="21" />
    </>
  ),
  // Panel right — toggle right sidebar (Lucide panel-right)
  'panel-right': (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="15" y1="3" x2="15" y2="21" />
    </>
  ),
  // Panel bottom — toggle embedded terminal
  'panel-bottom': (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <line x1="3" y1="15" x2="21" y2="15" />
    </>
  ),
  // Chevron down — collapse (Lucide chevron-down)
  'chevron-down': <polyline points="6 9 12 15 18 9" />,
  'chevron-up': <polyline points="18 15 12 9 6 15" />,
  'chevrons-up': (
    <>
      <path d="m17 11-5-5-5 5" />
      <path d="m17 18-5-5-5 5" />
    </>
  ),
  // Chevron right — expand (Lucide chevron-right)
  'chevron-right': <polyline points="9 18 15 12 9 6" />,
  // Wrench — tool / toolbox (Lucide wrench)
  wrench: (
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
  ),
  // Layout grid — toolbox grid (Lucide layout-grid)
  'layout-grid': (
    <>
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
    </>
  ),
  // List details — Codex-style session summary
  'list-details': (
    <>
      <circle cx="6" cy="6" r="2.25" />
      <circle cx="6" cy="12" r="2.25" />
      <circle cx="6" cy="18" r="2.25" />
      <line x1="11" y1="6" x2="20" y2="6" />
      <line x1="11" y1="12" x2="20" y2="12" />
      <line x1="11" y1="18" x2="20" y2="18" />
    </>
  ),
  // Plus — new item (Lucide plus)
  plus: (
    <>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </>
  ),
  // Message circle — conversation (Lucide message-circle)
  'message-circle': (
    <>
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </>
  ),
  // Send — send message (Lucide send)
  send: (
    <>
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </>
  ),
  // Square — stop (Lucide square)
  square: (
    <rect x="3" y="3" width="18" height="18" rx="2" />
  ),
  // Square-stack — restore from maximize (Lucide square-stack icon)
  'square-stack': (
    <>
      <rect x="7" y="7" width="13" height="13" rx="1.5" />
      <path d="M4 17V5a1 1 0 0 1 1-1h12" />
    </>
  ),
  minus: <line x1="5" y1="12" x2="19" y2="12" />,
  // Restore — window behind window (Lucide "copy"-style two rectangles)
  restore: (
    <>
      <rect x="3" y="8" width="13" height="13" rx="2" />
      <path d="M8 3h13a2 2 0 0 1 2 2v13" />
    </>
  ),
  // Expand — fullscreen icon (arrows pointing to corners)
  expand: (
    <>
      <polyline points="15 3 21 3 21 9" />
      <polyline points="9 21 3 21 3 15" />
      <line x1="21" y1="3" x2="14" y2="10" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </>
  ),
  'more-horizontal': (
    <>
      <circle cx="6" cy="12" r="1.75" />
      <circle cx="12" cy="12" r="1.75" />
      <circle cx="18" cy="12" r="1.75" />
    </>
  ),
  // Help circle — help/question
  'help-circle': (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </>
  ),
  // Alert circle — error/info
  'alert-circle': (
    <>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </>
  ),
  // Alert triangle — warning
  'alert-triangle': (
    <>
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </>
  ),
  // Git branch — fork conversation (Lucide git-branch)
  'git-branch': (
    <>
      <line x1="6" y1="3" x2="6" y2="15" />
      <circle cx="18" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M18 9a9 9 0 0 1-9 9" />
    </>
  ),
  // Command — keyboard command icon
  command: (
    <>
      <path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
    </>
  ),
  // Layers — stacked layers for skills count
  layers: (
    <>
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </>
  ),
  // Play — execute/start action
  play: (
    <>
      <polygon points="5 3 19 12 5 21 5 3" />
    </>
  ),
  // Pause — suspend auto-send / active queue action
  pause: (
    <>
      <rect x="6" y="4" width="4" height="16" rx="1" />
      <rect x="14" y="4" width="4" height="16" rx="1" />
    </>
  ),
  // Info — information icon
  info: (
    <>
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </>
  ),
  // Table — table icon for tabular output
  table: (
    <>
      <path d="M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m0 0h10a2 2 0 0 0 2-2v-4M9 21H5a2 2 0 0 1-2-2v-4" />
      <line x1="3" y1="9" x2="21" y2="9" />
      <line x1="3" y1="15" x2="21" y2="15" />
    </>
  ),
  // Home — workbench (Lucide home)
  home: (
    <>
      <path d="m3 10.5 9-7.5 9 7.5" />
      <path d="M5 9.5V21h14V9.5" />
      <path d="M9.5 21v-6.5h5V21" />
    </>
  ),
  // Circle — ellipse annotation tool (Lucide circle)
  circle: (
    <circle cx="12" cy="12" r="9" />
  ),
  // Arrow up-right — arrow annotation tool (Lucide arrow-up-right)
  'arrow-up-right': (
    <>
      <path d="M7 7h10v10" />
      <path d="M7 17 17 7" />
    </>
  ),
  // Type — text annotation tool (Lucide type)
  type: (
    <>
      <polyline points="4 7 4 4 20 4 20 7" />
      <line x1="9" y1="20" x2="15" y2="20" />
      <line x1="12" y1="4" x2="12" y2="20" />
    </>
  ),
  // Highlighter — text-selection annotation tool (Lucide highlighter)
  highlighter: (
    <>
      <path d="m9 11-6 6v3h9l3-3" />
      <path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4Z" />
    </>
  ),
  // Pen tool — freehand annotation tool (Lucide pen-tool)
  'pen-tool': (
    <>
      <path d="m12 19 7-7 3 3-7 7-3-3z" />
      <path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
      <path d="m2 2 7.586 7.586" />
      <circle cx="11" cy="11" r="2" />
    </>
  ),
  // Undo 2 — undo last annotation action (Lucide undo-2)
  'undo-2': (
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>
  ),
  // Mouse pointer — select/移动批注（Lucide mouse-pointer-2）
  'mouse-pointer': (
    <path d="m4 4 7.07 17 2.51-7.39L21 11.07z" />
  ),
  // UI-841 — More vertical (3 vertical dots) & wrap-text (soft line-wrap return arrow)
  'more-vertical': (
    <>
      <circle cx="12" cy="5" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="12" cy="19" r="1.25" fill="currentColor" stroke="none" />
    </>
  ),
  'wrap-text': (
    <>
      <polyline points="9 10 4 15 9 20" />
      <path d="M20 4v7a4 4 0 0 1-4 4H4" />
    </>
  ),
};
