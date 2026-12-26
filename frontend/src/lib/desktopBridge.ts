// ============================================================
// desktopBridge — typed accessor for the window.petriDesktop
// IPC surface declared in `@/lib/electron.d.ts`.
//
// State-decomposition §4.7 [HIGH] flagged that every
// component went through `window.petriDesktop?.x?.y?.()`
// with hand-rolled defensive checks, and three hooks
// (`useAiSettings`, `usePluginStore`, `useTerminalSession`)
// each re-declared a local sub-bridge type that mirrored the
// shape in electron.d.ts:
//
//   - `useAiSettings.ts` (line ~70 in the pre-commit file)
//     declared `interface ElectronAiSettingsBridge` with
//     `get / save / test` even though the exact same shape
//     already lived in electron.d.ts (line 29-33).
//
//   - `usePluginStore.ts` (~line 70) declared
//     `interface PluginBridge` mirroring electron.d.ts
//     lines 34-52 — including the inline
//     `UpdateInfo` shape that was independently declared in
//     `PluginStorePanel.tsx` and `project-workspace.tsx`
//     ToolboxPanel.
//
//   - `useTerminalSession.ts` used loose
//     `window.petriDesktop?.terminal?.writeSession?.(...)`
//     chains with `({ code, signal }: { code?: number | null; ... })`
//     inline parameter types that lost the source-of-truth
//     shape from electron.d.ts.
//
// This module centralises the access pattern:
//
//   getBridge('aiSettings')        → AiSettingsBridge | null
//   requireBridge('terminal')      → TerminalBridge | throws
//   isDesktop()                    → boolean
//
// Every consumer gets:
//   - The canonical shape from electron.d.ts via a mapped
//     type (no more drift between electron.d.ts and
//     inline interfaces).
//   - A single point that decides what "no desktop context"
//     means (returns null vs throws) — components no longer
//     spell out `if (!window.petriDesktop?.x) return;` and
//     `window.petriDesktop.x.y()` separately.
//   - SSR safety: all accessors short-circuit when
//     `typeof window === 'undefined'`. The legacy
//     older plot pages had hand-rolled bridge checks that are now redundant.
// ============================================================

import type {} from '@/lib/electron'; // ensure the global Window augmentation is loaded
import { getProjectionTerminalBridge } from '@/lib/projectionTerminalBridge';
import { getProjectionDataBridge } from '@/lib/projectionDataBridges';

/** Strongly-typed handle to the desktop IPC bridge, narrowing
 *  the optional `window.petriDesktop` declared in electron.d.ts. */
// BLOCK-61：主全局名 window.petri；petriDesktop 为兼容别名（preload 双暴露）。
type DesktopBridge = NonNullable<Window['petri']>;

/** Map of bridge name → its sub-handle type. Keyof the
 *  petriDesktop declaration, so adding a new bridge in
 *  electron.d.ts automatically makes it available here. */
export type DesktopBridgeName = keyof DesktopBridge;

export type DesktopBridgeHandle<K extends DesktopBridgeName> = DesktopBridge[K];

/** Thrown by {@link requireBridge} when the desktop bridge
 *  (or the requested sub-bridge) is unavailable — i.e. the
 *  SPA is running outside Electron, the preload script has
 *  not exposed the requested surface yet, or the user is on
 *  a platform where the bridge simply doesn't exist. */
export class BridgeUnavailableError extends Error {
  constructor(public readonly bridgeName: string | number | symbol) {
    super(
      `Desktop IPC bridge "${String(bridgeName)}" is not available. ` +
        `This code path runs only inside the Petri desktop app.`
    );
    this.name = 'BridgeUnavailableError';
  }
}

/** True if the page is running inside the Petri desktop
 *  app (preload has populated window.petriDesktop). */
export function isDesktop(): boolean {
  return typeof window !== 'undefined' && !!(window.petri ?? window.petriDesktop);
}

/** Returns the requested sub-bridge handle typed against the
 *  canonical shape from electron.d.ts, or null when the
 *  desktop context (or that specific bridge) is not
 *  available. Use this for non-critical paths — callers
 *  short-circuit on null and the UI simply hides the
 *  desktop-only affordance. */
