# UI Translation — 原则→可检规则

每个想法必须落成可检决策；不可检=情绪。

- Architecture: 导航阶梯上行；卡片永不比页面深；区域命名+px 预算；窄视口不溢出。
- 留白/hierarchy: 身份面内容 ≤40%；标题上间距 > 下；≤1 个主操作；accent 点=1；每视图 ≤8 处 accent 引用。
- Color: 每产品一套骨架；accent 只给 action/selection/link/focus/status；accent 面积 <5%；正文 ≥4.5:1、大字 ≥3:1、控件 ≥3:1。
- Focus/timing: focus-visible 覆盖；焦点回到来源；只用 token 时长；尊重 reduced-motion。
- 骨法用笔/气韵生动/传移模写: 正面图标、1.5px、平头、几何弧、一套笔触族；不用 emoji 当图标；八态矩阵无空格；加载/空/错说真话；一个控件库；新按钮类=红门。
- Gestalt: 用间距分组；边框只给 input/card/divider 语义。

**Verification**: static（无裸 hex、实测对比、计数）→ mechanical（契约+负测、棘轮只收紧）→ rendered（出厂尺寸元素截图，逐判据 pass/fail，窄视口）→ human-eye（点名标准、≤3 轮、静态不得称 `verified`）。

**Do not conflate**: token 契约 ≠ 视觉质量；一张截图 ≠ 所有状态。
