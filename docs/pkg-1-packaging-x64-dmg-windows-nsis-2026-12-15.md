# PKG-1 打包补齐：x64 DMG / Windows NSIS（2026-12-15）

- **工作包**：`PKG-1-PACKAGING-X64-DMG-WINDOWS-NSIS-2026-12-15`
- **输入**：用户发令「把 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` 的 P0–P3 依次推完；…ORCH-2 已收口，现在继续 PKG-1」+ Q7 拍板。定义与验收见规划 §P2 PKG-1（依赖 REL-1；外部条件=构建机/网络/新构建工具）。
- **Q7 拍板（用户）**：
  - 构建环境：路线 A——GitHub Actions 原生 runner 做 build-only：`windows-latest` 构建 Windows x64 NSIS、`macos-latest` 构建 x64 DMG；只产出并下载构建产物/哈希/启动 smoke 证据，不上传 GitHub Release、不建 tag。
  - CI 授权：授权新增/运行 build-only workflow；不依赖 desktop-ci 门禁；无既有 Release tag 也可跑；不得触发发布/上传 Release。
  - 签名/公证与依赖：签名/公证后置，不新增构建依赖（0 新依赖）；未签不翻 `supported`、不伪造证据、限制写进发布说明。
- **状态**：`completed`（代码 `2859ebc7c` + `ccfc818ec`；CI run `49540280098`；`DONE-VERIFIED`）
- **范围**：
  - 新增 `.github/workflows/pkg-1-build-only.yml`：`workflow_dispatch` + `push: branches: [pkg-1-build-only]`（用于无默认分支改动触发 build-only）；`permissions: contents: read`；两 job（`macos-latest` x64 DMG / `windows-latest` NSIS x64）执行 `npm ci`/frontend ci、`npm run build:mac-x64 -- --publish never` / `npm run build:win -- --publish never`、`upg-p2-04-release-notes.mjs --inject`（v0.0.7）、`release-manifest-assert.mjs`（sha512/size 对账）、打包 smoke，并仅用 `actions/upload-artifact@v4` 上传产物与 smoke 证据；无 GitHub Release 上传、无 tag、无 `contents: write`、无 `desktop-ci` 依赖/无 Release tag input。
  - `scripts/pkg1-packaged-smoke.mjs`：校验 package version / release doc version / manifest version+releaseNotes+fd 条目 sha512+size；mac 用 `hdiutil` 只读挂载 x64 DMG 后校验 `Petri.app`（Info.plist 版本、build-subject platform/architecture/sourceCommit/version、Resources/core/packages、打包运行时 smoke、protocol 客户端 smoke、签名现状）；win 校验 unpacked/已安装目录 `petri.exe` + `resources/core/packages`；输出 JSON 报告。
  - `scripts/pkg1-packaged-runtime-smoke.cjs`：由打包 Electron 以 `ELECTRON_RUN_AS_NODE=1` 执行，加载打包 `Resources/core/packages`（kernel/kernel-adapters/kernel-cli/kernel-sdk-ts/std/shared-config/host-* 包）、kernel runtime mock、旧宿主薄 binder、host-protocol 客户端 + packaged kernel SDK protocol server 的 describe/capabilities/runTask smoke（protocol client smoke）。
  - `scripts/pkg1-win-installer-smoke.mjs`：Windows NSIS 静默安装 `/S /D=` → 对安装目录执行 packaged-smoke（Resources/protocol）→ 同版本覆盖重装（升级路径模拟）→ 静默卸载并校验 exe 移除；输出 JSON 报告（明确跨版本真实升级未执行、未签名 SmartScreen 行为不宣称）。
  - `test/pkg-1-build-only-workflow.test.mjs`：HK-01 3 tests（workflow build-only 边界/无发布无 tag/无 desktop-ci；脚本在场/语法/help/无发布动作；版本/发布说明/未签名限制/packaged layout）。
  - `docs/releases/v0.0.7.md`：补充 PKG-1 build-only 验证说明与已知限制（未签未公证、不发布、仅 Actions artifact、同版本覆盖重装、无跨版本真实升级）。
- **非目标**：不改 protocol v1 schema；不发布/不建独立仓/不操作阿里云；不创建 tag/不向 GitHub Release 上传/不修改已有 release workflow（除非 owner 另行发令）；0 新依赖；不启动 SEC/HA/PROTO-2；不改写历史与证据；并发 notes WIP 不提交；不把未签名包宣称 supported/已签。
- **验收门禁**：
  - CI build-only run 两 job 成功；下载产物并核对 macOS x64 DMG / Windows x64 NSIS 的 sha256/大小、manifest/release notes、smoke 报告（含安装/覆盖重装/卸载与 protocol client smoke）；失败或外部阻塞如实回报不伪造。
  - HK-01 全绿；定向回归（release-pack-core-deps、upg-p2-04-delivery、release-manifest/checksum、S10 等）全绿；边界门禁 0 违规；closeout 全绿。
  - 证据 `acceptance/pkg-1-packaging-2026-12-15/`（小体积 JSON/MD + 构建元数据；二进制产物不提交仓库，保留于 Actions artifact/下载目录并报告 hash/run ID）。
  - 治理回写 plan/registry/README/readings/impact-map/roadmap/handoff/audit；代码与收口 commit 分离。

## 验收结果（2026-12-15）

- **CI build-only run**：`49540280098`（https://github.com/petri-ops/Petri/actions/runs/49540280098，head `ccfc818ec`，conclusion `success`）；macos-x64 / windows-x64 两 job 全绿；首跑 `49538580174` 仅 Windows 在 latest-win.yml 缺失处失败（随后 `ccfc818ec` 增加 manifest 回退，重跑全绿）。
- **macOS x64 DMG**：`Petri-0.0.7-x64.dmg` **225,967,086 B** / sha256 `2be736202404fb5ea8b28a98ef3799c1e7b54feb02eab835bf0783a322755241`；manifest `latest-mac.yml` sha512 对账匹配、releaseNotes 注入；DMG 只读挂载校验 Info.plist 0.0.7、build-subject darwin/x64/0.0.7/sourceCommit ccfc818ec；打包 `Resources/core/packages` 加载、kernel runtime `packaged-ok`、host-protocol 客户端 smoke `protocol-client-ok`（features 含 task_orchestration）、旧薄 binder OK；签名 `adhoc` 无 Authority（未签名未公证）；artifact `pkg-1-macos-x64` id `16880037905`（225,778,537 B zip）。
- **Windows x64 NSIS**：`Petri-0.0.7-x64.exe` **234,665,651 B** / sha256 `3916fb0079377aa51b351ad22dd101a9e6339c6a9dbef01afaca262b745c7080`；latest-win.yml 生成/回退 + releaseNotes 注入 + manifest sha512/size 对账；静默安装 exit 0 → 已安装目录 packaged smoke（Resources/core/packages、kernel runtime、protocol client、旧 binder 全 pass）→ 同版本覆盖重装 exit 0 → 静默卸载 exit 0 且 exe 移除；build-subject win32/x64/0.0.7/sourceCommit ccfc818ec；未签名（electron-builder 无证书跳过签名）；artifact `pkg-1-windows-x64` id `16880681875`（234,242,356 B zip）。
- **发布边界**：workflow 仅 `contents: read` + `actions/upload-artifact@v4`；无 GitHub Release 上传、无 tag、不依赖 desktop-ci；产物保留 Actions artifacts（retention 14 天）；本机下载受 GitHub blob 吞吐 ~10–60KB/s 限制未全量拉二进制（小体积 smoke/manifest/SHA 证据经 artifact zip HTTP range 提取并核对）。
- **HK-01**：`test/pkg-1-build-only-workflow.test.mjs` **3/3 PASS**；定向回归（release-pack-core-deps、upg-p2-04-delivery、S10、updater）全绿；边界门禁 0 违规；静态门/docs:check/asset-weight PASS。
- **最终 closeout**：`closeout -- --gate eval:host-sdk:gate --gate release:host-sdk:pin` **31/31 PASS（exit 0）**；`test:changed` changed=122 / nodeTests=62：node **430 tests（429 pass / 0 fail / 1 skip）** + 前端 1 文件 7/7；post-h9 11 文件/187 项 PASS；hygiene PASS（SHA256SUMS-win-x64 归一 LF）；boundary kernel 77 / adapters 41 / host 35 0 违规；lint ledger 181 实际 / 98 文件 116 条、warnings 2371；knip 351；code-size 73 文件/70824 行；tracked-consistency 5258；checkjs 131/131；asset-weight 49.98MiB/50.00MiB PASS；EVAL gate 与 REL pin 专项门 PASS；report-only perf/ear 既有红；closeout 日志留 /tmp 不入 acceptance。
- **证据**：`acceptance/pkg-1-packaging-2026-12-15/`（`PKG-1-EVIDENCE.md`/`.json`、两平台 smoke JSON、manifest、SHA256SUMS；无大体积二进制）。


## 遗留/限制

- 签名/公证后置：产物未签名未公证；未签不翻 `supported`、不伪造签名证据；Windows SmartScreen / macOS Gatekeeper 交互不宣称已覆盖。
- 同版本覆盖重装模拟升级路径；未执行跨版本真实升级（无旧版本安装包/真实更新服务）。
- 构建产物（安装包）不提交 Git 仓库（asset-weight 50MiB 限制）；保留于 GitHub Actions `pkg-1-build-only` run artifacts（retention 14 天）并可下载，证据记录 run ID/URL/hash/size；如外部条件/CI 运行权限阻塞，如实回报。
- 仅 x64 DMG / Windows NSIS 构建补齐；不启动 SEC/HA/PROTO-2；不发布/不建 tag/不操作阿里云；不改 protocol v1 schema；并发 notes WIP 不提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
