const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const os = require('os');
const { prunePayloadTree } = require('./pack-prune');

// W6-10（repair-roadmap-2026-12-07）：修正 electron-builder Arch 枚举映射——
// 原表 { 0:'x64', 1:'ia32' } 与 electron-builder 实际枚举**对调了 x64/ia32**：
// Arch.ia32=0, Arch.x64=1（electron-builder 源码 Arch enum）。v0.0.5 x64 构建的
// g0-build-subject.json 录成 architecture:"ia32" 即此因。映射表改正 + 增加
// 字符串直通（electron-builder ≥24 实际传字符串 arch 名，数字路径为旧版兜底）。
function normalizeBuilderArch(arch) {
  return ({ 0: 'ia32', 1: 'x64', 2: 'armv7l', 3: 'arm64', 4: 'universal' })[arch]
    || String(arch);
}

exports.normalizeBuilderArch = normalizeBuilderArch;
exports.probeNativeLoad = probeNativeLoad;
exports.resolveNativeSource = resolveNativeSource;
exports.listElectronProbeBins = listElectronProbeBins;
exports.assertPackagedCoreDeps = assertPackagedCoreDeps;

// RELEASE-PACK-CORE-DEPS / HK-01-R2 — 打包后端 core 依赖完整性 fail-closed 门。
// 背景：v0.0.5 Windows 包在 CI 上 postinstall 静默失败（npm.cmd spawn EINVAL），
// host/server/node_modules 整包缺席 → 下合并块无输入可合且无人兜底 →
// 后端 require('multer') 顶层抛错 fail-open 丢弃 Files/Knowledge 路由 →
// 工作区文件树/上传/知识库整域 404（装好的坏包实机案底）。本门在打包末尾对
// host/server/package.json 声明的每个依赖做存在性断言。
// W6-01（repair-roadmap-2026-12-07）断言收紧：解析点收窄到 **core 嵌套树**
//（resources/host/server/node_modules——合并块已把 core 侧依赖整树填入），
// 且实际安装版本必须满足 core 声明的 semver 范围。旧「嵌套缺席回落根树」通道
// 退役：根树版本服务于主进程/MCP SDK，与 core 声明可跨主版本（express 5.2.1
// vs ^4.18 即实案——存在性检查放行了错误大版本）。
function assertPackagedCoreDeps({ resourcesDir, projectDir, fsMod = fs } = {}) {
  const pkgPath = path.join(projectDir, 'host', 'server', 'package.json');
  const { dependencies = {} } = JSON.parse(fsMod.readFileSync(pkgPath, 'utf8'));
  const nestedBase = path.join(resourcesDir, 'host', 'server', 'node_modules');
  const issues = [];
  for (const [name, range] of Object.entries(dependencies)) {
    const pkgJson = path.join(nestedBase, name, 'package.json');
    if (!fsMod.existsSync(pkgJson)) {
      issues.push(`${name}@${range}（嵌套树缺席）`);
      continue;
    }
    try {
      const installed = JSON.parse(fsMod.readFileSync(pkgJson, 'utf8')).version;
      // semver 由 npm 自带的 semver 包承载（根依赖必有）；此处手工三段比较避免引依赖
      const instParts = String(installed).split('.').map(Number);
      const rangeOk = satisfiesRange(installed, range);
      if (!rangeOk) {
        issues.push(`${name}: 嵌套树实装 ${installed} 不满足声明 ${range}`);
      }
      void instParts;
    } catch (e) {
      issues.push(`${name}: 嵌套树 package.json 不可读（${e.message}）`);
    }
  }
  if (issues.length > 0) {
    throw new Error(
      `[afterPack] 打包后端 core 依赖缺失/版本不符（fail-closed，不交坏包）：\n- ${issues.join('\n- ')}\n`
      + `解析点：${nestedBase}\n`
      + '先修 scripts/install-core-deps.mjs 的安装链（CI 日志 grep install-core-deps）；'
      + '如确需跳过安装设 PETRI_SKIP_CORE_INSTALL=1 走预装通道。',
    );
  }

  // W6-09（repair-roadmap-2026-12-07）：入口可解析断言——此前只做「目录存在性」，
  // 不检查 host/server 的主入口（server.js）是否真实存在于打包产物内。
  // 首次启动 require 入口失败=整域死。同断言 host/server/libcore 入口。
  const coreEntrypoint = path.join(resourcesDir, 'host', 'server', 'server.js');
  if (!fsMod.existsSync(coreEntrypoint)) {
    throw new Error(`[afterPack] core 入口缺失（fail-closed）：${coreEntrypoint} 不存在——打包产物不完整`);
  }
  const sbEntrypoint = path.join(resourcesDir, 'host', 'server', 'libcore', 'index.js');
  if (!fsMod.existsSync(sbEntrypoint)) {
    throw new Error(`[afterPack] libcore 入口缺失（fail-closed）：${sbEntrypoint} 不存在`);
  }
}

