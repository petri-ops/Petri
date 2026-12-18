'use strict';

/**
 * mcp/registry/result-studio-override.js — ChangeSet 物化脚本覆盖解析（HOST-REMAINING-REFACTOR-B 从 registry.js 抽出）。
 * 行为不变：SEC-001 symlink/realpath/路径逃逸/扩展名/hash 校验原样保留；dbModule 由调用方注入。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function resolveResultStudioScriptOverride({ override, plugin, projectId, dbModule } = {}) {
  if (!projectId || !dbModule || typeof dbModule.getProject !== 'function') throw new Error('project_context_required');
  const project = dbModule.getProject(projectId);
  if (!project || !project.workspace_path) throw new Error('project_not_found');
  const changeSetId = String(override && override.changeSetId || '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(changeSetId)) throw new Error('change_set_id_invalid');

  const inputPath = String(override && override.path || '');

  // SEC-001: Symlink attack prevention - detect symlinks before realpathSync
  let lstat;
  try {
    lstat = fs.lstatSync(inputPath);
  } catch {
    throw new Error('materialized_script_not_accessible');
  }
  if (lstat.isSymbolicLink()) {
    throw new Error('materialized_script_symlink_rejected');
  }

  // SEC-001: Timeout-protected realpathSync using child_process with timeout
  const SAFE_REALPATH_TIMEOUT_MS = 5000;
  const { spawnSync } = require('child_process');

  // 路径必须经 argv 传递：内嵌进 -e 字符串时 Windows 反斜杠会被 JS 转义吃掉
  // （\1/\r/\t 等），realpath 在 Windows 上恒失败——ChangeSet 脚本桥整体不可用。
  const realpathResult = spawnSync(
    process.execPath,
    [
      '-e',
      "try{process.stdout.write(require('fs').realpathSync(process.argv[1])+'\\n')}catch(e){process.exit(1)}",
      inputPath,
    ],
    { timeout: SAFE_REALPATH_TIMEOUT_MS, encoding: 'utf8' }
  );
  if (realpathResult.status !== 0 || realpathResult.error) {
    throw new Error('realpath_timeout');
  }
  const resolved = realpathResult.stdout.trim();

  // SEC-001: Path traversal validation after resolution
  const allowedRoot = path.join(project.workspace_path, '.petri', 'revision', changeSetId);
  let allowedRootResolved;
  try {
    const allowedLstat = fs.lstatSync(allowedRoot);
    if (allowedLstat.isSymbolicLink()) {
      throw new Error('changeset_root_symlink_rejected');
    }
    const allowedRealpathResult = spawnSync(
      process.execPath,
      [
        '-e',
        "try{process.stdout.write(require('fs').realpathSync(process.argv[1])+'\\n')}catch(e){process.exit(1)}",
        allowedRoot,
      ],
      { timeout: SAFE_REALPATH_TIMEOUT_MS, encoding: 'utf8' }
    );
    if (allowedRealpathResult.status !== 0 || allowedRealpathResult.error) {
      throw new Error('changeset_root_realpath_timeout');
    }
    allowedRootResolved = allowedRealpathResult.stdout.trim();
  } catch {
    throw new Error('changeset_root_not_accessible');
  }

  if (resolved !== allowedRootResolved && !resolved.startsWith(`${allowedRootResolved}${path.sep}`)) {
    throw new Error('materialized_script_outside_changeset');
  }
  const expectedExtension = plugin.language === 'python' ? '.py' : '.R';
  if (path.extname(resolved) !== expectedExtension) throw new Error('materialized_script_language_mismatch');
  const actualHash = crypto.createHash('sha256').update(fs.readFileSync(resolved)).digest('hex');
  if (!override.sha256 || actualHash !== override.sha256) throw new Error('materialized_script_hash_mismatch');
  return resolved;
}


module.exports = { resolveResultStudioScriptOverride };
