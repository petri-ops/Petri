// BLOCK-104 P4 — process.platform 散落分支冻结登记门禁
//
// 背景：平台评估实锤 85 文件散落 process.platform 分支（win32:darwin 字面量 3:1
// Windows-first），平台知识靠「事故驱动补丁」而非入口约束。本门禁把基线冻结：
//   - 已登记文件维持现状（存量迁移走 platform-compat.js 扩面的独立增量）；
//   - 任何新文件引入 process.platform 读取 → fail-closed，提示走中央模块
//     （src/platform-compat.js）或显式登记进本基线（登记 = 有意识决策，留痕）。
// 基线口径：src/core/scripts/test 下 .js/.cjs/.mjs（排除 node_modules），文本含
// 「process.platform」即计入（读、传参、mock 均算——保守冻结）。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SCAN_ROOTS = ['src', 'core', 'scripts', 'test'];
const BASELINE = new Set([
  // POST-S7 H5/B-22 登记：scripts/block350-perf-gate.mjs 内 process.platform 仅用于性能证据头的
  // platform 字段（sourceCommit/platform/command 三元组），无平台分支逻辑；证据元数据必须能
  // 区分平台，收敛到 platform-compat 无收益，登记即留痕。
  'scripts/block350-perf-gate.mjs',
  // BLOCK-109 收口登记：scripts/block101-startup-timeline-live.cjs（BLOCK-106 P3 落地的
  // 实机 flow 采集脚本）内 process.platform 仅用于证据头 platform 字段与 darwin 采样
  // 门控——dev-only 一次性脚本，收敛到 platform-compat 收益为零，登记即留痕。
  'scripts/block101-startup-timeline-live.cjs',
  // BLOCK-176 W7 CP-21/22 — 技能依赖 preflight 面的 win32 差异（where/which、npm.cmd、
  // 平台门控展示字段）：探测原语属 OS 语义本身，收敛到 platform-compat 无收益，登记留痕。
  'core/shared-backend/skill-preflight.js',
  'core/petri-server/agent-tools/skill-tools.js',
  'core/petri-server/routes/projection-data.js',
  'scripts/block176-w7-live.mjs',
  // BLOCK-178 — 探针 win32 npm.cmd spawn 差异（Node spawnSync 对 .cmd 需 shell，同 W7 登记理由）
  'scripts/block178-live.mjs',
  // BLOCK-243 UI-551 — 隔离栈起停的 win32 taskkill 进程树差异（dev-only 一次性
  // 实机探针，收敛到 platform-compat 无收益），登记即留痕。
  'scripts/ui551-ui-live.mjs',
  // BLOCK-244 UI-552 — 同型隔离栈起停（win32 taskkill 进程树），dev-only 一次性探针。
  'scripts/block244-approval-tail-live.mjs',
  // BLOCK-336 P4 — 同型隔离后端实机腿：process.platform 仅用于①证据文件名平台后缀
  // （加性策略，跨平台不互相覆盖，BLOCK-330 先例）②killTree 的 taskkill/SIGTERM 差分。
  // dev-only 一次性探针，收敛到 platform-compat 无收益，登记即留痕。
  'scripts/block336-worktree-live.mjs',
  // BLOCK-338 — 同型 dev-only 实机/复现脚本：process.platform 仅写入证据头
  // `platform` 字段（跨平台证据不互相覆盖），无行为分支。登记即留痕。
  'scripts/block338-stall-live.mjs',
  'scripts/block338-stall-repro.mjs',
  // BLOCK-339 P6 — 人设实机腿：process.platform 仅写入证据头 platform 字段，无行为分支。
  'scripts/block339-persona-live.mjs',
  // BLOCK-337 P6 — 治理运行时实机腿（block336 同型隔离后端）：process.platform 仅用于
  // 证据文件名平台后缀（BLOCK-330 加性策略）+ killTree 的 taskkill/SIGTERM 差分。
  'scripts/block337-governance-live.mjs',
  // BLOCK-335 P4 — 自优化闭环实机腿（block336/337 同型）：process.platform 仅用于
  // 证据文件名平台后缀 + killTree 差分。登记即留痕。
  'scripts/block335-self-optimize-live.mjs',
  // BLOCK-340 P3 — 视频输入面实机腿（block336/337 同型）：process.platform 仅写入
  // 证据文件名平台后缀（BLOCK-330 加性策略），无行为分支。
  'scripts/block340-video-live.mjs',
  // BLOCK-341 P1/P4 — Godot 桥：process.platform 仅用于二进制发现候选（win32 godot.exe）
  // 与实机证据文件名平台后缀。
  'core/petri-server/helpers/godot/godot-provider.js',
  'core/petri-server/helpers/godot/godot-tools.js',
  'scripts/block341-godot-live.mjs',
  // BLOCK-341 P5 — Blender 扩档：process.platform 仅用于二进制发现候选（win32 blender.exe）。
  'core/petri-server/helpers/model3d/model3d-blend-ops.js',
  'core/petri-server/agent-tools/system-info-tools.js',
  'core/petri-server/agent-tools/workspace-tools.js',
  'core/petri-server/agent-tools/workspace-tools/internals.js',
  'core/petri-server/federation-terminal.js',
  'core/petri-server/helpers/chat-file-references.js',
  'core/petri-server/packs/computer/computer-use-host.js',
  // NEXT-04A — Blender 可执行文件发现天然是 OS 路径差异（Windows Program Files /
  // macOS .app / where|which），属外部能力探测原语；不涉及产品行为分支，登记留痕。
  'core/petri-server/helpers/blender-provider.js',
  'core/petri-server/helpers/credential-store.js',
  'core/petri-server/helpers/desktop-agent-prompt.js',
  'core/petri-server/helpers/remote-execution/ssh-multiplexer.js',
  'core/petri-server/mcp/ide-tools/diff.js',
  'core/petri-server/mobile-gateway/index.js',
  'core/petri-server/mobile-gateway/tunnel.js',
  'core/shared-backend/capability-bundles.js',
  // BLOCK-152 P 轨：宿主→平台键推导单源（deriveHostPlatform 缺省参数读宿主），
  // 三副本收敛落点——capability-bundles.js / build-r-bundle.mjs / runtime.js 的
  // 平台映射分支均迁入此处，登记即留痕。
  'core/shared-backend/host-platform.js',
  'core/shared-backend/executors/py-executor.js',
  'core/shared-backend/executors/r-executor.js',
  'core/shared-backend/result-studio-lifecycle.js',
  'core/shared-backend/runtime-paths.js',
  'core/shared-backend/runtime-resource-probe.js',
  'core/shared-backend/runtime-resource-snapshot.js',
  'core/shared-backend/tool-resource-sampler.js',
  'scripts/block63-p1-live.mjs',
  'scripts/block63-p4-live.cjs',
  'scripts/block83-p1-plugin-live.cjs',
  // BLOCK-152 P 轨收缩：build-r-bundle.mjs 的 currentPlatform 副本已删（改
  // require core/shared-backend/host-platform.js 单源），文件内已无
  // process.platform 读取，按基线存活纪律同步移出。
  'scripts/build-win-r-runtime-artifact.mjs',
  'scripts/build-win-runtime-artifact.mjs',
  'scripts/cdp-wrap.cjs',
  'scripts/dev-electron-profile.mjs',
  'scripts/dev-electron.js',
  'scripts/fix-r-paths.mjs',
  'scripts/g0-qualification-packaged.mjs',
  'scripts/g0-rs-p3-acceptance.mjs',
  'scripts/g0-rs-p5-acceptance.mjs',
  'scripts/g0-rs-p6-electron-pressure-prototype.mjs',
  'scripts/g0-rs-p6-real-restart-prototype.mjs',
  'scripts/g0-rs-p6-recovery-electron-prototype.mjs',
  'scripts/g0-rs-p7-acceptance.mjs',
  'scripts/g0-rs-ux1h-acceptance.mjs',
  'scripts/harness-plugin-acceptance.mjs',
  'scripts/install-core-deps.mjs',
  'scripts/ipc-backpressure-profile.mjs',
  'scripts/provision-win-python-runtime.mjs',
  'scripts/resume-py-runtime-zip.mjs',
  'scripts/test-affected.mjs',
  'scripts/ui351-summary-float-live.cjs',
  'scripts/verify-win-runtime-first-use.mjs',
  'src/ipc/auto-update.js',
  'src/ipc/diagnostic.js',
  'src/ipc/ssh-host.js',
  'src/ipc/terminal.js',
  'src/main.js',
  'src/main/_app-menu.js',
  'src/main/_window-create.js',
  'src/main/_window-ipc.js',
  'src/main/backend-proc-manager.js',
  'src/main/core-utils.js',
  'src/main/env-coordinator.js',
  'src/platform-compat.js',
  'src/plugin/runtime.js',
  'src/plugin/uninstall.js',
  'src/preload.js',
  'test/agent-files-changed.test.mjs',
  'test/agent-system-info.test.mjs',
  'test/agent-task-cancellation.test.mjs',
  'test/agent-task-subagent-recent.test.mjs',
  'test/agent-tool-policy.test.mjs',
  'test/agent-workspace-exec-background.test.mjs',
  'test/agent-workspace-exec-cwd-shell.test.mjs',
  'test/agent-workspace-exec-streaming.test.mjs',
  'test/agent-workspace-exec-yield.test.mjs',
  // BLOCK-360（NSO-W2-3）exec 令牌契约：POSIX shell 语义（printenv / rm -f / `;` 串联）在
  // Windows 下 skip——与上方 agent-workspace-exec-* 族同理由，收敛到 platform-compat 无收益，登记留痕。
  'test/nso-w2-exec-token.test.mjs',
  // BLOCK-363（NSO-W6a）runner 进程组 teardown 真实进程回归：POSIX 进程组语义（Windows 树终止另批），登记留痕。
  'test/nso-w6-task-runner-teardown.test.mjs',
  'test/block34-background-processes-route.test.mjs',
  'test/block48-computer-tools.test.mjs',
  'test/block63-computer-host.test.mjs',
  'test/block67-node-agent-fs.test.js',
  'test/block67-ssh-mux.test.mjs',
  'test/block88-project-grants.test.mjs',
  'test/block88-task-attribution.test.mjs',
  'test/chat-file-references.test.mjs',
  'test/credential-store.test.mjs',
  // BLOCK-446 — 新测试内 process.platform 仅用于 win32 跳过 chmod 000 不可读文件用例
  //（Windows 无 Unix 权限语义，与 credential-store.test.mjs 同模式）；纯测试侧平台护栏，
  // 收敛到 platform-compat 无收益，登记留痕。
  'test/block446-credential-file-encryption.test.mjs',
  'test/federation.test.mjs',
  'test/g0-rs-p6-product-acceptance.test.mjs',
  'test/harness-workspace-tools.test.mjs',
  'test/p4r-live-observation.test.mjs',
  'test/remote-resource-snapshot.test.mjs',
  'test/result-studio-lifecycle.test.mjs',
  'test/scripts-platform-contract.test.mjs',
  'test/workspace-data-import.test.mjs',
  // BLOCK-323 — observe 实机腿在隔离栈里读 process.platform 判平台分支（mac 侧端口/截图路径差异），
  // 落地时漏登记本基线（2026-11-02 BLOCK-331 收口时抓出并补登）：dev-only 一次性 flow，不收敛。
  'scripts/block323-observe-ui-live.mjs',
  // BLOCK-329 — ffmpeg 探测原语本身就是 OS 语义（win32 取 ffmpeg.exe / where，其余 which），
  // 与 skill-preflight 的 where/which 同型理由，收敛到 platform-compat 无收益，登记留痕。
  'core/petri-server/helpers/media/ffmpeg-turntable.js',
  // BLOCK-331 — 测量脚本把 process.platform 写进证据头（跨平台证据可区分），非平台分支逻辑。
  'scripts/block331-tool-output-measure.mjs',
  // BLOCK-330/331 — 契约测以 process.platform 派生断言值（证据名平台化 / 跨平台命名），
  // 测试据平台取值是断言语义本身，不是产品面平台分支。
  'test/block330-db-require-order.test.mjs',
  'test/dev-verify.test.mjs',
  // W3-06（MAIN-GREEN 系 2026-12-07 补登）：更新链契约测以 process.platform 派生断言值
  // （Windows updater 语义 = win32 分支的存在性证明本身；macOS updater 同型），非产品面
  // 平台分支——测试据平台取值与 block330 同理，登记即留痕。
  'test/ui705-update-pill.test.mjs',
  'test/windows-release-updater.test.mjs',
  'test/block63-sidecar-contract.test.mjs', // BLOCK-375 S0：win32 sidecar 套件平台门（skip 可见带指引）
  'test/block63-sidecar-tools.test.mjs', // BLOCK-375 S0：同上
  // BLOCK-457 — keychain 事故门（BLOCK-414 沿袭）的平台护栏：process.platform 仅用于
  // macOS 专用探针（/usr/bin/security）缺席时的显式 skip 理由，非产品面平台分支。
  'test/block414-backend-port-reuse.test.mjs',
  // BLOCK-512 P2 — bash 测试显式解析 helper：process.platform 仅用于 win32 WSL launcher
  // 形态识别（本 helper 的功能本体=平台检测，检测器可注入单测钉住）；test-only，
  // 收敛到 platform-compat 无收益，登记即留痕。
  'test/helpers/bash-resolver.cjs',
  // W3-01（2026-12-07）：block405 L1-6 权限位断言的 win32 显式 skip（process.platform
  // 仅用于环境条件跳过的守卫条件，非产品面平台分支）。
  'test/block405-l1-security.test.mjs',
  // W3-REM（2026-12-07）四件补登：process.platform 仅用于环境边界跳过/平台自适应守卫，
  // 非产品面平台分支——block511 执行位检测 win32 结构性不可测（stat 无 POSIX 位）、
  // nso-s2 SIGTERM 真进程回归 win32 走 exit(0) 收敛子集、workspace-exec 探测语义
  // win32 shell=cmd 下不可达、verify-clean npm 门 win32 shell:true（CVE-2024-27980
  // .cmd 直启禁令，属 OS 语义本身）。
  'scripts/verify-clean.mjs',
  'test/block511-open-path-exec-guard.test.mjs',
  'test/nso-s2-handle-convergence.test.mjs',
  'test/workspace-exec-error-hint.test.mjs',
  // W5-03（2026-12-07）/ UPG-P0-04 D1：atomic-file 登记表原子写——chmod 仅在 POSIX 生效
  // （win32 stat 无 POSIX 位，W7-12 已登记该保护强度限额；writeFileSync mode 传参在
  // win32 同为最佳努力）。D1 收编后 canonical 在 core/packages/std/atomic-file.js；
  // 旧路径 core/shared-backend/atomic-file.js 为薄 re-export（不再含 process.platform）。
  'core/packages/std/atomic-file.js',
  // HOST-SDK H2 登记：host-tools 的 Node fs/process 适配器（纯包边界）用 process.platform
  // 做 POSIX/Windows 进程终止与 platform 字段；不得依赖宿主 src/platform-compat.js，登记留痕。
  'core/packages/host-tools/lib/node-adapters.js',
  // HOST-SDK H4 登记：第二宿主示例 server.js 仅把 process.platform 写入 host 元数据字段，无分支逻辑。
  'core/packages/host-sdk/examples/web-host/server.js',
  // PKG-1（2026-12-15）补登：packaged runtime smoke 仅把 process.platform 写入 build-subject 元数据字段；
  // win-installer smoke 用 process.platform 做 Windows 执行平台门（非 Windows 直接报错退出）。
  // 均为打包 smoke 脚本，OS 语义本身，收敛到 platform-compat 无收益，登记留痕。
  'scripts/pkg1-packaged-runtime-smoke.cjs',
  'scripts/pkg1-win-installer-smoke.mjs',
]);