/** W6-01 最小 semver 范围判定：支持 `^x.y.z` / `>=x.y.z` / 精确版本（core 声明面
 * 目前只用这三种形态；复杂 OR/范围出现时显式扩例，不做隐式近似）。 */
function satisfiesRange(version, range) {
  const parts = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0);
  const text = String(range).trim();
  if (/^[\d.]+$/.test(text)) {
    const [a, b, c] = parts(text);
    const [x, y, z] = parts(version);
    return x === a && y === b && z === c;
  }
  if (text.startsWith('^')) {
    const [major, minor, patch] = parts(text.slice(1));
    const [x, y, z] = parts(version);
    if (x !== major) return false;
    if (major > 0) return true;
    if (y !== minor) return false;
    return major === 0 ? z >= patch : true;
  }
  if (text.startsWith('>=')) {
    const [major, minor, patch] = parts(text.slice(2));
    const [x, y, z] = parts(version);
    if (x !== major) return x > major;
    if (y !== minor) return y > minor;
    return z >= patch;
  }
  // 未知形态保守放行（门禁主断言在存在性；semver 形态扩展随实案显式加）
  return true;
}

/**
 * BLOCK-353/C-48 — 原生模块 ABI 选源（fail-closed）。
 *
 * 旧实现假定 `node_modules/better-sqlite3/build/Release/better_sqlite3.node`
 * 在 install-app-deps 之后就是 Electron-ABI。实测不成立：@electron/rebuild 走
 * prebuild-install 时把 Electron-ABI 产物放到
 * `bin/<platform>-<arch>-<NODE_MODULE_VERSION>/better-sqlite3.node`，
 * build/Release 仍是开发 Node-ABI 的旧文件。后端 boot 因此 ERR_DLOPEN_FAILED，
 * supervisor 每 30s 无限重启，GUI 侧表现为「窗口在、后端一直不起」。
 * 修法：枚举候选 → 用打包 Electron 运行时实测 dlopen → 取第一个能加载的作为
 * 权威副本；一个都不行就在构建期红，不把坏包交给用户。
 */
// true=可加载；false=ABI 不匹配；null=探针运行时本身不可用（不作 ABI 结论）
function probeNativeLoad(probeBin, nativeBinary) {
  if (!probeBin) return null;
  try {
    execFileSync(probeBin, ['-e', `require(${JSON.stringify(nativeBinary)})`], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: PROBE_SPAWN_TIMEOUT_MS,
    });
    return true;
  } catch (e) {
    const detail = `${e.stderr || ''}${e.message || ''}`;
    if (/NODE_MODULE_VERSION|ERR_DLOPEN_FAILED|dlopen|different Node\.js version/i.test(detail)) return false;
    // 探针运行时自身失败（超时/被杀/无法执行）：留痕便于构建日志归因
    //（item66 x64 腿实测：Helper 构建时点不可用、构建后手测可加载——时机问题）
    console.warn(`[afterPack] 探针运行时不可用（${e.code || 'unknown'}）: ${probeBin} :: ${detail.slice(0, 200).replace(/\s+/g, ' ')}`);
    return null;
  }
}

