# W10-05 分析口径迁领域包（2026-12-09 · 最小通用化切片）

## 裁决

owner「行」（建议：内核提示词改通用 agent 口径，分析话术随 petri-pack-bio 领域包自带）。

## 现读范围修正（比审查快照窄）

- `.h5ad/.vcf` 扩展名表（agent-tool-policy.js:26-27）是 **workspace 读写工具的 policy 功能白名单**，不是提示话术——删除=砍文件读写能力。保留+登记：待 petri-pack-bio 领域包建立后白名单改由 pack 提供（G1 管道），本批不动功能面。
- R/Python Harness（renderHarnessSummaryForPrompt 等）是数据驱动的执行机制上下文注入，非固定话术；QUICK_CHIPS 快捷 chips 已是通用口径（先批已通用化）；提示面生物领域词由 BLOCK-325 退役词扫描守卫（零命中）。
- 实际落点：①welcome.tsx greeting 五条问候语中的分析口径三条（「分析随时可以开始/先跑个分析/今晚想分析点什么」）通用化；②desktop-agent-prompt 固定话术一句「可复现的 R/Python 分析」→「可复现的脚本任务（由运行时脚本宿主执行，如 R/Python）」（口径通用、事实保留、长度受控）。
- run_tool 流程纪律中的「分析」措辞保留：行为指令措辞敏感（语义不变要求），非纯话术。

## 验证

- welcome×2 + home 21/21 绿；BLOCK-325/324 预算门 4/4（零基线变更）
- 提示面改动长度受控，BLOCK-325 退役词/预算零触发
