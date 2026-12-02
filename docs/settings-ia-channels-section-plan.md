---
capability: settings-ia-channels-section
status: proposal-only
kind: design-plan
canonical: false
truthDomain: settings-ia-channels-section
entrypoint: docs/README.md
registeredAt: 2026-11-25
owner: main-agent
phase: G0
---

# 设置页 IA：能力渠道从左栏独立成区（一页式方案 · 只出方案不实现）

> 发令：Orca 5d7d49cd dispatch msg_57432b204748（主人 2026-11-25 原话「Petri 设置中 模型接口的能力渠道 是不是应该展开到左侧呢 目前收到 模型接口中有点不合适，了解规划一下」）。
> 本件=方案评估，**不写实现、不 push、不碰主人 dev 实例 3000/3001**。观感留主人过目零代签。
> 核码方式与纪律：不盲信台账，逐文件核真（C-32/C-43）。

## §1 核码现状（真源逐项复核）

| 项 | 真源 | 核码结论 |
|---|---|---|
| models 分区描述 | `DesktopSettingsPanel/types.ts:50` | `description:'模型、API Key 与能力渠道'` ✅ 与兴奋说的一致 |
| 左栏 NAV_GROUPS | `SettingsNav.tsx:24-28` | 「能力」组仅 `['models']` ✅；core 5 组（models/appearance/desktop/usage/maintenance）|
| 渠道面板体量 | `sections/ChannelPreferencePanel.tsx` | 421 行（联网检索后端/OCR 渠道/语音渠道=local SenseVoice+whisper 二选一下载/ASR 语言/TTS 声音）✅ |
| 挂载方式 | `DesktopSettingsPanel.tsx:257` | 在 `activeSection==='models'` 的自定义 Tab「自定义」分支内，默认折叠（`ChannelPreferencePanel.tsx:251` `▸ 能力渠道`）✅ |
| 设计源前提 | `docs/settings-ia-simplification-design.md:78` | 「不新增左栏分组——设置页骨架本轮一次定型」且 §六 P6 ASR/TTS「暂缓，需求触发再进」——**前提已失效**：BLOCK-519 语音本地模型已落地，主人前次「语音本地模型没有配置选项」困惑正是折叠太深 ✅ |
| 搜索可达性 | `lib/settingsSearch.ts:39-40` | `models` 条目关键词已含『渠道/搜索/检索后端/OCR/能力渠道』——新分区后须拆关键词，否则搜索命中错误分区 |
| 深链 | `types.ts:79 normalizeInitialSection` | 合法 id 原样返回；`general|diagnostics→maintenance`；未知 id→undefined（落默认）。新增 channels 合法值即自动支持 `?section=channels` |
| showAiSave | `DesktopSettingsPanel.tsx:154,606` | `activeSection==='models'` 才显示「保存模型接口」底栏——channels 独立页天然不显示，零改动 |
| 图标库存 | `components/icons/Icon.tsx` | `globe` 已被 network 用；`puzzle`/`layers`/`command`/`settings` 未占用——新分区须选未用图标避免重复 |
| 第二真相源 | `lib/settingsSearch.ts:14-26` | `SettingsSectionId` 与 `SettingsSection` 重复定义（本次不重构，须同步新增 channels）|
| 测试门 | 见 §4 | `SettingsNav.test.tsx:24-26` 硬编码 core 5 组 + navButtons=5；`settingsSearch.test.ts:16-18` 双向逐项相等；`test/block201-settings-baseline.test.mjs` |

## §2 推荐方案（主推，附替代切法理由）

**新增 core 分区 `channels`，id=`channels`，label「能力渠道」，放左栏「能力」组第二项（models 之后）。** 把 `ChannelPreferencePanel` 从 models 自定义 Tab 的折叠块移出，作为 `activeSection==='channels'` 的独立页；面板内部三个渠道块（联网检索后端 / OCR 渠道 / 语音渠道）由折叠改为**分区内常驻分组标题**（页面级不再套一层折叠）。

