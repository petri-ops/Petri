# W5 · closeout 总检与待裁决项打包（2026-12-22）

## 总检结果

- `npm run closeout`：**PASS**（37/37 门禁全绿；报告级 7 项：skills/next:prompt/quality:ear/quality:surface/deps:outdated/assets 全 OK，`quality:perf` 重锚后 OK）。
- W4 提交：`3762f3e55`（22 文件 / 264 处，production warnings 1293→1029，baseline total 1844→1580）。
- 工作树在 W5 收口提交前干净（本文件、`size-baseline`、`perf-baseline`、`handoff-current` 随 W5 提交）。

## W5 为总检补做的机械项（非产品行为）

1. **code-size 基线重打**（`acceptance/block-92/size-baseline.json`）：`--write` 刷新 5 个因 W0–W2 卫生批增长的指纹，`growAllowances` 留因 5 条（useThinkingLevel +5 / useScrollGuard +2 / PluginStorePanel +2 / useWorkingTreeReview +4 / workspace-tools +1；均为 ESLint/日志/注释修正，零功能膨胀）；`gate:code-size` PASS。
2. **perf `coreSha` 重锚**（`test/perf-baseline.json`）：W0–W1 热路径清理后 `coreSha` 643af9259ba43c78 → 1bfcf74ed17e5fa3；阈值/容差/场景/中位数零改动；`quality:perf` 与 KR-03 PASS（本机 darwin-arm64 对 win32-x64 基线按 L-30 只判 sha，不判场景）。
3. **4 项既有红清零**（均非 W4 引入，W4 diff 的 `test:changed` 暴露）：
   - A3-D1：`server/helpers/learning/lesson-injection-guard.js` 移除 W1 日志批引入的 `require('../../logger')` 与 `EVO_DEBUG` 调试分支，恢复「纯模块零 require/import」契约；
   - BLOCK-477：`scripts/block477-filetree-repro.mjs` 锚点目标随 W2C-2 拆分迁至 `frontend/src/pages/project-workspace/useRightFileTreeData.ts`；
   - KR-03：同上 perf `coreSha` 重锚；
   - vendor-layout：`server/ARCHITECTURE.md` 改写历史注记措辞、`test/skill-refs-integrity.test.mjs` 禁止字面量改为运行时拼接，清除 `host/packages` 残留误报。

## 待裁决项（owner）

1. **W4b 是否继续**：production `security/detect-object-injection` 尚余 **943 处 / 310 文件**；多数为数组/字符串下标与静态内部表（启发式误报），仍待逐文件确认的外部输入候选约 6 文件 / 80 处（`server/agent-tools/tool-events.js` 16、`frontend/src/components/work-surface/Model3DReviewPanel.tsx` 13、`frontend/src/lib/scene3d.ts` 13、`server/helpers/model3d/scene3d-validation.js` 12、`server/agent-tools/learning-tools.js` 11、`server/helpers/decision-api.js` 10）。建议：**本波到此为止**（264 处真实输入面已收口），W4b 另立包或按候选文件逐批发令。
2. **是否 push**：本地 `main` 领先 `origin/main` 多笔（W0–W5 + 之前 REAL-TASK 等；笔数以 `git rev-list --count origin/main..HEAD` 现读为准，`origin/main` 仍在 `f2847ecc6`），尚未 push；按纪律对外/远端动作等 owner 发令。建议：确认后统一 push 并观察 CI。
3. **CI 验证**：本轮仅本地 closeout/test 证据；push 后 CI 结果需另行确认（含 provision 镜像态）。
4. **perf 场景重采（可选）**：本机 darwin-arm64 对 win32-x64 基线只做 sha 校验；若需场景数值复核，需在 Windows 采集机执行 `node scripts/block350-perf-collect.mjs`（非本轮阻塞项）。