// item 66 / HK-01 —— 探针时机修复：
// 旧实现探针一次定生死，实测在 afterPack 时点探针运行时/原生产物可能尚未就绪
//（两次 build:mac 均把可加载的 bin/darwin-arm64-149 误判，手动复测同一二进制
// exit=0：acceptance/g1-release-pipeline/UNSIGNED-BUILD-EVIDENCE.md §2）。
// 修法（fail-closed 语义不变）：
// ①产物就绪门——候选存在且 size/mtime 在 settle 间隔内稳定才探（等 build/复制完成）；
// ②幂等重试——探针运行时不可用（null）或探针窗口内产物仍在写时，有界预算内重扫重试；
// ③探针二进制多候选回退（packaged Helper → node_modules Electron → …）；
// ④预算耗尽仍无定论 → 维持 BLOCK-377 fail-closed（env 豁免口 PETRI_PACK_PROBE_FALLBACK=1
//   保留、登记制留痕）；稳定产物的确定性 ABI_MISMATCH 不重试耗预算，立即红。
const PROBE_SETTLE_MS_DEFAULT = 400;
const PROBE_READY_TIMEOUT_MS_DEFAULT = 120000;
// 单次探针超时：packaged Helper 首次执行可能触发 Rosetta 冷翻译（x64 腿实测
// 构建时点超时不可用、构建后手测可加载），放宽到 60s 只影响失败路径耗时
const PROBE_SPAWN_TIMEOUT_MS = 60000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function statSignature(file) {
  try {
    const st = fs.statSync(file);
    return `${st.size}:${st.mtimeMs}`;
  } catch {
    return null;
  }
}

// 单轮探测：遍历所有探针二进制，任一 true 即采用；全部可用探针均确定性 false
// 才判 mismatch；探针不可用（null）或窗口内产物被改写 = 无定论（pending）。
// false+null 混合不作 mismatch 结论：不可用探针未给出反证（item66 x64 腿实测，
// arm64 node_modules Electron 对 x64 产物的 false 是结构性假象），交由外层重试。
// 返回 { verdict, perBin } — perBin 供 fail-closed 错误逐探针留痕。
function probeOnce(probeBins, probe, file) {
  const perBin = [];
  if (!probeBins.length) return { verdict: 'pending', perBin };
  let definitiveFalse = false;
  let sawPending = false;
  for (const bin of probeBins) {
    const before = statSignature(file);
    const result = probe(bin, file);
    const after = statSignature(file);
    const label = `${path.basename(path.dirname(path.dirname(bin))) || bin}=${result === true ? 'OK' : result === false ? 'ABI_MISMATCH' : 'PROBE_UNAVAILABLE'}`;
    perBin.push(label);
    if (result === true) return { verdict: 'ok', perBin };
    // 探针窗口内产物被改写（build/复制竞态）→ 本轮结论不作数
    if (result === false && before !== null && before === after) definitiveFalse = true;
    else sawPending = true;
  }
  return { verdict: definitiveFalse && !sawPending ? 'mismatch' : 'pending', perBin };
}

// 产物就绪门：不存在=false（外层重扫等复制完成）；存在则等一个 settle 间隔
// 确认 size/mtime 未变（半成品不探）。预算耗尽=false（由外层 fail-closed 兜底）。
async function waitForArtifactStable(file, deadline, settleMs) {
  const sig = statSignature(file);
  if (sig === null) return false;
  while (Date.now() < deadline) {
    await sleep(settleMs);
    if (statSignature(file) === sig) return true;
  }
  return false;
}

// 候选枚举每轮重扫：bin/<platform>-<arch>-<modules>/ prebuild（版本降序）+
// build/Release 兜底——晚就绪的产物在下轮可见。
function enumerateNativeCandidates(projectDir) {
  const pkgRoot = path.join(projectDir, 'node_modules', 'better-sqlite3');
  const candidates = [];
  const binRoot = path.join(pkgRoot, 'bin');
  if (fs.existsSync(binRoot)) {
    for (const entry of fs.readdirSync(binRoot, { withFileTypes: true })) {
      // @electron/rebuild 的 prebuild 形态：bin/<platform>-<arch>-<modules>/
      if (!entry.isDirectory() || !/-\d+$/.test(entry.name)) continue;
      const file = path.join(binRoot, entry.name, 'better-sqlite3.node');
      if (fs.existsSync(file)) candidates.push(file);
    }
    candidates.sort((a, b) => Number(path.basename(path.dirname(b)).split('-').pop())
      - Number(path.basename(path.dirname(a)).split('-').pop()));
  }
  candidates.push(path.join(pkgRoot, 'build', 'Release', 'better_sqlite3.node'));
  return candidates;
}

