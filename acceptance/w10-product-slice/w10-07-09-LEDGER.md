# W10-07 文案修复 + W10-09 平台/注释陈旧（2026-12-09）

## W10-07（三处文案漂移）
1. welcome.tsx 命令面板文案：硬编码 ⌘K → `formatCombo('Mod+K')` 平台分支单源（macOS ⌘K / Windows Ctrl+K，与派发键同源 appKeymap）
2. home.tsx 路径输入占位符：`/Users/you/path/to/project`（macOS 路径）→ 平台中性「输入项目工作目录的完整路径」
3. OnboardingChecklist hint：「设置 → 模型服务」→「设置 → 模型接口」（实际标签对齐 settings/index.tsx）

## W10-09（两处陈旧）
1. validate-runtime-first-use.cjs：删硬编码 `platform !== "macos-arm64"` 前置抛错——平台产物有无由 manifest `artifacts[platform]` 决定（plugin-schema.selectArtifact 对缺失抛 typed ARTIFACT_MISSING，错误含 supported 平台清单，禁静默 fallback）；当前平台有产物即可安装校验
2. tool-defs.js 头注释：「71 工具集合恒等」→ 注明拆分时点值 + 现读 124 + 「实际数量以 TOOL_DEFS.length / listTools() 为准，勿引用注释」（防再漂移）

## 验证
- welcome×2 / home 21/21 绿；`quality:types` exit 0
- W10-09 脚本 node --check 过；平台产物契约已有 plugin-schema selectArtifact 契约测试覆盖（typed ARTIFACT_MISSING 三方测试在案）；脚本为 dev 侧校验工具非生产路径，红绿豁免如实登记
