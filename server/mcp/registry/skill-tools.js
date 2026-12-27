'use strict';

/**
 * mcp/registry/skill-tools.js — Skill MCP 工具定义与执行（HOST-REMAINING-REFACTOR-B 从 registry.js 抽出）。
 * 行为不变：SkillRegistry/SkillRuntime 延迟加载，registry-health 记账函数由 registry 注入。
 */

const logger = require('../../../vendor/kernel-adapters/lib/logger.js');

function createSkillTools({ noteRegistryIssue, clearRegistryIssue }) {
  // Skill Registry & Runtime 导入（延迟加载避免循环依赖）
  let _skillRegistry = null;
  let _skillRuntimeFactory = null;
  function getSkillRegistry() {
    if (!_skillRegistry) {
      try {
        const { SkillRegistry } = require('../../compat/skill-registry');
        _skillRegistry = new SkillRegistry();
        clearRegistryIssue('SkillRegistry');
      } catch (e) {
        noteRegistryIssue('SkillRegistry', e);
        return null;
      }
    }
    return _skillRegistry;
  }
  function getSkillRuntimeFactory() {
    if (!_skillRuntimeFactory) {
      try {
        const { createSkillRuntime } = require('../../compat/skill-runtime');
        _skillRuntimeFactory = createSkillRuntime;
        clearRegistryIssue('SkillRuntime');
      } catch (e) {
        noteRegistryIssue('SkillRuntime', e);
        return null;
      }
    }
    return _skillRuntimeFactory;
  }

  // ── Skill MCP 工具定义 ────────────────────────────────────────────────────────

  /**
   * Skill 相关 MCP 工具列表
   */
  function skillSourceEnum() {
    try { return Object.keys(require('../../compat/skill-registry').SOURCE_PRIORITY); } catch { return null; }
  }
  function getSkillToolDefinitions() {
    const sourceEnum = skillSourceEnum();
    return [
      {
        name: 'skill_discover',
        description: 'Discover and list all available Skills in the system. Supports filtering by category, source, and search keyword.',
        inputSchema: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              description: 'Filter by skill category (e.g., "bioinformatics", "visualization")',
            },
            source: {
              type: 'string',
              // BLOCK-361（NSO-W4-3）enum 由 SOURCE_PRIORITY 派生（含 pack）；注册表不可用时不设 enum
              ...(sourceEnum ? { enum: sourceEnum } : {}),
              description: 'Filter by skill source',
            },
            search: {
              type: 'string',
              description: 'Search keyword to match against skill name, description, or tags',
            },
          },
        },
      },
      {
        name: 'skill_get',
        description: 'Get detailed information about a specific Skill including its prompts, parameters, and capabilities.',
        inputSchema: {
          type: 'object',
          properties: {
            ref: { type: 'string', description: 'Optional chapter from prompts.refs' },
            id: {
              type: 'string',
              description: 'Skill ID (e.g., "bioinformatics-sequence-analysis")',
            },
          },
          required: ['id'],
        },
      },
      {
        name: 'skill_execute',
        description: 'Execute a Skill with given parameters. Returns execution result including artifacts and outputs.',
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'Skill ID to execute',
            },
            params: {
              type: 'object',
              description: 'Execution parameters matching the Skill\'s parameter schema',
            },
            context: {
              type: 'object',
              description: 'Execution context (user context, workflow variant, etc.)',
              properties: {
                workflowName: { type: 'string', description: 'Workflow variant to execute' },
                userContext: { type: 'object', description: 'User context information' },
              },
            },
          },
          required: ['id'],
        },
      },
    ];
  }

  /**
   * Skill discover 实现
   */
  async function _skillDiscover(args = {}) {
    const registry = getSkillRegistry();
    if (!registry) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: 'SkillRegistry not available' }) }],
        isError: true,
      };
    }

    try {
      let skills = registry.discover();

      // 按 source 过滤
      if (args.source) {
        skills = skills.filter(s => s.source === args.source);
      }

      // 按 category 过滤
      if (args.category) {
        const cat = args.category.toLowerCase();
        skills = skills.filter(s =>
          s.category.toLowerCase() === cat ||
          s.category.toLowerCase().startsWith(cat + '/')
        );
      }

      // 按 search 关键词过滤
      if (args.search) {
        const q = args.search.toLowerCase();
        skills = skills.filter(s =>
          s.id.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          s.tags.some(tag => tag.toLowerCase().includes(q))
        );
      }

      // 返回不含 prompts 详情的列表
      const result = skills.map(skill => ({
        id: skill.id,
        name: skill.name,
        version: skill.version,
        source: skill.source,
        category: skill.category,
        tags: skill.tags,
        description: skill.description,
        capabilities: skill.capabilities,
        plugins: skill.plugins,
        parameters: {
          required: skill.parameters.required,
          optional: Object.keys(skill.parameters.optional),
        },
        outputs: skill.outputs,
        metadata: skill.metadata,
      }));

      return {
        content: [{ type: 'text', text: JSON.stringify({ skills: result, total: result.length }, null, 2) }],
        isError: false,
      };
    } catch (e) {
      logger.error('[mcp-registry] skill_discover error: ' + (e && (e.stack || e.message || e)));
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: e.message }) }],
        isError: true,
      };
    }
  }

  /**
   * Skill get 实现
   */
  async function _skillGet(args = {}) {
    const registry = getSkillRegistry();
    if (!registry) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: 'SkillRegistry not available' }) }],
        isError: true,
      };
    }

    try {
      const skill = registry.get(args.id);
      if (!skill) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ error: `Skill not found: ${args.id}` }) }],
          isError: true,
        };
      }

      const { boundSkillPrompts, projectSkillSection } = require('../../compat/skill-sections');
      const prefs = require('../../compat/skill-prefs');
      if (prefs.isSkillDisabled(skill.id)) {
        return { content: [{ type: 'text', text: JSON.stringify({ error: 'skill_disabled' }) }], isError: true };
      }
      const result = args.ref === undefined ? boundSkillPrompts(skill) : projectSkillSection(skill, args.ref);
      return {
        content: [{ type: 'text', text: JSON.stringify(result || { error: 'invalid_ref' }, null, 2) }],
        isError: !result,
      };
    } catch (e) {
      logger.error('[mcp-registry] skill_get error: ' + (e && (e.stack || e.message || e)));
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: e.message }) }],
        isError: true,
      };
    }
  }

  /**
   * Skill execute 实现
   */
  async function _skillExecute(args = {}) {
    const registry = getSkillRegistry();
    const createRuntime = getSkillRuntimeFactory();
    if (!registry || !createRuntime) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: 'Skill runtime not available' }) }],
        isError: true,
      };
    }

    try {
      const skill = registry.get(args.id);
      if (!skill) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ error: `Skill not found: ${args.id}` }) }],
          isError: true,
        };
      }

      // 创建 SkillRuntime 实例
      const runtime = createRuntime(skill, {
        registry,
      });

      // L2-1（蓝图 L-01）：无执行后端 → fail-closed。原实现走 _runFallbackWorkflow 返回
      // 「complete + 空产物」假成功（11 个内置 Skill plugins.required 全空，且本进程无
      // workflowRuntime.run / registry.runTool）——外部 MCP 客户端恒得「成功但零执行」。
      // 现在明确报 no_execution_backend，不冒充执行。
      if (typeof runtime.hasExecutionBackend !== 'function' || runtime.hasExecutionBackend() !== true) {
        return {
          content: [{ type: 'text', text: JSON.stringify({
            error: 'no_execution_backend',
            reasonCode: 'no_execution_backend',
            skillId: args.id,
            message: 'Skill ' + args.id + ' 在当前进程无可用执行后端（workflowRuntime.run / registry.runTool 均缺席）——不冒充执行。',
          }, null, 2) }],
          isError: true,
        };
      }

      // 执行
      const result = await runtime.execute(args.params || {}, {
        workflowName: args.context?.workflowName,
        userContext: args.context?.userContext,
      });

      // 返回执行结果
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        isError: result.status === 'failed',
      };
    } catch (e) {
      logger.error('[mcp-registry] skill_execute error: ' + (e && (e.stack || e.message || e)));
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: e.message }) }],
        isError: true,
      };
    }
  }
  return { getSkillRegistry, getSkillRuntimeFactory, getSkillToolDefinitions, _skillDiscover, _skillGet, _skillExecute };
}

module.exports = { createSkillTools };
