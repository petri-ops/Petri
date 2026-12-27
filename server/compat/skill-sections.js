'use strict';

// Agent 和 MCP 共用技能手册的边界。读取目录由 SkillRegistry 决定。
const fs = require('node:fs');
const path = require('node:path');
const PROMPT_CHAR_BUDGET = 8000;
const TRUNCATION_MARKER = '…[truncated]';

function boundText(text, budget) {
  if (text.length <= budget) return text;
  return text.slice(0, Math.max(0, budget - TRUNCATION_MARKER.length)) + TRUNCATION_MARKER.slice(0, budget);
}

/** prompt 正文有界截断（纯函数，测试直打）：超预算截断带标记。 */
function boundSkillPrompts(skill, budget = PROMPT_CHAR_BUDGET) {
  const prompts = skill && skill.prompts ? JSON.parse(JSON.stringify(skill.prompts)) : undefined;
  if (prompts && typeof prompts.system === 'string' && prompts.system.length > budget) {
    prompts.system = boundText(prompts.system, budget);
  }
  return { ...skill, prompts };
}

// 只接受注册表中内置技能声明的章节名。路径和扩展名由宿主决定。
function readSkillSection(skill, ref) {
  if (skill.source !== 'built-in' || !skill._baseDir ||
      typeof ref !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(ref) ||
      !Array.isArray(skill.prompts?.refs) || !skill.prompts.refs.includes(ref)) return null;
  const dir = path.join(skill._baseDir, 'prompts');
  const file = path.join(dir, ref + '.md');
  try {
    if (!fs.lstatSync(skill._baseDir).isDirectory() || !fs.lstatSync(dir).isDirectory() ||
        !fs.lstatSync(file).isFile()) return null;
    const expected = path.join(fs.realpathSync(skill._baseDir), 'prompts', ref + '.md');
    if (fs.realpathSync(file) !== expected) return null;
    return boundText(fs.readFileSync(file, 'utf8'), PROMPT_CHAR_BUDGET);
  } catch {
    return null;
  }
}

function projectSkillSection(skill, ref) {
  const system = readSkillSection(skill, ref);
  if (!system) return null;
  return { ...skill, prompts: { ref, refs: skill.prompts.refs, system } };
}

module.exports = { PROMPT_CHAR_BUDGET, boundSkillPrompts, readSkillSection, projectSkillSection };
