/**
 * settingsSearch — 设置面板的搜索索引与过滤（BLOCK-201 W2 / P0-3）。
 *
 * 设计边界（刻意的）：
 *  · **只做分区级过滤**，不做"设置项级"跳转：面板里 10 个分区的字段形态各异，
 *    为一个搜索框去给每个字段建第二份描述表，等于把设置面复制一遍（负改善）。
 *  · 索引与 `SETTINGS_SECTIONS` 的 id/label/description **逐项相等**，由
 *    `settingsSearch.test.ts` 与 `block201-settings-baseline.test.mjs` 双向钉——
 *    新增分区忘了补索引会红，而不是"搜不到但没人知道"。
 *  · 纯函数、零依赖、零 IO：匹配规则可被单测穷举。
 */

export type SettingsSectionId =
  | 'appearance'
  | 'desktop'
  | 'models'
  | 'speech'
  | 'network'
  | 'compute'
  | 'usage'
  | 'keymap'
  | 'general'
  | 'maintenance'
  | 'about'
  | 'decisions'
  | 'reasoning'
  | 'experimental';

export interface SettingsSearchEntry {
  id: SettingsSectionId;
  label: string;
  description: string;
  /** 用户可能用的同义词（含英文），只做匹配，不显示。 */
  keywords: string[];
}

export const SETTINGS_SEARCH_INDEX: readonly SettingsSearchEntry[] = Object.freeze([
  {
    // UI-815 IA v3：外观与桌面合并 appearance + desktop + keymap 关键词。
    id: 'appearance',
    label: '外观与桌面',
    description: '主题、通知与快捷键',
    keywords: ['主题', '外观', '字号', '界面', '主题色', '动效', '水印', '缩放', 'theme', 'appearance', 'font', 'accent', 'motion', '通知', '托盘', '免打扰', '桌面', '关闭窗口', 'notification', 'tray', 'dock', 'dnd', '快捷键', '键位', '键盘', '冲突', 'keymap', 'shortcut', 'hotkey', '命令'],
  },
  {
    id: 'models',
    label: '模型',
    description: '渠道、API Key 与推理默认',
    keywords: ['模型', '接口', 'api', 'key', 'endpoint', 'provider', 'vision', '视觉', '向量', 'embedding', '默认模型', '推理', '档位', '思考', 'reasoning', 'effort', 'thinking', '预算', 'budget'],
  },
  {
    id: 'speech',
    label: '语音',
    description: '本地模型 / 转写与朗读',
    keywords: ['语音', '本地模型', 'ASR', 'TTS', 'SenseVoice', 'Whisper', '转写', '朗读', '麦克风', 'speech', 'voice'],
  },
  {
    id: 'decisions',
    label: 'Agent 与记忆',
    description: '规则、记忆与工具审批',
    keywords: ['规则', '记忆', 'memory', '审批', '权限', '治理', '审计', 'agent', 'policy', '编排', '路由'],
  },
  {
    id: 'maintenance',
    label: '数据与用量',
    description: '成本、存储与配置备份',
    keywords: ['用量', '成本', '费用', 'token', 'cost', 'usage', '上限', '缓存', '数据', '备份', '导出', '导入', '迁移', '配置', '外部', 'codex', 'zcode', 'toml', 'json', 'config', '回收站', '隐私'],
  },
  {
    id: 'about',
    label: '关于',
    description: '版本与本地主权信息',
    keywords: ['关于', '版本', 'about', 'version', '主权', '发布'],
  },
  {
    id: 'compute',
    label: '开发者与诊断',
    description: '网络、本机环境、自进化与诊断',
    keywords: ['开发者', '诊断', '日志', '运行时', '服务', '后端', '进程', 'backend', 'runtime', '实验', '开关', '特性', 'flag', 'feature', '工作台', '计算', 'ssh', '联邦', '代理', '证书', '联网', '网络', '检索', '抓取', '白名单', 'proxy', 'ca', 'web', 'search', 'http', '自进化', '资源', '环境包', 'harness', 'python', 'r', '工具包'],
  },
]);

function normalize(value: string): string {
  return value.trim().toLowerCase();
}
/** 单条目打分：label 命中权重最高，keywords 次之，description 最低；0=不命中。 */
function scoreEntry(entry: SettingsSearchEntry, tokens: string[]): number {
  const label = normalize(entry.label);
  const description = normalize(entry.description);
  const keywords = entry.keywords.map(normalize);
  let score = 0;
  for (const token of tokens) {
    let tokenScore = 0;
    if (label === token) tokenScore = 6;
    else if (label.includes(token)) tokenScore = 5;
    else if (keywords.some((keyword) => keyword.includes(token))) tokenScore = 3;
    else if (description.includes(token)) tokenScore = 1;
    if (tokenScore === 0) return 0; // 多词查询按 AND：任一 token 未命中即整条不命中
    score += tokenScore;
  }
  return score;
}

/** 过滤分区：空查询返回全部（保持索引顺序），否则按得分降序、同分保持索引顺序。 */
export function filterSettingsSections(query: string): SettingsSectionId[] {
  const normalized = normalize(query);
  if (normalized === '') return SETTINGS_SEARCH_INDEX.map((entry) => entry.id);
  const tokens = normalized.split(/\s+/).filter(Boolean);
  return SETTINGS_SEARCH_INDEX
    .map((entry, index) => ({ entry, index, score: scoreEntry(entry, tokens) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
    .map((row) => row.entry.id);
}

/** 该分区是否命中当前查询（供导航高亮/空态判定）。 */
export function isSettingsSectionMatch(id: SettingsSectionId, query: string): boolean {
  return filterSettingsSections(query).includes(id);
}
