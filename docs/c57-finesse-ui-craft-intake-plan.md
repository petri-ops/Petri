---
capability: c57-finesse-ui-craft-intake
status: completed
goal: 基于本地归档的 Finesse 系列方法论，独立实现双轨 UI 工艺：轨道 A 强化 Petri 自身开发与克制微动效规范；轨道 B 为 Petri 通用 Agent 内置原创零依赖产品 Skill 并打通技能手册分层渐进披露。
acceptance:
  - 用户已授权双轨实施，定向回归、离屏实机、完整性与收口门禁留证。
  - 零新运行时依赖；产品面全部采用洁净室原创文字与零外部依赖样例，不复制上游代码/文案/GSAP/Apple 媒体。
  - 轨道 A 不破坏 Petri 沉稳克制气质、docs/design-charter.md 与 theme-token-contract 棘轮。
  - 轨道 B 解决 server/agent-tools/skill-tools.js 的 8000 字符与 12 条索引上限，使大模型可按需分段读取手册。
reopen: 若需引入外部动效/渲染运行时库（如 Remotion/Three.js/GSAP），须另立依赖裁决票；本包不覆盖 G1+。
---

# C-57 — UI 工艺双轨内化

用户于 2026-12-27 明确要求「在保持 Petri 沉稳克制气质的前提下，吸收其微动效与无障碍标准」「第二轨将其转化为独立 Skill」。按 P0 → P1 → P2 串行实施。证据目录 `acceptance/c57-ui-craft/`。共用现有索引和注册表，分章替代长文堆叠。UI 观感独立记账。

## §1 来源与本地只读归档快照

三个 MIT 开源参考仓已完整克隆至主仓同级目录 `../Petri-reference/`（与 `ZCode`、`orca` 等参考仓并列，不污染 Petri Git 树）：

| 仓库 | 本地路径 | HEAD commit | 提交日期 | LICENSE | LICENSE SHA-256 | 规模摘要 |
| --- | --- | --- | --- | --- | --- | --- |
| `mouse-lin/finesse-skill` | `../Petri-reference/finesse-skill` | `c7a91448baf6e98fecf542915cdb7e3155bddc45` | 2026-10-23 | MIT | `eb21a561decb7f663dfcf3bc12fc07055f19ea20c814520eca04e011c1f3c8e0` | 31 篇 references、30 个 HTML 样例、本地静态检查器 `detect.mjs` |
| `mouse-lin/finesse-brief` | `../Petri-reference/finesse-brief` | `d1f45618b605587b882a20d72eb0d8ec666990bd` | 2026-08-04 | MIT | `eb21a561decb7f663dfcf3bc12fc07055f19ea20c814520eca04e011c1f3c8e0` | 9 篇 references、个人域/系统域工作台架构规范 |
| `mouse-lin/frame-smith` | `../Petri-reference/frame-smith` | `44b7e716971b46ab801f302d3ba34c5b61442e9f` | 2026-07-24 | MIT | `eb21a561decb7f663dfcf3bc12fc07055f19ea20c814520eca04e011c1f3c8e0` | 12 篇 references、动效地板/节拍/反廉价动效原则 |

内部审计流水已 append-only 追加至 `acceptance/capability-intake/provenance.jsonl`（`ci-2026-12-27-001` ~ `003`）。

### 显式排除清单（绝不拷入 Petri）

1. **`examples/apple/media/product-study-*.{jpg,png}`**：`ASSETS.md` 明示为 Apple 产品影像与商标权益资产，仓库 MIT 协议不构成再许可。
2. **`examples/lib/{gsap,Draggable,Flip,ScrollTrigger}.min.js`**：文件头标注 `Copyright 2025, GreenSock. All rights reserved.`（Standard License，非 MIT）。
3. **冗余 IDE 镜像目录**：`.trae/`、`.trae-cn/`、`.codebuddy/`、`.doubao/`、`.cursor/`、`.github/copilot-instructions.md` 均为多份副本。
4. **外链与重运行时依赖**：部分 HTML 样例引用 Google Fonts（`fonts.googleapis.com` / `fonts.gstatic.com`），`frame-smith` 强依赖外部 Remotion / HyperFrame 运行时；均不符合 Petri 本机离线、零新依赖原则。
5. **非 Petri 气质模块**：营销站点 Hero 视觉引擎、WebGL 流体/3D 炫技、重噪点/重暗角、Apple 宣传页范式不进入 Petri 自身 UI 规范。

