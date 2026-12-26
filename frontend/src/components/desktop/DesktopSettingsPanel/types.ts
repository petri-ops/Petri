import type { IconName } from '@/components/icons/Icon';

// ============================================================
// DesktopSettingsPanel — shared types
//
// Extracted from src/components/desktop/DesktopSettingsPanel.tsx
// by BLOCK-9.2 PHASE 1. Original location: lines 47-67.
//
// Contains cross-section shared types: Props / SettingsSection /
// UsageSummary + the SETTINGS_SECTIONS navigation list.
// ============================================================

export interface Props {
  onClose: () => void;
  /** BLOCK-171 CP-3 — 设置深链（?section=）初始节；缺省 general。 */
  initialSection?: SettingsSection;
  /** UI-704 加映五 — 旧深链 ?section=diagnostics 直达维护页时自动展开诊断折叠块。 */
  initialDiagnosticsOpen?: boolean;
}

export type SettingsSection =
  // BLOCK-424 信息架构拆分：外观 / 通知与桌面 / 联网与代理 从 general、compute 抽出
  | 'appearance'
  | 'desktop'
  | 'general'
  | 'models'
  | 'speech'
  | 'network'
  | 'compute'
  | 'usage'
  | 'decisions'
  | 'keymap'
  | 'reasoning'
  | 'diagnostics'
  | 'experimental'
  | 'maintenance'
  | 'about';

/**
 * 分区层级（BLOCK-424）：`core` = 日常会用、常驻左栏；`advanced` = 低频调参向，
 * 收进左栏「高级」折叠组。
 * UI-704（设置页 IA v2，设计源 docs/settings-ia-simplification-design.md）：core
 * 收敛到 5 组（models/appearance/desktop/usage/maintenance），network/compute/keymap/
 * general 等降为高级折叠组子项（功能不删、搜索可达）；`general`（配置迁移）并入
 * maintenance，深链经 normalizeInitialSection 映射，不产生死链。
 */
export type SettingsTier = 'core' | 'advanced';

export const SETTINGS_SECTIONS: Array<{
  id: SettingsSection;
  label: string;
  description: string;
  icon: IconName;
  tier: SettingsTier;
}> = [
  // UI-815 设置页 IA v3：9 → 7（core 6 + advanced 1），收敛高频底座与低频诊断面；旧深链全兼容归一。
  { id: 'appearance', label: '外观与桌面', description: '主题、通知与快捷键', icon: 'sun', tier: 'core' },
  { id: 'models', label: '模型', description: '渠道、API Key 与推理默认', icon: 'bot', tier: 'core' },
  { id: 'speech', label: '语音', description: '本地模型 / 转写与朗读', icon: 'mic', tier: 'core' },
  { id: 'decisions', label: 'Agent 与记忆', description: '规则、记忆与工具审批', icon: 'zap', tier: 'core' },
  { id: 'maintenance', label: '数据与用量', description: '成本、存储与配置备份', icon: 'shield', tier: 'core' },
  { id: 'about', label: '关于', description: '版本与本地主权信息', icon: 'info', tier: 'core' },
  { id: 'compute', label: '开发者与诊断', description: '网络、本机环境、自进化与诊断', icon: 'database', tier: 'advanced' },
];

/**
 * UI-815 — 深链归一（?section= 全部历史值映射，不失效）：
 *  · `desktop` / `keymap` → `appearance`；
 *  · `reasoning` → `models`；
 *  · `usage` / `general` → `maintenance`；
 *  · `network` / `diagnostics` / `experimental` → `compute`；
 *  · 其余合法 id 原样返回；非法/未知 id → undefined（调用方落默认分区）。
 */
export function normalizeInitialSection(section?: string): SettingsSection | undefined {
  if (!section) return undefined;
  if (section === 'desktop' || section === 'keymap') return 'appearance';
  if (section === 'reasoning') return 'models';
  if (section === 'usage' || section === 'general') return 'maintenance';
  if (section === 'network' || section === 'diagnostics' || section === 'experimental') return 'compute';
  return SETTINGS_SECTIONS.some((item) => item.id === section) ? (section as SettingsSection) : undefined;
}

export interface UsageSummary {
  calls: number;
  prompt_tokens: number;
  completion_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  estimated_cost_cny: number;
  unknown_cost_calls: number;
  cache_hit_rate: number;
  cost_status: 'partial' | 'estimated';
  /** BLOCK-79 — 平均整次调用墙钟延迟（ms；usage-mine 返回，此前未展示） */
  avg_latency?: number;
  /** BLOCK-79 — 按供应商的输出速率分组（端到端平均口径） */
  providers?: ProviderUsageRow[];
}

/** BLOCK-79 — 单供应商聚合行（summarizeProviderUsage 输出，snake_case 由后端直出） */
export interface ProviderUsageRow {
  provider: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  measurableCalls: number;
  noUsageCalls: number;
  tokensPerSecond: number | null;
  measurable: boolean;
}
