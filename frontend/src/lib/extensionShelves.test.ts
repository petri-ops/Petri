/**
 * BLOCK-156 D2 / item 94 — 扩展中心货架分类学单测。
 * 钉住：依据 skill.source === 'pack' 归类领域技能与通用技能（零领域词硬编码）/ tab 值域守卫。
 */

import { describe, expect, it } from 'vitest';
import {
  EXTENSION_SHELVES,
  classifySkillShelf,
  isExtensionShelfId,
} from './extensionShelves';

describe('item 94 extensionShelves 零领域硬编码分类学', () => {
  it('source === "pack" 的技能一律判为领域技能（不绑领域词）', () => {
    expect(classifySkillShelf({ source: 'pack' })).toBe('domain-skills');
    expect(classifySkillShelf({ source: 'pack', category: 'chemistry/spectroscopy' } as { source?: string })).toBe('domain-skills');
    expect(classifySkillShelf({ source: 'pack', category: 'bioinformatics/rnaseq' } as { source?: string })).toBe('domain-skills');
  });

  it('built-in / installed / 未知来源判为通用技能（即使 category 含领域词）', () => {
    expect(classifySkillShelf({ source: 'built-in' })).toBe('general-skills');
    expect(classifySkillShelf({ source: 'installed' })).toBe('general-skills');
    expect(classifySkillShelf({ source: 'built-in', category: 'bioinformatics/ngs' } as { source?: string })).toBe('general-skills');
    expect(classifySkillShelf({})).toBe('general-skills');
    expect(classifySkillShelf(null)).toBe('general-skills');
    expect(classifySkillShelf(undefined)).toBe('general-skills');
  });

  it('四货架元数据齐备且 id 唯一（tab 栏数据源契约）', () => {
    expect(EXTENSION_SHELVES.map((s) => s.id)).toEqual([
      'domain-plugins',
      'domain-skills',
      'general-skills',
      'mcp',
    ]);
    const labels = EXTENSION_SHELVES.map((s) => s.label);
    expect(new Set(labels).size).toBe(labels.length);
    for (const shelf of EXTENSION_SHELVES) {
      expect(shelf.description.length).toBeGreaterThan(0);
    }
  });

  it('isExtensionShelfId 只放行四货架 id，其余 false（fail-closed）', () => {
    expect(isExtensionShelfId('domain-plugins')).toBe(true);
    expect(isExtensionShelfId('mcp')).toBe(true);
    expect(isExtensionShelfId('plugins')).toBe(false);
    expect(isExtensionShelfId('')).toBe(false);
    expect(isExtensionShelfId('../etc')).toBe(false);
  });
});
