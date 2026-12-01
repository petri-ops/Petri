/**
 * BLOCK-156 D2 — 扩展中心货架分类学（领域/通用界定单源）。
 *
 * 扩展中心 = /extensions 四货架（领域插件 / 领域技能 / 通用技能 / MCP 服务）。
 * item 94 重构：领域 vs 通用的界定不再硬编码领域词前缀，改为按来源单源判定：
 *   - `skill.source === 'pack'`（来自已安装领域包）→ 领域技能
 *   - 其余（`built-in` / `installed`）→ 通用技能
 */

/** 扩展中心货架 ID（URL ?tab= 的合法值域）。 */
export type ExtensionShelfId =
  | 'domain-plugins'
  | 'domain-skills'
  | 'general-skills'
  | 'mcp';

/** 技能归属的两条货架。 */
export type SkillShelfId = 'domain-skills' | 'general-skills';

/** 按来源判定技能货架（item 94 零领域硬编码；前端唯一判定入口）。 */
export function classifySkillShelf(skill: { source?: string } | null | undefined): SkillShelfId {
  return skill?.source === 'pack' ? 'domain-skills' : 'general-skills';
}

/** 货架元数据（tab 栏渲染与测试断言的数据源，顺序即展示序）。 */
export interface ExtensionShelfMeta {
  id: ExtensionShelfId;
  label: string;
  description: string;
}

export const EXTENSION_SHELVES: readonly ExtensionShelfMeta[] = [
  {
    id: 'domain-plugins',
    label: '领域插件',
    description: '已发现与已安装的领域扩展包（技能 / 引导 / 插件）',
  },
  {
    id: 'domain-skills',
    label: '领域技能',
    description: '由已安装领域包提供的专业方法论与流程',
  },
  {
    id: 'general-skills',
    label: '通用技能',
    description: '不绑领域的方法论（编码 / 通用 playbook）',
  },
  {
    id: 'mcp',
    label: 'MCP 服务',
    description: '第三方 MCP server 接入（应用作为 MCP 客户端）',
  },
];

/** URL tab 参数守卫：非合法值一律回落首货架（fail-closed）。 */
export function isExtensionShelfId(value: string): value is ExtensionShelfId {
  return EXTENSION_SHELVES.some((shelf) => shelf.id === value);
}
