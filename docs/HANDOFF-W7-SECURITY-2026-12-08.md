# 交接文档 — W7 安全加固进行中（换 Agent）

> **2026-12-08 发版收尾**：v0.0.6 tag 已按用户裁决重锚到 `521fec197`（含 W7 全 14 项修复）并 push，远端核验一致。**交接事实纠正**：三个 workflow 均无 tag-push 触发器，「push tag 触发 CI 构建出包」不成立；出包需手动 `gh workflow run desktop-release-windows`/`desktop-release-macos`。下文 §1 表格与 §7 提示中的「未 push」为交接时点快照，现状以 AUDIT-LOG / roadmap §W7 为准。

> **2026-12-08 最终收口**：W7 全 14 项完成。M/L 四项已交付——W7-03 `c056f4cf1`（R/Python/PTY env 剥离）、W7-08 `03f0bca49`（出网点收敛）、W7-09 `700c73468`（safeStorage 评估诚实收口）、W7-14 `cd83ce11e`（MCP 策略门 + browser URL 单源）；台账 `cd83ce11e` 之后的收口回写见 AUDIT-LOG / roadmap §W7。整批 closeout 22 门全 PASS。**2026-12-08 跟进**：W7-09 的 safeStorage 接入与 W7-14 的 REST ackToken 验真均已在用户追问后重开落地（`e28f34299`/`c9472ae28`），原「架构不可达/产品裁决」结论已被推翻，不再是挂账项。

> **2026-12-08 接手 Agent 收口更新**：S 批 5 项已全部完成并提交（W7-04 `c0bf1305f` /
> W7-05 `d5d327bad` / W7-06 `47ac37ee8` / W7-07 `5d499298d` / W7-12 `c0ebb0d75`）。
> 按交接先核真：W7-04 三处修复**已随 handoff 提交**（`42718ba1e`）而非未提交；原实现有真缺陷
> （render outputPath 越界检查在 buildExpr 里返回错误对象被当 expr 用、且能力探针后才触发），
> 已在 validateBlendOp 根修 + 红绿测试。closeout 22 门全 PASS；W7-03/08/09/14 四项 M/L 未动；
> `v0.0.6` tag 仍未 push（待用户发令）。下文 §1–§7 为交接时点快照，状态以 AUDIT-LOG / roadmap §W7 为准。

> 交接日期：2026-12-08 · 分支 `petri-ops/w3rem-sessions` · HEAD=`00a713dd8`（tag `v0.0.6` 未 push）
> 计划文档：`docs/repair-roadmap-2026-12-07.md`（§W7）
> 上一个 Agent 的会话横跨 W3→W4→W5→W6→W7 五个批次，共 12 个提交。

## 1. 当前状态

| 项 | 值 |
|---|---|
| 分支 | `petri-ops/w3rem-sessions` |
| HEAD | `00a713dd8` |
| 工作树 | **脏**（W7-04 三处修复已写入但未测试/未提交，见 §3） |
| tag | `v0.0.6` 已创建（指向 `00a713dd8`，**未 push**——push 触发 CI 构建） |
| 版本号 | 0.0.6（package.json + frontend + release-contract 三源同步） |
| 门禁 | 最后一次全量 closeout PASS（W6-pb2 时点）；W7-04 改动后未重跑 |

## 2. 修复总计划进度

| 批次 | 状态 | 提交 |
|---|---|---|
| W1 CI-GUARD | ✅ | 前序 |
| W2 SEC-HOTFIX | ✅ | 前序 |
| W3 清红（30→0） | ✅ | `08eccba26` + `da05876a1` |
| W4 台账归位 | ✅ | `9c738c513` |
| W5 数据与任务安全（19 项） | ✅ | `78970ae7f` + `e2111131c` + `ce01f1fdc` + `558e5810e` + `c43dcc157` |
| W6 出厂包与发布（20 项+裁剪+来源钉死+bump） | ✅ | `16bf5104a` + `f1cfee599` + `49bd5cdab` + `00a713dd8` |
| **W7 安全加固** | **⚠️ 5/14 已提交，9 项挂账** | `1886b8e07`（首批 5 项）+ **未提交的 W7-04 三处** |
| W8–W11 | 未开 | — |

## 3. W7 进行中——**W7-04 三处已写入但未测试/未提交**

工作树脏在以下三个文件（改动已落盘，但未跑测试验证）：

### 3a. `core/petri-server/helpers/model3d-blend-ops.js`
- render outputPath 加了 workspaceRoot 边界检查（`resolvedOut.startsWith(normalizedWsRoot + path.sep)`）
- **待做**：跑 `node --test test/block341-*.test.mjs` 验证 + 提交

### 3b. `core/petri-server/mcp/ide-tools/path-allowlist.js`
- `resolveAllowlisted` 加了 symlink 逃逸检测（realpath 后必须仍在 allowlist root 内）
- **待做**：跑 IDE MCP tools 相关测试 + 提交

### 3c. `core/petri-server/routes/files.js`
- 未改此文件（resolveInside 的 ENOENT 放行是合理的新建场景语义，不需要修——审查项不成立）