## §2 版权合规与产品面免署名方案（洁净室原创重写）

- **引入限制**：若直接复制 MIT 仓库的代码、文案或模板文件，按 MIT 条款必须随副本保留版权声明；不可在直接复制的前提下隐藏来源。
- **合规路径**：实施阶段采用**洁净室原创重写（Clean-Room Rewrite）**：
  - 只提炼不受著作权保护的抽象概念：场景分类逻辑、设计旋钮维度、反廉价检查项、配色中性阶梯原则、状态完备度、微交互物理阻尼与节拍规律；
  - 所有落入 Petri 产品目录（`resources/skills/`、`resources/gen-ui/`）与开发规范（`.agents/skills/`）的文字、代码、CSS 变量与零依赖 HTML 示例均由 Petri 从零独立编写，不使用上游原句、原变量名、原品牌案例或第三方图片/JS 包；
  - 本次内置 Skill 与样例独立编写，产品面不展示上游来源，同时内部 `provenance.jsonl` 保留完整只读参考审计记录以满足仓内 `capability-intake` 门禁。

## §3 原子化拆解与 Petri 现状缺口对照

| 能力原子 | 来源概念 | Petri 现状对照 | 缺口判定 | 处置策略 |
| --- | --- | --- | --- | --- |
| 场景路由（Brand / Product / Commerce / H5） | `finesse-ui` register 路由 | `resources/skills/design-brief` 仅覆盖 Petri 内部风格说明，无通用多形态路由 | 真缺口 | 轨道 B 吸收（原创中文手册） |
| 设计旋钮（辨识度 / 表现力 / 信息密度） | 三旋钮调节模型 | `aesthetic-atlas` 有原则但缺参数化档位 | 部分已有 | 轨道 A 约束 Petri 默认值（低表现力/中高密度）；轨道 B 开放给用户项目 |
| 反廉价清单与机械静态检查 | `anti-cheap.md` + `detect.mjs`（19 条规则） | `theme-token-contract.test.ts` 管色值棘轮；缺渐变字/侧条装饰/`transition: all`/缺 `reduced-motion`/无效本地引用等通用检查 | 部分已有 | 轨道 A 精简并入 Petri 审校；轨道 B 转成原创零依赖检查清单 |
| AI 委派工作台工艺 | `ai-console.md`（三时态、运行流、九态、常驻停止、审批卡、成本回执） | Petri 已有 `SimpleChat`、`ToolActivityDock`、`ApprovalCard`、`ContextBudgetBar`，缺系统化验收清单 | 部分已有 | 轨道 A 沉淀为 Petri 自身迭代检项；轨道 B 收入通用产品 UI 规范 |
| 交互微动效与手势物理 | `interaction-motion.md`、`frame-smith`（`motion-floor` / `anti-cheap-motion`） | `docs/design-charter.md` 有 `--petri-duration/ease`，缺进出非对称时序、跟手阻尼与反全员 fade-up 清单 | 真缺口 | 轨道 A 严格筛选克制反馈微动效；轨道 B 覆盖通用网页/H5 手势物理 |
| 产品级中性色阶与手搓零依赖图表 | `product-palettes.md` + `chart-crafting.md` | `resources/gen-ui/templates/` 仅 4 个基础片段（bar/kpi/line/table） | 真缺口 | 轨道 B 补原创 SVG 零依赖图表与主题变量配色模板 |
| 工作台架构前置定义（个人域/系统域、数据底座、11 种结构） | `finesse-brief` | `design-brief` 偏界面级，缺业务对象/数据流前置收敛 | 真缺口 | 轨道 B 扩展通用工作台规格分支 |
| 3D 展示引擎 / 流体 Shader / 宣传视频合成 | `hero-engines.md`、`3d-effects.md`、`frame-smith` Remotion | 非 Petri 主线，且需新增重运行时依赖 | 不适用（拒收） | 显式排除，不进本包 |

## §4 双轨内化设计（Petri 特性优先）

### 轨道 A：Petri 自身开发与微交互动效升级（沉稳、克制、本地主权）

