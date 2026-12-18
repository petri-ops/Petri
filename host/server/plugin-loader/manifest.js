'use strict';

/**
 * plugin-loader/manifest.js — 插件 manifest 规范化与指纹（HOST-REMAINING-REFACTOR-B 从 plugin-loader.js 抽出）。
 * 行为不变：artifact/failureMode 归一、全局失败模式补齐、Result Studio descriptor 校验与脚本指纹原样保留；
 * 钩子注册函数由 plugin-loader 注入。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ARTIFACT_SCHEMA_VERSION } = require('../../shared-backend/core/schema-versions');
const { validateResultStudioDescriptor } = require('../../shared-backend/domain/result-plugin-sdk');

function createPluginManifestModule({ ensureScientificTaskConfirmationHookRegistered }) {
  function _walkFiles(dir) {
    const out = [];
    if (!dir || !fs.existsSync(dir)) return out;
    const stack = [dir];
    while (stack.length) {
      const current = stack.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (entry.isFile()) out.push(full);
      }
    }
    return out.sort();
  }

  function _hashFileContents(hash, filePath) {
    try {
      hash.update(filePath);
      hash.update('\0');
      hash.update(fs.readFileSync(filePath));
      hash.update('\0');
    } catch {
      hash.update(`[missing:${filePath}]`);
      hash.update('\0');
    }
  }

  function computePluginFingerprint(plugin, def) {
    if (!plugin || !plugin.pluginDir) return null;
    const hash = crypto.createHash('sha256');
    _hashFileContents(hash, path.join(plugin.pluginDir, 'plugin.json'));
    _hashFileContents(hash, path.join(plugin.pluginDir, 'tool-definition.json'));
    if (plugin.scriptPath) {
      for (const file of _walkFiles(plugin.scriptPath)) {
        _hashFileContents(hash, file);
      }
    }
    if (def) {
      hash.update(JSON.stringify({
        id: def.id || plugin.id || null,
        version: def.version || plugin.version || null,
        language: def.language || plugin.language || null,
      }));
    }
    return hash.digest('hex');
  }

  function _normalizeArtifactHint(output, index) {
    if (!output || typeof output !== 'object') return null;
    const id = String(output.id || output.name || `artifact_${index + 1}`);
    const rawType = String(output.type || output.kind || 'file').toLowerCase();
    const type =
      rawType === 'image' || rawType === 'pdf'
        ? 'plot'
        : rawType === 'dataframe'
          ? 'table'
          : ['plot', 'table', 'text', 'json', 'html', 'file', 'log'].includes(rawType)
            ? rawType
            : 'file';
    const label = output.label || output.title || id;
    return {
      id,
      type,
      title: output.title || label,
      label,
      description: output.description || output.hint || '',
      preview: output.preview !== false,
      download: output.download !== false,
      required: output.required !== false,
    };
  }

  function _normalizeFailureMode(mode, index) {
    if (!mode) return null;
    if (typeof mode === 'string') {
      return {
        code: mode,
        title: mode,
        description: '',
        recoverable: true,
        suggestedFix: '',
      };
    }
    if (typeof mode !== 'object') return null;
    const code = String(mode.code || mode.id || `failure_${index + 1}`);
    return {
      code,
      title: mode.title || mode.label || code,
      description: mode.description || mode.reason || '',
      recoverable: mode.recoverable !== false,
      suggestedFix: mode.suggestedFix || mode.fix || mode.repairHint || '',
      detect: mode.detect || mode.detectWhen || '',
    };
  }

  const GLOBAL_ARTIFACT_FAILURE_MODES = [
    {
      code: 'required_artifact_missing',
      title: '必需结果产物缺失',
      description: '工具运行结束，但声明为 required 的结果文件没有真实生成。',
      recoverable: true,
      suggestedFix: '检查运行日志和输出约定，修复工具后重新执行。',
      detect: 'required artifact missing|was not produced',
    },
    {
      code: 'required_artifact_empty',
      title: '必需结果产物为空',
      description: '工具生成了结果文件名，但文件为空或不可读取。',
      recoverable: true,
      suggestedFix: '检查运行日志、磁盘空间和写文件逻辑后重新执行。',
      detect: 'required artifact empty|empty or unreadable',
    },
    {
      code: 'artifact_type_mismatch',
      title: '结果产物类型不匹配',
      description: 'manifest 声明类型与真实文件扩展名不一致。',
      recoverable: true,
      suggestedFix: '修正 manifest 类型，或输出符合声明格式的文件。',
      detect: 'artifact type mismatch|declared as|detected as',
    },
    {
      code: 'artifact_missing',
      title: '可选结果产物缺失',
      description: 'manifest 声明了可选产物，但磁盘中不存在该文件。',
      recoverable: true,
      suggestedFix: '移除失效声明或重新生成可选产物。',
      detect: 'declared artifact missing|does not exist on disk',
    },
    {
      code: 'artifact_empty',
      title: '可选结果产物为空',
      description: '可选结果文件为空或不可读取。',
      recoverable: true,
      suggestedFix: '移除空产物或重新生成。',
      detect: 'declared artifact empty|empty or unreadable',
    },
  ];

  /**
   * PetriPluginManifest v1 normalized view.
   *
   * Compatibility note:
   * - Existing plugins still ship `plugin.json` for install/runtime metadata and
   *   `tool-definition.json` for form/output metadata.
   * - Harness consumes this merged manifest so prompt/runtime logic no longer
   *   depends on two partially-overlapping files.
   */
  function normalizePluginManifest(plugin, def) {
    if (!plugin) return null;
    const toolDef = def || {};
    const id = String(toolDef.id || plugin.id || '');
    if (!id) return null;
    const language = toolDef.language || plugin.language || null;
    const outputs = Array.isArray(toolDef.outputs) ? toolDef.outputs : [];
    const failureModes = Array.isArray(toolDef.failureModes)
      ? toolDef.failureModes
      : Array.isArray(plugin.failureModes)
        ? plugin.failureModes
        : [];
    const mergedFailureModes = [...failureModes];
    const failureCodes = new Set(mergedFailureModes.map((mode) => mode && mode.code).filter(Boolean));
    for (const mode of GLOBAL_ARTIFACT_FAILURE_MODES) {
      if (!failureCodes.has(mode.code)) mergedFailureModes.push(mode);
    }
    const resultStudioValidation = validateResultStudioDescriptor({
      plugin,
      toolDefinition: toolDef,
      pluginDir: plugin.pluginDir || null,
    });
    if (resultStudioValidation.valid) ensureScientificTaskConfirmationHookRegistered();
    return {
      pluginManifestVersion: Number(plugin.pluginManifestVersion || toolDef.pluginManifestVersion || 1),
      id,
      title: toolDef.title || plugin.title || id,
      subtitle: toolDef.subtitle || '',
      description: toolDef.description || plugin.description || '',
      category: toolDef.category || plugin.category || 'analysis',
      type: plugin.type || toolDef.type || 'analysis-plugin',
      version: plugin.version || toolDef.version || null,
      language,
      runtime: plugin.runtime || {},
      packages: plugin.packages || {},
      builtAgainst: plugin.builtAgainst || {},
      supportedPlatforms: plugin.supportedPlatforms || plugin.platform || [],
      platform: plugin.platform || plugin.supportedPlatforms || [],
      inputs: Array.isArray(toolDef.inputs) ? toolDef.inputs : [],
      outputs,
      artifactSchemaVersion: ARTIFACT_SCHEMA_VERSION,
      artifacts: outputs.map(_normalizeArtifactHint).filter(Boolean),
      examples: Array.isArray(toolDef.examples)
        ? toolDef.examples
        : Array.isArray(plugin.examples)
          ? plugin.examples
          : [],
      failureModes: mergedFailureModes.map(_normalizeFailureMode).filter(Boolean),
      estimatedMinutes: toolDef.estimatedMinutes || plugin.estimatedMinutes || null,
      // BLOCK-83 D4：目录投影所需的表现层字段透传（additive；缺省由前端兜底）。
      color: toolDef.color || plugin.color || null,
      tutorialUrl: toolDef.tutorialUrl || plugin.tutorialUrl || null,
      demoDataUrl: toolDef.demoDataUrl || plugin.demoDataUrl || null,
      comingSoon: toolDef.comingSoon === true || plugin.comingSoon === true,
      // Optional Result Studio descriptor. Absence is meaningful: RS4 must then
      // classify unknown parameter edits as scientific recomputation.
      resultStudio: resultStudioValidation.valid ? resultStudioValidation.descriptor : null,
      resultStudioValidation: {
        valid: resultStudioValidation.valid,
        errors: resultStudioValidation.errors,
        warnings: resultStudioValidation.warnings,
      },
      execution: {
        scriptPath: plugin.scriptPath || null,
        pluginDir: plugin.pluginDir || null,
        scriptFingerprint: computePluginFingerprint(plugin, toolDef),
        installedFingerprint: plugin._installedFingerprint || null,
        manifestDrift: !!plugin._manifestDrift,
        driftReason: plugin._driftReason || null,
        demoDataDir: plugin.pluginDir
          ? (fs.existsSync(path.join(plugin.pluginDir, 'demo-data'))
              ? path.join(plugin.pluginDir, 'demo-data')
              : null)
          : null,
      },
      legacy: {
        pluginJson: plugin,
        toolDefinition: toolDef,
      },
    };
  }
  return { computePluginFingerprint, normalizePluginManifest };
}

module.exports = { createPluginManifestModule };
