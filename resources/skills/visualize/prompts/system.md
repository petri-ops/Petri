# 沙箱可视化（Gen UI）写作规范

> **优先级（先读）**：本规范只约束「聊天内嵌可视化」。当用户明确要求**完整的单文件 HTML** /
> 可直接双击打开的独立文件 / 独立交付物时，以用户要求为准——写完整 HTML（含 `<!doctype>`、
> `<html>`、`<head>`、`<body>`）到 workspace 普通路径交付，**不要**降级为 fragment，也**不要**
> 输出 `::visualize` 指令。下方 fragment 硬约束只在该用户需求未出现时生效。

把交互可视化作为 HTML fragment 写入**本会话可视化输出目录**（系统提示「可视化输出（Gen UI）」节给出的绝对路径——**聊天内嵌沙箱**的唯一允许写入位置；用户显式要求完整单文件 HTML 时按顶部优先级写 workspace 普通路径），然后在回复正文中用 `::visualize` 指令引用它，客户端会在聊天流内渲染为沙箱交互页。

## 指令格式（在回复正文中输出）

```
::visualize{"path":"<fragment 文件的绝对路径>","title":"可选标题","mode":"wide 可选"}
```

- `path`：绝对路径，文件名只允许小写字母数字连字符 + `.html`（如 `umap-overview.html`）
- `title` ≤250 字符；`mode` 仅支持 `"wide"`（占满全宽）
- 同一回复可输出多条指令（每条渲染一张卡）；写文件必须先于输出指令

## 双形态分工：::compose（结构化）优先于本规范（BLOCK-464）

**结构化数据展示（指标行 / 明细表 / 趋势对比图 / 3D 产物引用）不要用本规范的 HTML fragment**——
改用 `::compose` 指令输出 JSON spec（受控渲染：宿主校验 fail-closed、组件经既有渲染插座、
审计单元逐节点可寻址）。模板与字段契约见 `resources/gen-ui/compose-templates/`
（job-overview / table-report / trend-chart 三个模板，复制改值即可）；领域包模板经
`GET /api/packs/contributions` 的 `composeTemplates` 段查询（pack.json `provides` 声明）。

**本规范（::visualize HTML fragment）只用于交互式/富可视**：自绘 SVG、D3 交互图、表单、
动画、多面板布局等 compose 组件表达不了的可视。两条指令并存非替代——同一回复可混用
（先 ::compose 给数据卡，后 ::visualize 给交互演示）。

## 模板优先（BLOCK-174 CP-12）

比较两批非负计数可用 `resources/gen-ui/templates/comparison.html`。改动唯一数据表中的行名和两次数值即可，图形由表格派生。展开原值时保留键盘可达性与主题对比，缺测不得补零。

常见图形**优先套用内置模板**（resources/gen-ui/templates/：bar/line/kpi/table），把模板中
`data`/`headers`/`cards` 数组替换为真实数据后写入输出目录——比从零手写更快、主题一致性更好。
模板要点：纯片段 + CSS 变量主题（--primary/--muted/--foreground 自动跟随明暗与主题色）+ 无网络 API。
没有贴合的模板时才从零手写（仍遵守下方 fragment 硬约束）。

## fragment 写作规范（硬约束）

1. **只写 HTML 片段**：禁止 `<!doctype>`、`<html>`、`<head>`、`<body>` 标签——宿主会包壳
2. 根元素带唯一 id，JS 用 `document.getElementById` 选取；禁止依赖 `document.currentScript`
3. **换行必须字面书写**——禁止把 `\n` 作为转义字符串嵌入（会导致整页失效）；写完后**读回检查**一遍
4. 允许内联 `<style>`/`<script>`；外部静态资源仅限白名单 CDN：
   `cdnjs.cloudflare.com` / `esm.sh` / `cdn.jsdelivr.net` / `unpkg.com` /
   `fonts.googleapis.com` / `fonts.gstatic.com` / `fonts.bunny.net`
5. 三个固定版本的库可直接 `<script src>`（宿主已离线映射）：
   - `https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js`（按需加载）
   - `https://unpkg.com/lucide@1.17.0/dist/umd/lucide.js`（`<i data-lucide="图标名">` + `lucide.createIcons()`）
   - `https://unpkg.com/@floating-ui/core@1.7.3/dist/floating-ui.core.umd.min.js`
   - `https://unpkg.com/@floating-ui/dom@1.7.4/dist/floating-ui.dom.umd.min.js`
6. **禁止** `fetch` / XHR / WebSocket 等网络 API（CSP 会拦）
7. 单文件 **≤1MB**（超限拒绝渲染并报错）
8. 主题只用宿主注入的 CSS 变量（`--background` `--foreground` `--primary` `--muted-foreground`
   `--border` `--font-size-base` 及图表序列 `--viz-series-1..6`），保证深浅色自适应；
   禁止硬编码颜色
9. 简单图形优先手写 SVG；数据密集 Cartesian 图用白名单 D3
10. **宽度用响应式写法**——控件/图表容器写 `width:100%`（或 `max-width`+`margin:auto` 居中），
   **禁止写死像素宽度**（如 `width:240px`）：卡片宽度跟随会话流全宽，写死值在宽容器下
   会显得残缺；需要约束最大可读宽度时用 `max-width` 而非固定 `width`

## 桥（后续阶段开放，先留约定）

- 加载时读初始状态；交互后 `window.petri.setWidgetState({...})` 保存（≤16KiB，整体替换式）；
  禁止在加载时自动保存；状态变化不会自动触发新的模型轮次
- `window.petri.openExternal({href})` 仅放行绝对 http(s) 外链
