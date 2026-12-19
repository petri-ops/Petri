# TS-LINT-DEBT 版本钉定报告（2026-12-19）

- 用户裁决：2026-12-19「钉」（授权按 `docs/next-phase-e2e-prompt-2026-12-18.md` 候选 B 边界钉 `@typescript-eslint` 版本）
- 背景：verify:clean 全新 checkout 报 117 条 frontend `@typescript-eslint/no-unsafe-*` 债，根因定位为 `typescript-eslint` 声明 `^8.70.0` 漂移到 8.75.0（规则变严）；本地 `eslint frontend/src --no-cache --quiet` 当前 0 errors。
- 钉定：`package.json` `devDependencies.typescript-eslint` `^8.70.0` → `8.75.0`；`package-lock.json` 根条目同步 `8.75.0`（已解析 8.75.0；其 `@typescript-eslint/eslint-plugin` / `parser` / `typescript-estree` / `utils` 依赖均本身 exact `8.75.0`，meta 钉定即全套冻结）。
- 红线：零产品代码、零行为/文案改动、不全局关规则、不新增依赖、不改 frontend package.json/lockfile。
- 验证：`quality:lint` PASS；`eslint frontend/src --no-cache --quiet` 0 errors；`closeout` 全绿见 `closeout.txt`（报告级既有红 `quality:perf` / `quality:ear` 如实登记）。
- 既有红登记（未代修）：首次 closeout 因新证据目录未入 impact-map 触发 fail-closed 全量 Node 测试，暴露 `test/upg-p0-05-product-convergence.test.mjs` 既有 stale 断言（UI-699 在 UPG-P0-05 处置为 deferred，但 UI 台账 2026-12-17 已翻 verified）；补 impact-map 规则后 `test:changed` 定向不再选中，该既有红未代修、如实登记。

G0 永久 maintained · G1 进行中（六序按令推进）。