- `VisionRoleBinding` / `EmbeddingRoleBinding` **留在 models**——它们是**模型能力声明**（给哪个模型绑 vision/embedding 角色、与 Endpoint 的默认模型/能力列同源），不是「后端渠道」；移走会把模型配置割裂成两处，且 UI-706 加映的「隐藏视觉/思考列、保留向量绑定」语义依附 Endpoint 行详情在场。检索后端 / OCR / ASR/TTS 是**选择哪个服务提供方**，二者边界清晰。
- **替代切法（不采纳）**：把 vision/embedding 也移入 channels——理由不足：它们是 per-model 能力声明而非全局渠道选择，且现有测试/UI 契约（`VisionRoleBinding.test.tsx`/`EmbeddingRoleBinding.test.tsx`）与 Endpoint 行模型列表耦合，迁移收益小于割裂成本。

## §3 三个明确决策

1. **进 core（5→6）还是 advanced？** → **进 core**，core 5→6。理由：语音本地模型已落地、主人两次困惑（配置选项藏太深）证明是日常可达需求；advanced 折叠会重蹈「藏太深」覆辙。左栏「能力」组变 `['models','channels']`，视觉上两项并列即回答主人「展开到左侧」的诉求。
2. **默认展开还是保留折叠？** → **分区级常驻、面板内不折叠**（原 `▸ 能力渠道` 外层折叠移除）。分区即入口，无需再点两次；三个渠道块用分组标题 + 适度间距，保持「文字少、收敛不占空间」（用户审美通则）。
3. **深链兼容策略？** → 新增 `channels` 为合法 `SettingsSection`/`SettingsSectionId`，`?section=channels` 直达；旧值（`general`/`diagnostics→maintenance`、其余原样）不变。models 的旧深链不失效（模型页仍在）；搜索索引同步拆关键词（`models` 保留模型/Key/Endpoint/vision/向量关键词，`channels` 拿渠道/检索/OCR/ASR/TTS/SenseVoice/whisper 关键词），双向相等门继续钉。

## §4 落地文件清单与门禁（实现阶段，本件不做）

**产品代码（预期）**：
- `DesktopSettingsPanel/types.ts` — `SettingsSection` 加 `channels`；`SETTINGS_SECTIONS` 加条目（core，图标 `puzzle`）；`normalizeInitialSection` 自动兼容（合法值原样）。
- `SettingsNav.tsx` — NAV_GROUPS「能力」组加 `channels`。
- `DesktopSettingsPanel.tsx` — 加 `activeSection==='channels'` 分支渲染 `<ChannelPreferencePanel />`（去掉 models 分支里的挂载与外层折叠注释）。
- `sections/ChannelPreferencePanel.tsx` — 去掉自带折叠壳（`open` state/按钮），改分区内常驻分组。
- `lib/settingsSearch.ts` — `SettingsSectionId` 加 `channels`；索引拆条目、关键词分流。
- 样式：复用现有 `styles.field`/`petri-settings-section`，不新增 token（若需分组标题样式走 `petri-css-theme` 契约）。

**测试/HK-01 门禁**：
- HK-01 红绿先行：①`SettingsNav` 出现 channels 按钮且「能力」组两项；②深链 `?section=channels` 落 channels；③models 页不再含 ChannelPreferencePanel、channels 页含之；④搜索『语音/OCR/检索后端』命中 channels 而非 models。
- 邻域：`SettingsNav.test.tsx`（core 5→6 断言更新）、`settingsSearch.test.ts`（逐项相等门自动抓漂移）、`ChannelPreferencePanel.test.tsx`（去折叠壳后断言改分区内常驻）、`SettingsToolbar.test.tsx`、`VisionRoleBinding.test.tsx`/`EmbeddingRoleBinding.test.tsx`（models 回归）、`test/block201-settings-baseline.test.mjs`。
- 静态：`quality:types`、`quality:lint`（0 error）、`theme-token-contract`（新增 sm 字号若需）、`ui:audit:check`、`docs:check`、`gate:code-size`（面板移出后 DesktopSettingsPanel.tsx 应净减行，不触发棘轮）。
- 实机：隔离栈 9223（离屏/小窗，跑完即 kill、不设 `PETRI_TEST_ONSCREEN`），HMR 只读核对新源；**主人 3000/3001/9222 零触碰、只给主人看 HMR 不重启**。
- 观感：截图留证（`acceptance/settings-ia-channels/`），零代签，留主人过目。

## §5 体量与风险一句话结论

**S（约 6 个前端文件 + 4 类测试断言更新）**——纯 IA 迁移零新依赖零新数据源，最大风险是「core 5 组」硬编码断言与搜索索引双向门漂移（由现有机械门禁自动抓真），以及 owner 观感未定（零代签待过目）。