export function getBridge<K extends DesktopBridgeName>(
  name: K
): DesktopBridgeHandle<K> | null {
  if (typeof window === 'undefined') return null;
  const desktop = window.petri ?? window.petriDesktop;
  if (!desktop) return null;
  // BLOCK-85 P4 — 投影环境终端：浏览器没有 Electron 终端桥，切换到
  // gateway HTTP 通道（同形接口，node-pty 会话驻留 core 进程）。
  if (name === 'terminal') {
    const projectionBridge = getProjectionTerminalBridge();
    if (projectionBridge) return projectionBridge as DesktopBridgeHandle<K>;
  }
  // BLOCK-87 L4 — 投影环境数据页（Skills/插件商店）：IPC 数据面切 HTTP。
  // L4-2 扩面：插件目录/已装列表（plugins）、领域包（packs）、运行时状态
  // （runtime）、AI 设置读面（aiSettings，收尾批）一并对齐桌面 IPC 契约，
  // 插件商店/模型选择器/设置页手机端与桌面同源。
  if (name === 'skills' || name === 'plugins' || name === 'packs' || name === 'runtime' || name === 'aiSettings') {
    const dataBridge = getProjectionDataBridge(name);
    if (dataBridge) return dataBridge as DesktopBridgeHandle<K>;
  }
  // electron.d.ts marks every sub-bridge as required (no
  // `?`), but the bridge surface can still be incomplete in
  // older builds. Returning null in that case keeps callers
  // from blowing up at the call site.
  const handle = (desktop as Partial<DesktopBridge>)[name];
  return (handle ?? null);
}

/** Returns the requested sub-bridge, throwing
 *  {@link BridgeUnavailableError} when it isn't available.
 *  Use this for hot-path IPC where the surrounding UI only
 *  mounts inside the desktop context — there's no graceful
 *  fallback, but the error tells the user (and the dev
 *  console) exactly which bridge is missing.
 *
 *  NOTE: bridges are automatically typed via the
 *  DesktopBridgeName mapped type — no manual interface needed. */
export function requireBridge<K extends DesktopBridgeName>(
  name: K
): DesktopBridgeHandle<K> {
  const handle = getBridge(name);
  if (!handle) {
    throw new BridgeUnavailableError(name);
  }
  return handle;
}

/** Returns the raw desktop bridge root (preferring `window.petri` with
 *  `window.petriDesktop` fallback), or null outside Electron. */
export function getDesktopRoot(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return window.petri ?? window.petriDesktop ?? null;
}

/** Returns the isolated agent workbench feature-flag bridge exposed on
 *  `window.petriAgentFlags`, or null when unavailable. */
export function getAgentWorkbenchFlagsBridge():
  | NonNullable<Window['petriAgentFlags']>['agentWorkbenchFlags']
  | null {
  if (typeof window === 'undefined') return null;
  return window.petriAgentFlags?.agentWorkbenchFlags ?? null;
}

/** Reads test-instance metadata injected by preload (strict `=== true`). */
export function getTestInstanceMeta(): { isTestInstance: boolean; manageShortcut?: string } {
  const root: (DesktopBridge & { __testInstance?: unknown; __testManageShortcut?: string }) | null =
    getDesktopRoot();
  return {
    isTestInstance: root?.__testInstance === true,
    manageShortcut: typeof root?.__testManageShortcut === 'string' ? root.__testManageShortcut : undefined,
  };
}

/** Reads the startup-timeline reporting bridge plus optional preload timing. */
export function getStartupTimelineBridge(): {
  report: (payload: Record<string, unknown>) => void;
  preloadMs?: number;
} | null {
  const root:
    | (DesktopBridge & {
        startup?: { report?: (payload: Record<string, unknown>) => void };
        __startupPreloadMs?: number;
      })
    | null = getDesktopRoot();
  if (!root?.startup?.report) return null;
  return {
    report: root.startup.report,
    preloadMs: root.__startupPreloadMs,
  };
}
