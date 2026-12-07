# 审计广播台历史归档 · through 2026-12-05

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（BLOCK-170 自稳设计；
> 活跃台只留「最后更新」链最近 8 条，本档=被淘汰链行原文追加，搬移不改写）。
> 状态与完成语义以 canonical 文档（roadmap/plan/DOC-REGISTRY）为准，本档仅作广播历史追溯。

最后更新：2026-12-05（🟢 **UI-752 / settings-redesign 生产构建整文件丢失——dev/prod 分叉根修**（用户实机抓真「开发栈效果好、装的包 UI 滞后、设置左栏更窄不对齐」；CDP 量测 dev nav=264px vs PrintWindow 装包 176px 双证）：根因=构建管线缺陷——`settings-redesign.module.css` 纯副作用导入且零局部类（82 条规则全 `:global`/属性选择器形态），vite8/rolldown 生产构建把「无导出 CSS module」整文件 tree-shake（产物 grep 实证 role= 选择器 0 条、82 条全缺；dev 不摇树 → 「dev 永远好、装包永远不对」）。修=模块转纯 CSS `settings-redesign.css`（剥 :global 82 条一条不丢+计数守恒钉）+App.tsx 导入改纯 CSS+module 退役+两个 W2 存量测试读数迁移；css-modules 棘轮白名单 13/13 登记留因（module 通道对本文件结构性不可用）。HK-01：carrier 4/4 先红→4/4 绿；W2 存量 softcard/models 10/10 迁移后全绿；theme 契约 3 红 stash 对照 HEAD 同名=存量（owner 面）。产物验证：aria-label 选择器 0→92 条、dialog+nav 规则在场；装包已同步重启。设置页 ui750/751/752 三笔观感修复就位待 owner 过目。G0 永久 maintained · G1 进行中。）
