---
name: petri-css-theme
description: Use when creating/modifying pages, components or styles; dark mode and theme tokens; reviewing CSS diffs. 新建页面/组件、写样式、暗色模式与 token、评审 CSS diff 时使用。
---
> 归属（2026-12-15 H5 新结构）：**Petri 宿主专用** — Petri 海军蓝 token 阶梯与前端 CSS 门禁。


# Petri CSS 主题一致性（海军蓝家族）

## 1. 暗色 Token 阶梯（唯一合法深色底来源，全部 `--petri-*`）

| 层 | token | 值 | 用途 |
| --- | --- | --- | --- |
| 画布 | `--petri-bg-canvas` | #0b1220 | 内容页/卡内 inset |
| 面板 | `--petri-bg-surface` | #111a2e | 容器/左栏/标题栏/输入框 |
| 卡片 | `--petri-bg-subtle` | #182339 | 卡片/内嵌面板 |
| 浮层 | `--petri-bg-elevated` | #1d2945 | 弹层/浮面 |
| 边框 | `--petri-border`/`-strong` | #243149/#324466 | 分隔线 |
| 文字 | `--petri-text`/`-secondary`/`-tertiary`/`-muted` | #e6edf3→#6b7689 | 四级 |

悬停=`--petri-hover`；选中/激活=`--petri-accent-bg`+`--petri-accent`。

## 2. 铁律（门禁会咬）

1. **禁未定义 token 与裸色值**：主题色必 `var(--petri-*)`；禁 `var(--color-*)` 遗留家族（零定义、暗色漏白）与裸 hex/rgba；新 token 先在 custom.css 亮暗双套定义。
2. **禁 slate 灰系字面量**：`rgba(148,163,184,α)`、`#0f172a`、`#1b1b1d`、`#334155` 等 infima 遗产。
3. **infima 特异性**：infima 暗色用 `html[data-theme='dark']`（0,1,1）；只写 `[data-theme='dark']`（0,1,0）是死字，暗色覆盖块须 `html[data-theme='dark'], [data-theme='dark']` 双选择器。
4. **层级方向**：卡片/面板不得比所在页面更深（页面=surface→卡片=subtle）。
5. **全局元素级规则溅射**：`global.css` 的 `code`/`pre`/`a`/`table` 对全部组件生效——组件内语义元素须显式中性化（background/border/padding/border-radius）或改用 `span`/`div`（保留 `font-family: var(--petri-font-mono)`）；新增元素级规则前先评估溅射面。
6. **页头标准件**：独立页头部 = `global-page.module.css` 的 `.backBtn` + 图标 + 标题/副标题；页面级不放关闭钮（关闭归标题栏系统控件）；返回按钮样式唯一真源即 `.backBtn`，勿复制。

## 3. 验证与视觉验收红线

- token 实况用 `getComputedStyle(documentElement).getPropertyValue('--petri-x')`——定义了 ≠ 生效。dev 栈走 Vite HMR，打包版不跟随；合成 CDP mouseMoved 不触发 `:hover`（hover 色用内联注入+截图像素采样）。
- DOM/几何断言通过 ≠ 视觉验收通过。悬浮/滚动容器/长内容/嵌套布局的四条红线：
  1. **元素级截图过目**：组件区域裁剪放大确认形态，不许只凭 boundingClientRect 合格就宣布修复。
  2. **溢出参照系=可视列边界+祖先链走查**：自目标向上逐层查祖先右缘 ≤ 可视列右缘；禁用组件子树内部容器当 host。
  3. **长内容三态必测**：完整容纳 / 框内滚动（滚动条须可见，需显式 `::-webkit-scrollbar` token 化样式）/ 窄视口 ≤900px 不越出宿主列。
  4. **`min-width: 0` 贯穿 flex/grid 祖先链**：自可视列容器逐层查 `min-width:auto`。

## 4. 门禁与评审

- `cd frontend && npx vitest run src/styles/theme-token-contract.test.ts`：token 定义覆盖 + slate/遗留 token 零残留 + 暗色块特异性形态。
- CSS diff 按 `$petri-code-review`，对照 §1/§2 逐条过。

## 5. 布局层修改（用户裁决 2026-11-03 · 事故制度化）

- **布局层只重构不追加**：容器尺寸/行列/定位（`display`/`grid-template-*`/`flex-*`/`position`/`width`/`height`/`inset`/`gap`/`padding` 等容器级规则）禁止在文件末尾追加覆盖；直接改写主定义，或抽独立 layout 文件（`XxxLayout.module.css` 只放容器；主样式只放内容/元素样式）。
- **单一真源 + 旧规则失效**：一个可视区布局只有一个定义处；迁移靠改类名让旧规则成为死代码，不靠 `!important`/更高特异性；布局改动不写进视觉精修层。
- **改完量测四块几何**：`getBoundingClientRect()` 取 `{x,y,w,h}`，断言无重叠（A.right ≤ B.left）+ 同行同宽（y/w）+ 不溢出父容器；截图只验观感，量测才验结构。
- **规则数阈值**：同一文件里同一类名的容器规则 >3 处 → 立即重构，不再调参。

## 6. 卡片/容器高度链路（用户裁决 2026-11-04 · 事故制度化）

- **高度链路完整**：可滚动卡片 = 父容器 `min-height:0`（grid/flex 子项）→ 卡片 `display:flex; flex-direction:column; min-height:0` → 内层列表 `flex:1; min-height:0; overflow:auto`；缺一必有空白死区。
- **禁固定高度**：会随布局变化的容器禁止固定 `height`/`max-height`；只允许恒定元素（图标/行高/6px 把手）或用户/布局可覆盖的默认值（写在 `var(--x, 196px)` fallback，不写死在属性上）。
- **换算取活 DOM**：坐标/百分比/覆盖断言从 `getBoundingClientRect` + viewBox/容器实测取系数，禁止「声明尺寸×倍率」硬编码。
- **提交前自问**：「拖到两倍大/窗口缩到一半会怎样？」能答「列表滚动/内容缩放/空白由弹性区吸收」才算链路完整；否则即缺陷。
- **验证**：量测四块几何 + 实机 flow 断言「拖拽/缩放后列表视口 ≈ 卡片内容区」（实测比 ≥0.8）；固定值缺陷只有布局变化才显形。