- **落点**：更新 `.agents/skills/petri-ui-design` 与 `.agents/skills/aesthetic-atlas`（同步 `.claude/skills/` 与 `.codebuddy/skills/` 符号链接桥，不产生副本）。
- **严格贴合 Petri 气质**：
  1. 维持「文字少、布局和谐、默认收敛、无营销腔、无炫技」核心偏好；
  2. 只吸收**服务于理解与操控反馈的微动效**：状态切换克制缓动、弹层进快出慢与原位锚定、流式与加载去闪烁、全部动画配 `@media (prefers-reduced-motion: reduce)` 硬地板；明确禁止「全元素统一上浮淡入」「循环装饰光效」「长时阻断动画」；
  3. 沉淀 Petri **AI 工作台质感检项**：三时态同屏清晰、停止入口常驻可达、审批卡信息与风险边界透明、工具耗时与上下文成本可溯源；
  4. 按需新增轻量只读静态巡检规则（纯 Node 零依赖），专抓 `transition: all`、缺 `reduced-motion`、无语义硬编码色彩与失效相对资源引用——仅报告不阻断存量，与 `theme-token-contract.test.ts` 分工不重叠。

### 轨道 B：Petri 通用 Agent 内置产品 Skill 升级（离线、零依赖、原创案例）

- **落点**：
  1. 新增原创内置产品 Skill `resources/skills/ui-craft/`（含分层 `prompts/` 参考册，注册进 `resources/skills/manifest.json` 并由 `scripts/post-s7-skill-integrity.mjs --write` 生成 `builtinSha256`）；
  2. 升级 `resources/skills/design-brief/`（清晰分流「Petri 内部界面」与「用户通用网页/工作台规格」，补业务对象与数据底座章节）；
  3. 升级 `resources/skills/visualize/` 与 `resources/gen-ui/templates/`（补原创纯 CSS/SVG、零外链 CDN、零字体请求、自适应暗亮变量的高质感交互样例）。
- **启动时的底座约束（实施前快照）**：
  - `server/agent-tools/skill-tools.js:25` 当前硬编码 `PROMPT_CHAR_BUDGET = 8000` 字符截断；
  - `server/agent-tools/skill-tools.js:226` `buildSkillsIndexBlock` 当前硬编码 `list.slice(0, 12)`，而 `resources/skills/manifest.json` 已有 **14 个**内置 Skill，新增 `ui-craft` 会挤出索引；
  - 方案：给 `skill_get` 增加可选的受控 `section` / `ref` 参数（白名单校验仅允许读取该 Skill 目录内的 `.md` 参考文件，严防路径逃逸），同时保留单次 8000 字符预算实现真渐进披露；索引块优先按相关性排序或适度放宽摘要上限并保持 ≤2200 字符硬顶。

## §5 Petri 形态自检（魂与形）

- **与通用 Agent（ZCode/Codex 等）的差别在哪？**
  1. **本机离线主权**：所有手册、配色体系、SVG 图表与交互样例零外链 CDN、零外部字体、0 新依赖，断网可用；
  2. **全链可审计**：起飞前检查、静态巡检项与 `builtinSha256` 完整性摘要全部机读可验；
  3. **证据自证**：交付必区分「静态门禁通过」与「实机渲染/人眼观感」，观感零代签。
- 不造第二套治理/设计体系/Skill 注册表；不碰 G1+。

## §6 实施切片与验收

按以下三切片验收：

| 切片 | 范围 | 预期门禁 | 风险与缓解 |
| --- | --- | --- | --- |
| P0 轨道 A | 更新 `.agents/skills/petri-ui-design` + `aesthetic-atlas`（Petri 克制微动效与 AI 工作台检项 + 轻量静态巡检思路） | `hygiene:check` / `docs:check` / 对应契约测试 | 风险：风格偏移。缓解：严守 `docs/design-charter.md` 优先规则 |
| P1 技能底座 | `server/agent-tools/skill-tools.js` 补受控 `ref` 分段读取与防路径逃逸单测 + 解决 12 条索引截断 | Node HK-01 单测（含越界路径负测）+ `test:changed` | 风险：上下文膨胀。缓解：单次仍受 `PROMPT_CHAR_BUDGET` 限制 |
| P2 轨道 B | 新增原创 `resources/skills/ui-craft/` + 升级 `design-brief` / `visualize` / 原创零依赖模板 + `manifest.json` `builtinSha256` | `skills:check` / `post-s7-skill-integrity.mjs --check` / `test:changed` | 风险：版权混入。缓解：洁净室重写 + 禁止拷贝上游 HTML/JS/媒体 |

- **依赖变更**：0 新依赖。

## §7 实施记录

