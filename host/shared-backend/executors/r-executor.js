/**
 * R Executor — R 语言执行器实现
 *
 * 桌面版直接调内嵌 Rscript（本地执行）。
 *
 * 加新语言时参照此文件新建一个 Executor 即可，不改核心。
 */

const path = require('path');
const fs = require('fs');
const { execFileSync, spawn } = require('child_process');
const logger = require('../../packages/kernel-adapters/lib/logger.js');
const { findExecutableOnPath, getRuntimeBinName } = require('../runtime-paths');
// W7-03 — 子进程不得继承本地请求令牌等敏感 env
const { childEnv } = require('../child-env-sanitizer');

// 从 config-helper 读取配置（断点1：斩断对 petri-server/config 的反向 require）
// 调用方启动时通过 require('shared-backend').configure({getConfig}) 注入；
// 未注入时 config-helper 走 env fallback，仍能独立跑。
const configHelper = require('../config-helper');
function getRConfig() {
  return configHelper.getConfig();
}

class RExecutor {
  get name() {
    return 'r';
  }

  /** Rscript 可执行文件路径（内嵌 R）。 */
  get binPath() {
    const cfg = getRConfig();
    const rHome = cfg.rHome || path.join(__dirname, '../../petri-server/R');
    // Use the platform-correct binary name (Rscript.exe on Windows) so the
    // embedded path is resolved by existsSync instead of falling through to a
    // PATH search that misses an isolated (non-PATH) runtime tree.
    const embedded = path.join(rHome, 'bin', getRuntimeBinName('r', process.platform));
    if (fs.existsSync(embedded)) return embedded;
    return findExecutableOnPath(process.platform === 'win32' ? ['Rscript.exe', 'Rscript'] : ['Rscript']);
  }

  /**
   * 构造运行 R 脚本的命令参数。
   * @param {string} scriptPath - R 脚本绝对路径
   * @param {string} workDir - 工作目录
   * @param {object} params - 工具参数（写入 params.json 供 R 读取）
   * @returns {string[]} spawn 参数数组（不含可执行文件本身）
   */
  buildRunArgs(scriptPath, workDir, params) {
    const paramFile = path.join(workDir, 'params.json');
    fs.writeFileSync(paramFile, JSON.stringify(params));
    return [scriptPath, '--args', paramFile];
  }

  /**
   * 构造完整的 spawn 命令（含可执行文件）。
   * ['/path/to/Rscript', script.R, --args, params.json]
   * @returns {{cmd: string, args: string[]}}
   */
  buildSpawnCommand(scriptPath, workDir, params) {
    const scriptArgs = this.buildRunArgs(scriptPath, workDir, params);
    return { cmd: this.binPath, args: scriptArgs };
  }

  /** 创建进程池 worker（常驻 R 进程）。 */
  buildPoolWorker() {
    const cfg = getRConfig();
    const rBinName = getRuntimeBinName('r', process.platform);
    const rBin = path.join(cfg.rHome || '', 'bin', rBinName);
    return spawn(rBin, ['--no-save', '--no-restore', '--interactive'], {
      env: { ...childEnv(), R_HOME: cfg.rHome }, // W7-03：剥离敏感 env 后再设 R_HOME
    });
  }

  /** 检查 R 包是否已安装（R_HOME/library/<pkg>）。 */
  checkPackageInstalled(pkgName) {
    const cfg = getRConfig();
    const libDir = path.join(cfg.rHome || '', 'library');
    return fs.existsSync(path.join(libDir, pkgName));
  }

  /**
   * 安装插件带来的预编译 R 包。
   * R 包是解压即用，直接复制目录到 R_HOME/library/。
   */
  installPackages(pkgDir, targetDir) {
    const cfg = getRConfig();
    const libDir = targetDir || path.join(cfg.rHome || '', 'library');
    if (!fs.existsSync(pkgDir)) {
      logger.warn(`[r-executor] 包目录不存在: ${pkgDir}`);
      return;
    }
    fs.mkdirSync(libDir, { recursive: true });
    const entries = fs.readdirSync(pkgDir);
    for (const entry of entries) {
      const src = path.join(pkgDir, entry);
      const dst = path.join(libDir, entry);
      if (fs.existsSync(dst)) {
        fs.rmSync(dst, { recursive: true, force: true });
      }
      copyDirRecursive(src, dst);
      logger.info(`[r-executor] 安装包: ${entry}`);
    }
  }

  /**
   * 校验 R 版本是否满足要求。
   * @param {string} required - 如 ">=4.4.0"
   */
  checkRuntimeVersion(required) {
    const current = this._getRVersion();
    return satisfiesVersion(current, required);
  }

  /** 返回本次实际可执行文件的 R 版本，供 provenance 固化。 */
  getRuntimeVersion() {
    return this._getRVersion();
  }

  /**
   * 校验插件包的 builtAgainst 与当前 R 的 major.minor 是否兼容。
   * R 包在 X.Y 编译，加载到 X.Z（不同 minor）会报 "package built under R X.Y" 警告/错误。
   * @param {string} builtAgainst - 如 "4.5" 或 "4.5.x"
   * @returns {{ok: boolean, current: string, required: string}}
   */
  checkBuiltAgainst(builtAgainst) {
    const current = this._getRVersion();
    const curMM = current.split('.').slice(0, 2).join('.');
    const reqMM = String(builtAgainst).split('.').slice(0, 2).join('.');
    return { ok: curMM === reqMM, current, required: builtAgainst };
  }

  _getRVersion() {
    try {
      const out = execFileSync(this.binPath, ['--version'], { encoding: 'utf8', timeout: 5000 });
      return out.match(/(?:Rscript \(R\)|R) version (\d+\.\d+\.\d+)/)?.[1] || '0.0.0';
    } catch {
      return '0.0.0';
    }
  }
}

// ── helpers ──────────────────────────────────────────────────

function copyDirRecursive(src, dst) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyDirRecursive(path.join(src, entry), path.join(dst, entry));
    }
  } else {
    fs.copyFileSync(src, dst);
  }
}

function parseVersion(v) {
  return v.split('.').map((x) => parseInt(x, 10) || 0);
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function satisfiesVersion(current, requirement) {
  // requirement: ">=4.4.0" 或 "4.4.0"
  const match = requirement.match(/^(>=|>|<=|<|==)?\s*(\d+\.\d+\.\d+)$/);
  if (!match) return true; // 格式不对就放行
  const [, op, required] = match;
  const cmp = compareVersions(current, required);
  switch (op) {
    case '>=':
      return cmp >= 0;
    case '>':
      return cmp > 0;
    case '<=':
      return cmp <= 0;
    case '<':
      return cmp < 0;
    case '==':
      return cmp === 0;
    default:
      return cmp >= 0;
  }
}

module.exports = { RExecutor };
