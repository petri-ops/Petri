# AUDIT-LOG 自动精简归档 · 2026-12-27（audit-log-compact.mjs）

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（用户裁决「AUDIT-LOG 的规范和精简
> 应该是自动化的过程，仅保留必要的内容」）。内容=「最近处理记录」表窗口外淘汰行原文（搬移不改写）。
> canonical 状态以 roadmap/plan/DOC-REGISTRY 为准，本档仅作广播历史追溯。

| 🏁 **HOST-SDK-H3 收口**：抽取 `@petri/host-runtime` `0.1.0-preview.0`（CJS + `.d.ts`，driver 注入 SQLite；迁移器/备份恢复 + runs/toolJobs/localEvents/approvals/idempotency/artifacts/audit 存储，剥离 better-sqlite3/Electron/petri-server/`PETRI_*`）；host-sdk 边界 75/41/30 0 违规；HK 7/7、定向回归 59/59、closeout 29/29、冻结 schema 未改、0 新依赖、未发布。证据=`acceptance/host-sdk-h3-2026-12-15/`。 | 2026-12-15 | HOST-SDK-H3 / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-27T12:48:07.542Z -->
| 🏁 **HOST-SDK-H5 收口（最后一步）**：5+1 host 包 API 1.0 冻结（版本 `1.0.0`、兼容矩阵 `^1.0.0` current、`host-sdk.v1.freeze.json` 冻结记录、README/CHANGELOG）；Petri 纯宿主迁移（service 直连 `@petri/host-protocol` 公共入口、删除旧 `client.js` shim、approval 去内部依赖）；project skills/文档归属盘点（Petri 宿主专用/迁去内核仓/共享）与过期状态清理；两宿主共用 host 契约断言；HK 4/4、定向回归 92/92、边界 75/41/34 0 违规、closeout 29/29、冻结 schema 未改、0 新依赖、未发布/未建仓。证据=`acceptance/host-sdk-h5-2026-12-15/`。 | 2026-12-15 | HOST-SDK-H5 / COMPLETED |
| 🏁 **HOST-SDK-H4 收口**：抽取 `@petri/host-sdk` `0.1.0-preview.0`（装配 host-protocol/host-tools/host-policy/host-runtime/host-run-state + start/close + 兼容矩阵/API RC 契约）；第二宿主最小 Web/HTTP + Fetch/SSE 独立 UI + node:sqlite（仅 host-* 公共入口）真实 protocol v1 loopback smoke（握手/工具/审批/重连/取消/resume/410/备份/审计/UI）；host-sdk 边界 75/41/34 0 违规；HK 4/4、定向回归 63/63、closeout 29/29、冻结 schema 未改、0 新依赖、未发布。证据=`acceptance/host-sdk-h4-2026-12-15/`。 | 2026-12-15 | HOST-SDK-H4 / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-27T13:05:13.929Z -->
| 🏁 **SHARED-BACKEND-DECOMPOSE-2026-12-18 收口**：shared-backend 拆散归位（按实测依赖图纵向归位，否决横切多子库）——libs/shared-backend 只剩 core 22 JS + 3 根文件 + 3 条回指软链；host/server/domain 114 / governance 33 / compat 14 实体子域 + host/server/libcore → core；删 2 个零引用治理 JS（JSON 保留）；内部 168 模块零断链、外部 609 处旧路径零改动；基线迁移 size/console/silent-catch/knip/post-k7/impact-map；HK-01 6/6、定向 33/33、新基线红复验 23/23；test:changed 3562（pass 3544 / fail 6 既有红）、closeout 首个失败门禁 test:changed（同 6 条既有红），--skip=tests 复跑其余 30 项门禁全绿（报告级 quality:perf/quality:ear 既有红）；证据=`acceptance/shared-backend-decompose-2026-12-18/`。 | 2026-12-18 | SHARED-BACKEND-DECOMPOSE-2026-12-18 / COMPLETED |