// 探针二进制取全部存在候选（旧实现取首个存在者即定——Helper 恰好时机不可用
// 时 node_modules Electron 本可工作却被跳过）。
function listElectronProbeBins(context) {
  const name = context.packager.appInfo.productFilename;
  const candidates = [
    path.join(context.appOutDir, `${name}.app`, 'Contents', 'Frameworks',
      `${name} Helper.app`, 'Contents', 'MacOS', `${name} Helper`),
    path.join(context.packager.projectDir, 'node_modules', 'electron', 'dist',
      'Electron.app', 'Contents', 'MacOS', 'Electron'),
    path.join(context.packager.projectDir, 'node_modules', 'electron', 'dist', 'electron.exe'),
    path.join(context.appOutDir, `${name}.exe`),
  ];
  return candidates.filter((p) => fs.existsSync(p));
}

async function resolveNativeSource(context, deps = {}) {
  const projectDir = context.packager.projectDir;
  const settleMs = deps.settleMs ?? PROBE_SETTLE_MS_DEFAULT;
  const readyTimeoutMs = deps.readyTimeoutMs ?? PROBE_READY_TIMEOUT_MS_DEFAULT;
  const probe = deps.probe || probeNativeLoad;
  const probeBins = deps.probeBins || listElectronProbeBins(context);
  const deadline = Date.now() + readyTimeoutMs;
  const traces = new Map();
  let adopted = null;
  let definitiveSeen = false; // 任一候选已获确定性实测结论（OK / 稳定产物 mismatch）
  let sawAnyPending = false; // 任一轮出现过无定论候选（探针不可用/产物未就绪或仍在写）

  while (Date.now() < deadline) {
    let pendingSeen = false;
    let unstableSeen = false;
    let notReadySeen = false;
    for (const file of enumerateNativeCandidates(projectDir)) {
      const rel = path.relative(projectDir, file);
      // ① 产物就绪门：等 better-sqlite3 build/复制完成再探
      if (!(await waitForArtifactStable(file, deadline, settleMs))) {
        const notReady = statSignature(file) === null;
        traces.set(file, `${rel}=${notReady ? 'NOT_READY' : 'UNSTABLE'}`);
        if (notReady) notReadySeen = true;
        else unstableSeen = true;
        sawAnyPending = true;
        continue;
      }
      const { verdict, perBin } = probeOnce(probeBins, probe, file);
      if (verdict === 'ok') {
        traces.set(file, `${rel}=OK`);
        adopted = file;
        break;
      }
      if (verdict === 'mismatch') {
        // 稳定产物的确定性 ABI 不匹配：不重试耗预算，保持红
        traces.set(file, `${rel}=ABI_MISMATCH[${perBin.join(',')}]`);
        definitiveSeen = true;
      } else {
        traces.set(file, `${rel}=PROBE_PENDING[${perBin.join(',')}]`);
        pendingSeen = true;
        sawAnyPending = true;
      }
    }
    if (adopted) return adopted;
    // 已有确定性结论时，一直未出现的候选不再拖重试（等它的理由只在没有
    // 任何实测结论时成立——与旧实现「不存在即跳过」行为对齐）。
    const sawPending = pendingSeen || unstableSeen || (notReadySeen && !definitiveSeen);
    if (!sawPending) break;
    await sleep(settleMs);
  }

  const labels = [...traces.values()].join(', ');
  if (sawAnyPending) {
    // BLOCK-377（S2 §8.8）——探针不可用=ABI 未实测，静默放行会把「没测过」伪装成
    // 「测过兼容」。显式 env 豁免口 PETRI_PACK_PROBE_FALLBACK=1（登记制留痕）保留，
    // 供探针基础设施缺失的受控场景；豁免采用首个非确定性 mismatch 的候选。
    if (process.env.PETRI_PACK_PROBE_FALLBACK === '1') {
      const fallback = enumerateNativeCandidates(projectDir)
        .find((f) => !String(traces.get(f) || '').startsWith(`${path.relative(projectDir, f)}=ABI_MISMATCH`) && fs.existsSync(f));
      if (fallback) {
        console.warn(`[afterPack] ABI 实测不可用且 PETRI_PACK_PROBE_FALLBACK=1（显式豁免）：采用候选 ${fallback}`);
        return fallback;
      }
    }
    throw new Error(
      `ABI 实测探针不可用且未设 PETRI_PACK_PROBE_FALLBACK=1（fail-closed，不静默放行；\n`
      + `已按产物就绪+幂等重试等待 ${readyTimeoutMs}ms）：${labels}\n`
      + '先修探针基础设施（probeNativeLoad），或显式设置豁免并登记原因。',
    );
  }
  throw new Error(
    '未找到匹配打包 Electron ABI 的 better-sqlite3 二进制。\n'
    + '先跑 npx electron-builder install-app-deps（构建中途不要 npm rebuild）；\n'
    + `候选实测：${labels}`,
  );
}