function scan() {
  const found = new Set();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!/\.(js|cjs|mjs)$/.test(entry.name)) continue;
      const rel = path.relative(ROOT, full).split(path.sep).join('/');
      if (rel === 'test/platform-branch-freeze.test.mjs') continue; // 门禁本体自排除
      const text = fs.readFileSync(full, 'utf8');
      if (text.includes('process.platform')) found.add(rel);
    }
  };
  for (const r of SCAN_ROOTS) walk(path.join(ROOT, r));
  return found;
}

describe('process.platform 分支冻结门（BLOCK-104 P4）', () => {
  it('基线之外不得新增 process.platform 散落分支', () => {
    const found = scan();
    const unknown = [...found].filter((f) => !BASELINE.has(f)).sort();
    assert.deepEqual(
      unknown,
      [],
      '以下新文件引入 process.platform——平台分支应收敛到 src/platform-compat.js，' +
        '或确认必要后将文件登记进本测试 BASELINE（登记即留痕）: ' + unknown.join(', ')
    );
    // 基线存活校验：登记文件被删除/改名后同步收缩基线，防止名单僵化。
    const missing = [...BASELINE].filter((f) => !found.has(f)).sort();
    if (missing.length > 0) {
      console.log(`[platform-freeze] 基线中 {missing.length} 个文件已无 process.platform（建议收缩基线）: ${missing.join(', ')}`);
    }
  });
});