- P0 沿用宪章 D6 和现有焦点环。浮窗原位显现，关闭立即回位，主动移焦不回抢。两处开发技能的发现桥均为相对软链接。新增动效、外链、色值与引用按更改面检查。
- P1 注册表保留单入口。内置技能在 `prompts.refs` 声明章节名，Agent 与 MCP 共用只读投影，仅接受本技能 prompts 下的普通 Markdown 文件。章节与主手册正文上限均含截断标记。索引在 2200 字符内先保留名称，均分摘要空间。
- P2 `ui-craft` 随内置清单交付，五章按需读取。设计说明分流宿主和用户项目，`visualize` 改用正文文件契约。比较图按表格实值绘制，缺测不补零，无外部请求。
- 原创范围为新增手册、示例及本次交互逻辑。参考仓仅供归纳原理。未引入媒体、库、字体、上游模板或任何运行依赖。
- [离屏证据](../acceptance/c57-ui-craft/) 含键盘、动效和模板。UI-828 原记为 `in_progress`，已于 2026-12-27 经 owner 实机确认翻 `verified`（提交 `fb32bb032` / 签收 `b534f6e64`）；后续全工作台微动效补强 UI-830（提交 `b534f6e64`）亦已翻 `verified`。未进行读屏软件实测。

## §8 验收边界（2026-12-27）

实施已落地，完整收口未通过，状态保持 active。无新依赖，不修改历史验收资产和门禁阈值。

| 检查 | 本轮结果 |
| --- | --- |
| 技能 | 15 个内置条目的清单、目录摘要通过。当前本机 19 条可见技能的索引占 2037 字符，包含 ui-craft。 |
| 原创与离线 | 新增手册和样例未引入上游资源。比对三份归档的技能 Markdown 与样例 HTML，长度至少 32 的相同整行仅一条标准 CSS 等宽数字声明。此检查只验证文字重合范围。 |
| 直接回归 | Node 30/30，含双入口、索引、越界、软链接、预算及离线巡检。Vitest 相关文件 71/71、映射文件 69/69，范围有交集。主题契约与浮窗单跑 31/31。TypeScript 通过，ESLint 0 error。 |
| 实机 | [浮窗记录](../acceptance/c57-ui-craft/ui-828-budget-live-darwin.json) 9/9。[图表记录](../acceptance/c57-ui-craft/comparison.json) 使用本机 Electron 与 Gen UI 外壳，在 320 CSS 像素下逐项检查亮暗两色、缺测、零值和空集合。 |
| 仓库门禁 | 技能、完整性、卫生、文档及 UI 台账通过。最终 closeout 在 test:changed 停止，Node 694 通过、4 跳过、6 失败。四项跳过涉及打包产物、领域插件及 live 样例。 |

六项失败均在本包前的 `03967b883` 独立检出复现。涉及 helpers 与 agent-tools 既有双向依赖、kernel 消费文件计数、性能基线源码指纹、主循环尺寸锚、已删除设置组件的测试映射以及旧测试文件命名。另查到存量 console、MCP 采样与内联色值负测、历史证据体积问题。仅记录，不以跨机采样重写性能基线，不为过门修改无关代码。

### 正式收口结论（2026-12-27）

用户确认「翻了 / 我说行」，工作包由 `active` 翻 `completed`，层 1 单包串行槽位清空。`UI-828` 与后续 `UI-830` 均已翻 `verified`（dev Electron 边界内）。专项契约测 `test/ui-craft.test.mjs`（8/8）与 `test/ui-830-motion-craft.test.mjs`（3/3）、`skills:check`（15/15 内置 Skill）、`post-s7-skill-integrity.mjs --check`、`docs:reconcile`（零候选）、`docs:check`、`ui:audit:check`、`hygiene:check` 均 PASS，0 新依赖；`npm run closeout` 的 `[1/37]–[4/37]`（`audit:compact --dry-run` / `hygiene:check` / `docs:check` / `ui:audit:check`）PASS，在 `[5/37] test:changed`（93/96）遇 3 条本轮前既有红阻断（`block404` `rules` 550 vs 551、`tracked-consistency` `impact-map.json` 5 条已删文件残留、`S-07` 命名棘轮 336 vs 332），`[6/37]–[37/37]` 未运行；上述既有红测与 6 条本包前存量红测均如实归属、不改无关代码。G0 永久 maintained · G1 进行中（六序按令推进）。
