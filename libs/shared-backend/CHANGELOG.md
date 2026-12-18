# Changelog — petri-shared-backend（Petri 随行内部标准库）

## 1.0.0 (2026-12-18)

- 定位：**Petri 专有的内部标准库**，主仓随行代码，位于 `libs/shared-backend/`（实体目录）；主仓经 `host/shared-backend` 符号链接消费，不改 346 处既有引用。
- 承接 RESULT-CORE-ORGANIZE 整理包成果：core/domain/compat/governance 四区切分、Result Studio 归位（去 `-studio`）、barrel 39→2 收敛、2 个零引用死文件清理。
- 历史：2026-12-18 曾短暂抽到本地独立仓 `../petri-shared-backend`（`@v1.0.0`），同日按 owner 裁决回迁主仓——单消费者、不发布、宿主耦合（PETRI_* / electron 降级），独立仓治理成本不划算；真源现以本目录为准。
- 跨仓引用：源码内 `../../packages/*` 经 `libs/packages -> ../host/packages` 软链解析到同级 7 仓（打包态走已复制的 `Resources/host/packages`，路径字符串不变）；宿主专属路径经 `PETRI_HOST_ROOT` 注入（开发=主仓根，打包=resources）。