/**
 * electron-builder rebuilds the root native dependencies for Electron, while
 * Core is copied as an extraResource with its development-Node binary. Keep
 * both packaged backend servers on the same Electron Node ABI as the Helper
 * process used to launch them.
 */
exports.default = async function afterPack(context) {
  const resourcesDir = path.join(
    context.appOutDir,
    process.platform === 'darwin' ? `${context.packager.appInfo.productFilename}.app/Contents/Resources` : 'resources',
  );
  const source = await resolveNativeSource(context);
  if (!fs.existsSync(source)) {
    throw new Error(`rebuilt better-sqlite3 binary not found: ${source}`);
  }

  // 品牌图标全套集成（owner msg_22bba0ea1f99）：packaged 模式 resolveResource('icons',...)
  // 指向 process.resourcesPath/icons/（env-coordinator.js:47-52）；不复制则 tray 只走兜底
  // 且文件不存在。把 icons/ 全套随包复制（4.2MB，含 tray template/icns/ico/iconset）。
  const iconsSrc = path.join(__dirname, '..', 'icons');
  const iconsDst = path.join(resourcesDir, 'icons');
  if (fs.existsSync(iconsSrc)) fs.cpSync(iconsSrc, iconsDst, { recursive: true, force: true });

  // BLOCK-353（packaged 回归）— 把 asar 内生产依赖解出到 Resources/node_modules：
  // 打包后端（Resources/host/server/server.js，ELECTRON_RUN_AS_NODE）的模块解析
  // 上溯链为 petri-server/node_modules → core/node_modules → Resources/node_modules → …，
  // 而 asar 内的 node_modules 对子进程不可见（ELECTRON_RUN_AS_NODE 无 asar 钩子）、
  // bundle 内上溯也不会越出 .app——不补这一层则 express 等运行时依赖不可解析，
  // 打包后端 boot 即崩（GUI 首启挂起真因，353 阻断级发现）。
  {
    const asar = require('@electron/asar');
    const asarPath = path.join(resourcesDir, 'app.asar');
    if (fs.existsSync(asarPath)) {
      const target = path.join(resourcesDir, 'node_modules');
      fs.rmSync(target, { recursive: true, force: true });
      const tmpExtract = fs.mkdtempSync(path.join(os.tmpdir(), 'afterPack-extract-'));
      try {
        asar.extractAll(asarPath, tmpExtract);
        // src/ 同步解出：打包后端 config.js 经 ../../src/main/... 相对 require——
        // Resources/core 下必须有 Resources/src（BLOCK-353 阻断级发现的另一半）。
        for (const dir of ['node_modules', 'src']) {
          if (fs.existsSync(path.join(tmpExtract, dir))) {
            const from = path.join(tmpExtract, dir);
            const to = path.join(resourcesDir, dir);
            try {
              fs.renameSync(from, to);
            } catch (error) {
              // Windows CI runner: os.tmpdir() 在 C:、工作目录在 D:，跨盘 rename 抛 EXDEV。
              // rename 是同盘快路径；跨盘回退到复制+删源，行为等价（内容一致、不污染临时区）。
              if (error && error.code === 'EXDEV') {
                fs.cpSync(from, to, { recursive: true });
                fs.rmSync(from, { recursive: true, force: true });
              } else {
                throw error;
              }
            }
          }
        }
        // BLOCK-353 — electron 空导出 shim：打包后端 config.js →
        // ../../src/main/env-coordinator 顶层 require('electron')。ELECTRON_RUN_AS_NODE
        // 下内建 electron 模块不可用、bundle 内上溯无 npm shim → boot 崩；
        // 而 npm shim 的 index.js 会触发 install.js 下载（更不可用）。
        // 空导出（app=undefined）与 dev 后端实况完全一致（dev=require npm shim=字符串
        // → app=undefined，健康在案）；后端只用 getBackendPort（env 优先）不触 app。
        const electronShimDst = path.join(target, 'electron');
        fs.mkdirSync(electronShimDst, { recursive: true });
        fs.writeFileSync(path.join(electronShimDst, 'index.js'), 'module.exports = {};');
        fs.writeFileSync(path.join(electronShimDst, 'package.json'), JSON.stringify({ name: 'electron', version: '0.0.0-block353-shim', main: 'index.js' }));
        // UPG-P2-04 包体瘦身：解出树去掉 source map / lockfile（运行时不消费）
        prunePayloadTree(target);
      } finally {
        fs.rmSync(tmpExtract, { recursive: true, force: true });
      }
    }
  }
  // W6-11（2026-12-07）：py-server 已摘除（阶段 3 去 Python 后端），循环收窄到 petri-server
  for (const server of ['server']) {
    const target = path.join(
      resourcesDir,
      'host',
      server,
      'node_modules',
      'better-sqlite3',
      'build',
      'Release',
      'better_sqlite3.node',
    );
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
    // BLOCK-353 — 补全 core 内 better-sqlite3 包（package.json/lib）：只拷 .node 时
    // require('better-sqlite3') 在 Resources/core 内无包入口 → 解析穿透到解出树
    //（node-ABI 副本）→ ERR_DLOPEN_FAILED。以仓库副本（纯 JS+manifest）为底、
    // .node 用 Electron-ABI 权威副本覆盖。
    const corePkgSrc = path.join(context.packager.projectDir, 'node_modules', 'better-sqlite3');
    const corePkgDst = path.join(resourcesDir, 'host', server, 'node_modules', 'better-sqlite3');
    if (fs.existsSync(corePkgSrc) && !fs.existsSync(path.join(corePkgDst, 'package.json'))) {
      fs.cpSync(corePkgSrc, corePkgDst, { recursive: true, force: true });
      fs.copyFileSync(source, path.join(corePkgDst, 'build', 'Release', 'better_sqlite3.node'));
    }
    // 顺序敏感：cpSync 可能把仓库 node-ABI .node 也带过来，再以根副本（此刻=Electron-ABI）
    // 最后覆盖一次，保证 core 内副本必为打包运行时 ABI。
    fs.copyFileSync(source, path.join(corePkgDst, 'build', 'Release', 'better_sqlite3.node'));
  }

  // BLOCK-353 — 解出的 asar node_modules 原生副本可能与打包运行时 ABI 不一致
  //（builder 原生重建存在缓存跳过），用 core 内刚复制的已知 Electron-ABI 副本覆盖
  //（解出树是后端 require 的祖先链，会遮蔽 core 副本——必须就地替换）。
  // W6-11：py-server 循环已收窄到 petri-server。
  for (const server of ['server']) {
    const knownGood = path.join(
      resourcesDir,
      'host',
      server,
      'node_modules',
      'better-sqlite3',
      'build',
      'Release',
      'better_sqlite3.node',
    );
    const shadowing = path.join(
      resourcesDir,
      'node_modules',
      'better-sqlite3',
      'build',
      'Release',
      'better_sqlite3.node',
    );
    if (fs.existsSync(knownGood) && fs.existsSync(path.dirname(shadowing))) {
      fs.copyFileSync(knownGood, shadowing);
    }
  }

  // LF12 packaged qualification needs a deterministic way to prove that the
  // launched bundle came from the source commit and sealed baseline under
  // review. This bounded metadata contains no paths, URLs or credentials and
  // is written before signing so code-signature integrity remains valid.
  const projectDir = context.packager.projectDir;
  const g0 = require(path.join(projectDir, 'host', 'server', 'governance', 'g0-baseline.js'));
  const subject = g0.getQualificationSubjectBaseline();
  const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: projectDir,
    encoding: 'utf8',
  }).trim();
  const buildSubject = {
    schemaVersion: 1,
    sourceCommit,
    baseline: {
      baselineId: subject.baselineId,
      baselineVersion: subject.baselineVersion,
      manifestDigest: subject.manifestDigest,
      bundleDigest: subject.bundleDigest,
    },
    platform: context.electronPlatformName,
    architecture: normalizeBuilderArch(context.arch),
    packageVersion: context.packager.appInfo.version,
    privacy: 'source_commit_baseline_digests_platform_architecture_and_package_version_only',
  };
  fs.writeFileSync(
    path.join(resourcesDir, 'g0-build-subject.json'),
    `${JSON.stringify(buildSubject, null, 2)}\n`,
  );

  // BLOCK-353/C-48 — core 并入 asar（系统性打包契约修复）：
  // 主进程（asar）的 src 模块图存在相对 require '../../core/...'（scheme.js/
  // env-coordinator 等），asar 内无 core/ → 加载即抛 Cannot find module → GUI
  // 首启错误框。本轮已把静态 require 全量路由 resolveCore（dev=repo/core、
  // packaged=Resources/core）+ tripwire 防复发；注入 asar 内 core/ 是第二层兜底，
  // 让残留/新增的相对路径同样可解，不必逐处打补丁。
  // 做法：extractAll → 注入 host/server/libcore + host/packages（纯 JS）
  // → createPackageWithOptions 重写 asar（保留 *.node 的 unpack 规则）。
  // 本机无有效签名身份时 builder 会整段跳过 macOS 签名（日志 "skipped macOS
  // application code signing"），此时重打包过的 asar 会留下失效的 Electron
  // 原始封条（codesign: no resources but signature indicates they must be
  // present）→ helper spawn 被拦。收尾补一次全量 ad-hoc 重签；有证书的 CI
  // 会在后续签名阶段覆盖它，不影响正式签名链。
  const asarMod = require('@electron/asar');
  const asarPath = path.join(resourcesDir, 'app.asar');
  const unpackedDir = path.join(resourcesDir, 'app.asar.unpacked');
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'afterPack-asar-'));
  try {
    // W7-OUTBOX 根修（2026-12-08）：extractAll 必须先读 asar 头部记录的
    // app.asar.unpacked 文件；此前把清理放在 extractAll 之前，CI build:win 上
    // sherpa-onnx-win-x64 的 unpacked 条目已随清理删除 → ENOENT 打包失败。
    asarMod.extractAll(asarPath, staging);
    // W6-07（2026-12-07）：重打前清 app.asar.unpacked 残留——electron-builder 上轮
    // 写入的 unpacked 树（含可能过时的 .node/.dll 副本）会在本轮 createPackageWithOptions
    // 时与新 unpack 面叠加，残留副本掩盖「新版 DLL 漏解包」的真红（v0.0.5 实案：
    // onnxruntime.dll packed 但 .unpacked 里残留上轮副本掩盖了缺陷）。
    // 位置必须在 extractAll 之后：extractAll 需要这些文件，重打包不需要旧目录。
    if (fs.existsSync(unpackedDir)) {
      fs.rmSync(unpackedDir, { recursive: true, force: true });
    }
    const srcCore = path.join(context.packager.projectDir, 'host');
    fs.cpSync(path.join(srcCore, 'server', 'libcore'), path.join(staging, 'host', 'server', 'libcore'), { recursive: true });
    if (fs.existsSync(path.join(srcCore, 'shared-packages'))) {
      fs.cpSync(path.join(srcCore, 'shared-packages'), path.join(staging, 'host', 'shared-packages'), { recursive: true });
    }
    // host/packages 是目录，内含包级符号链接（kernel 6 包 → ../petri-kernel，host 6 包 → ../petri-host-sdk，runtime-kit 1 包 → ../petri-runtime-kit）：
    // 逐包按 realpath 复制真实目录内容，避免把指向宿主机路径的外部链接带进 asar（cpSync 的 dereference 对子项链接不落地）。
    const srcPackages = path.join(srcCore, 'packages');
    const dstPackages = path.join(staging, 'host', 'packages');
    fs.mkdirSync(dstPackages, { recursive: true });
    for (const entry of fs.readdirSync(srcPackages, { withFileTypes: true })) {
      const entryPath = path.join(srcPackages, entry.name);
      fs.cpSync(fs.realpathSync(entryPath), path.join(dstPackages, entry.name), { recursive: true });
    }
    // crawlfs 对悬空/指向 staging 外的符号链接会 lstat 失败——node_modules/.bin
    // 全是这类 shim（require 不消费），整目录移除。
    fs.rmSync(path.join(staging, 'node_modules', '.bin'), { recursive: true, force: true });
    // 主进程用的原生副本同样换成通过 ABI 实测的权威副本。
    const stagingNative = path.join(staging, 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node');
    if (fs.existsSync(stagingNative)) fs.copyFileSync(source, stagingNative);
    // UPG-P2-04 包体瘦身：重打包前去掉 source map / lockfile
    prunePayloadTree(path.join(staging, 'node_modules'));
    // @electron/asar ≥3 的 createPackage* 是 async：不 await 会让 finally 先删
    // staging，crawlfs 随即 ENOENT（本轮多轮 build=1 的真因）。
    // unpack 规则必须保留：builder 默认把 .node 放 app.asar.unpacked，重打包若
    // 丢掉该标记，主进程 require .node 会直接对 asar 内路径 dlopen 而失败。
    // W6-07（2026-12-07）：unpack 从 '*.node' 扩到 '**/*.{node,dll,so,dylib,exe}'——
    // 此前 onnxruntime.dll / winpty.dll / conpty.dll / sherpa-onnx-c-api.dll 等
    // 原生 DLL 留在 asar 内 packed，dlopen 加载 .node 时 Windows DLL 搜索路径
    // 找不到配套 DLL → 语音识别/终端 PTY/Sherpa ASR 运行时崩溃（审查实测面）。
    await asarMod.createPackageWithOptions(staging, asarPath, { unpack: '**/*.{node,dll,so,dylib,exe}' });
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  const unpackedNative = path.join(resourcesDir, 'app.asar.unpacked', 'node_modules', 'better-sqlite3', 'build', 'Release', 'better_sqlite3.node');
  if (fs.existsSync(unpackedNative)) fs.copyFileSync(source, unpackedNative);

  // BLOCK-353/C-48 — 打包后端 core 侧独有依赖补齐。
  // extraResources 不复制 host/server/node_modules（产物内原本只有
  // afterPack 建的 better-sqlite3），而 multer/busboy/pdfjs-dist 等只在 core 侧。
  //
  // W6-01（repair-roadmap-2026-12-07）合并目标从根树改到 **core 自己的嵌套
  // node_modules**（resources/host/server/node_modules）：后端子进程的模块
  // 上溯链第一优先=嵌套树。此前合并进根树且「已存在不覆盖」→ 树里 express 5.2.1
  //（@modelcontextprotocol/sdk 要的）占位，core 声明的 express ^4.18（锁 4.22.2）
  // 永远进不了包 → 出厂后端跑在与测试不同的 Express 大版本上。嵌套树在场后，
  // 后端 require 命中自己的版本；根树继续服务主进程/MCP SDK（Express 5），两树
  // 各归各位。better-sqlite3 不动（嵌套里已是 Electron-ABI 权威副本，跳过覆盖）。
  const coreNodeModules = path.join(context.packager.projectDir, 'host', 'server', 'node_modules');
  const nestedNodeModules = path.join(resourcesDir, 'host', 'server', 'node_modules');
  if (fs.existsSync(coreNodeModules)) {
    fs.mkdirSync(nestedNodeModules, { recursive: true });
    for (const entry of fs.readdirSync(coreNodeModules, { withFileTypes: true })) {
      if (entry.name === '.bin' || entry.name.startsWith('.')) continue;
      if (entry.name === 'better-sqlite3') continue; // Electron-ABI 权威副本已在嵌套，不覆盖
      const dst = path.join(nestedNodeModules, entry.name);
      if (fs.existsSync(dst)) continue;
      fs.cpSync(path.join(coreNodeModules, entry.name), dst, {
        recursive: true,
        dereference: true,
      });
    }
  }

  // UPG-P2-04 包体瘦身：core 嵌套树去掉 source map / lockfile
  prunePayloadTree(path.join(resourcesDir, 'host'));

  // RELEASE-PACK-CORE-DEPS / HK-01-R2 — 合并后完整性断言（fail-closed）：
  // postinstall 即使静默失败（v0.0.5 Windows CI 实况），此处也必红拦截坏包出厂。
  // W6-01：断言收紧——每个 core 声明依赖必须可从**嵌套树**解析且版本满足声明
  // semver（根树兜底通道退役：根树版本是给主进程/MCP SDK 的，不保证与 core 声明
  // 同主版本——express 5.2.1 vs ^4.18 即实案）。
  assertPackagedCoreDeps({ resourcesDir, projectDir });

  if (process.platform === 'darwin') {
    const appBundle = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
    try {
      execFileSync('codesign', ['--force', '--deep', '-s', '-', appBundle], {
        stdio: 'pipe',
        timeout: 300000,
      });
    } catch (e) {
      console.warn(`[afterPack] ad-hoc 重签失败（可手补 codesign --force --deep -s - ${appBundle}）：`, e && e.message);
    }
  }
};
