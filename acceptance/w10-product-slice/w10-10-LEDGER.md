# W10-10 薄壳与重定向处置（2026-12-09 · 复核后零改动）

## review.tsx（8 行）——非死壳，保留

现读：`pages/review.tsx` 是 /review 路由页（BLOCK-28 主区一级审阅模式路由），
组件本体在 `components/desktop/WorkingTreeReview/ReviewMode.tsx`（大文件）。
pages/ 路由壳 + components/ 实现是本仓路由组织惯例（与 settings 等同形），
且 UI-754 刚给 /review 加过语义 h1（活页面证据）。8 行是惯例产物不是债。

## /skills、/plugins 重定向——有裁决背书，保留

现读 `App.tsx:220-223`：BLOCK-156（四货架单入口）裁决「旧 /skills /plugins 独立页退役
为重定向」「旧深链 fail-closed 重定向保底」。删除重定向=推翻 BLOCK-156 已裁事项+
断旧深链（书签/历史会话链接），属方向层变更，需 owner 显式裁决，Agent 不代答。

## 结论

W10-10 两项复核后均判定为「非债/有裁决背书」，零代码改动；若 owner 想删重定向，
按方向裁决流程给口令（影响面：旧深链 404 化）。