### 3d. 下一步
1. `node --check` 三个文件语法
2. `node --test test/block341-*.test.mjs test/block386-zip-guard.test.mjs` 验证
3. `npm run test:changed` 全量定向
4. `npm run closeout`
5. `git add -A && git commit -m "w7-04: 路径校验缺口补齐..."`

## 4. W7 剩余项（未动工，按体量排）

| 项 | 内容 | 体量 |
|---|---|---|
| W7-05 | 决策模型 apiKey 明文→credential-store | S–M |
| W7-06 | 脱敏规则扩面（驼峰复合键+PEM+JWT+URL 密码） | S |
| W7-07 | 本地 ASR 模型哈希空时跳过比对 → fail-closed | S |
| W7-12 | Windows `mode:0o600` 不生效（666）→ 文档如实说明 | S |
| W7-03 | 子进程环境剥离统一 sanitizeChildEnv（R/Python/PTY 执行器） | M |
| W7-08 | 出网点收敛（web-fetch-policy/docs-index/methods-export → guardedFetch） | M |
| W7-09 | safeStorage 评估（凭据密钥同盘+系统钥匙串） | M–L（评估类） |
| W7-14 | 入参校验审计（148 个 IPC handler） | L（独立批） |

**W7 已提交的 5 项**（`1886b8e07`）：W7-01 静态 token 换随机、W7-02 移动网关回环+会话过期、W7-10 DRAG_OUT_TOKEN 随机、W7-11 CSP base-uri/form-action、W7-13 限流键防伪造。

## 5. W6 挂账（已裁决/待外部）

| 项 | 状态 |
|---|---|
| W6-12 裁 whisper GPU | ✅ 已提交（`00a713dd8`，142MB 裁剪） |
| W6-15 发版 v0.0.6 | ⚠️ 版本号 bump + tag 已创建，**push tag 待用户发令**（push 触发 CI 构建） |
| W6-23 来源钉死 | ✅ 已提交（打包态 feed 覆盖拒绝） |
| W6-25 签名/公证 | 挂账大后期（用户裁决「短期内不做」） |

## 6. 关键文件变更索引

### 安全面（W7 首批 + W7-04 进行中）
- `src/main/desktop-shell.js` / `computer-use-pip.js` — desktop-local → random token
- `core/petri-server/agent-tools/workflow-tools.js` / `helpers/automation-runner.js` — AUTH_TOKEN → random
- `core/petri-server/routes/files.js` — DRAG_OUT_TOKEN → random
- `core/petri-server/mobile-gateway/config.js` — bind 0.0.0.0 → 127.0.0.1
- `core/petri-server/mobile-gateway/pairing.js` — 会话 7 天过期
- `src/main/csp-config.js` — base-uri/form-action 补全
- `core/petri-server/routes/feedback.js` — 限流键 x-forwarded-for → req.ip
- `core/petri-server/helpers/model3d-blend-ops.js` — render outputPath 边界（未提交）
- `core/petri-server/mcp/ide-tools/path-allowlist.js` — symlink 逃逸检测（未提交）

### 供应链面（W6 包 a）
- `.npmrc` — npmjs 单源钉死
- `scripts/gate-lock-integrity.mjs` — lock integrity 门（入 closeout）
- `package-lock.json` — 713 条全量 npmjs+integrity（83 缺失回填+243 npmmirror 归一）
- `package.json` — typescript/notarize 迁 devDeps、asar 补 devDep、gate:lock-integrity 入 closeout

### 打包面（W6 包 b）
- `build/afterPack.js` — unpack 扩到 DLL、清残留、架构映射修正、py-server 摘除、入口断言
- `electron-builder.yml` — *.db 过滤、whisper GPU 裁剪、asarUnpack 显式声明

### 发布链（W6 包 c）
- `.github/workflows/release-windows.yml` — tag 构建+CI 绿前置门
- `src/windows-release-updater.js` / `macos-oss-updater.js` — downloadedPath 保持+来源钉死
- `src/ipc/auto-update.js` — 用户开关+并发互斥+startup 合并
- `frontend/vite.config.ts` — 版本号单源+parity 断言
- `scripts/release-manifest-assert.mjs` — 清单同源断言门

## 7. 接手 Agent 注意事项

1. **先跑 W7-04 验证**（§3d 五步），通过后提交
2. **W7 S 批 5 项**（W7-05/06/07/12）按序推完
3. **W7 M/L 4 项**挂账——不擅自开大面审计
4. **v0.0.6 tag 未 push**——push 需用户发令（触发 CI 构建）
5. **eslint 抑制基线**：W6 audit fix 升级了 eslint 插件链，`--suppress-all` 已刷新（130 存量 error 消化），新 error 不在此列
6. **next:suggest** 上一轮建议=W5-10 health 探针（已完成）——本轮交接前需重跑取新建议
7. **修复总计划**文件 = `docs/repair-roadmap-2026-12-07.md`，进度注记在 §W3/W4/W5/W6/W7 各节
8. AUDIT-LOG 最后更新链已写到 W7-PB3（W5 包 b 收官）；W6/W7 各批次台账行已在「最近处理记录」表
