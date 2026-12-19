// eslint.config.mjs — BLOCK-105 P1 根目录 flat config（单配置跨覆盖 src/ server/ libs/ scripts/ test/ frontend/src/）
//
// 装载决策（D1/D2 预置裁决通过）：typescript-eslint + react-hooks + security 全部
// 装根 devDependencies，不碰 frontend/package.json + lockfile（P6 源绑定红线）。
// 覆盖策略：
//   - frontend/src/**/*.{ts,tsx}：typescript-eslint recommendedTypeChecked（借
//     frontend/tsconfig.json 的 projectService）+ react-hooks + security；
//     strictTypeChecked 留 P2 棘轮逐步收紧（先拿 recommended 层噪音基线）。
//   - src/ server/ libs/ scripts/ test/ 的 JS：js recommended + security（无类型信息，纯语法/反模式层）。
//   - 排除：node_modules / dist / acceptance / .petri-* / vendor（codex/sdk 不属本项目代码面）。
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import security from 'eslint-plugin-security';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'acceptance/**',
      '.petri-*/**',
      '**/.petri-*/**',
      'codex/**',
      '_external-ref/**',
      // openclaw/ = OpenClaw 外部参考镜像（研究对标用，~6.7GB，经 .git/info/exclude 本地排除不入仓，
      // 生成抑制基线的 Windows 侧无此目录）——不属本项目代码面，与 codex//_external-ref/ 同类。
      'openclaw/**',
      // reference/ = 本地第三方源码镜像（ZCode / dsh-superagent-prototype，只读参考对标；
      // .gitignore:118 已排除，不入仓）。与 codex//_external-ref//openclaw/ 同类：
      // 不属本项目代码面，其 lint 违规不得落进本仓抑制台账。
      'reference/**',
      'tmp/**',
      // .zcode/ = ZCode 工作流引擎运行时目录（gitignore；workflow-runs/*.mjs 为引擎自动生成的
      // 瞬态运行日志脚本，非本项目代码面，且每次运行 ID 变化重新生成——不进抑制基线，同 tmp/ 先例）
      '.zcode/**',
      'frontend/dist/**',
      // skill 资产目录：dev-verify flows 用 node 全局但无包上下文，且含合法占位模板
      '.agents/**',
      // Gen UI vendor 第三方压缩库（d3/lucide/floating-ui，BLOCK-166 随包静态资产，
      // sha256 清单校验管完整性）：minified 代码非本仓源码面，同 node_modules 先例不 lint
      'resources/gen-ui/vendor/**',
      // 内置领域包运行时（owner 裁决包内置）：从 sibling 仓同步的 Node CommonJS 插件，
      // 用 node 全局（require/process/Buffer）且有独立测试与体积门，不走主仓浏览器 lint 面。
      'resources/built-in-packs/**',
    ],
  },

  // ── 基线：所有 JS（src/ server/ libs/ scripts/ test/ 等）──
  js.configs.recommended,
  {
    files: ['build/**/*.js', 'src/**/*.js', 'server/**/*.js', 'host/**/*.cjs', 'libs/**/*.js', 'scripts/**/*.{js,mjs,cjs}', 'test/**/*.{mjs,cjs,js}'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
    plugins: { security },
    rules: {
      'security/detect-object-injection': 'warn',
      'security/detect-child-process': 'warn',
      'security/detect-non-literal-fs-filename': 'off', // 本仓为本地桌面应用，动态路径是常态；靠 allowlist 机制约束
      'no-empty': ['error', { allowEmptyCatch: true }], // 本仓 best-effort catch 模式（BLOCK-97 沉淀），空 catch+注释=合法形态
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },

  // ── 产品 workflow 脚本（vm 沙箱宿主原语，非 Node 模块面）──
  {
    files: ['resources/model3d/workflows/**/*.js'],
    languageOptions: {
      globals: {
        agent: 'readonly',
        parallel: 'readonly',
        pipeline: 'readonly',
        phase: 'readonly',
        recipe: 'readonly',
        log: 'readonly',
        budget: 'readonly',
        now: 'readonly',
        random: 'readonly',
        console: 'readonly',
      },
    },
  },

  // ── frontend/src TS/TSX：类型感知 lint（projectService 借 frontend/tsconfig.json）──
  ...tseslint.configs.recommendedTypeChecked.map((c) => ({
    ...c,
    files: ['frontend/src/**/*.{ts,tsx}'],
  })),
  {
    files: ['frontend/src/**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
      globals: { ...globals.browser },
    },
    plugins: { 'react-hooks': reactHooks, security },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'security/detect-object-injection': 'warn',
      'security/detect-child-process': 'warn',
      'security/detect-non-literal-fs-filename': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      // BLOCK-97 同款 best-effort catch 惯例对 frontend TS 同样成立（BLOCK-105 §7 tail 定性）：
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },

  // ── src/ server/ libs/ scripts/ 的 TS 类型噪音隔离：JS 文件不做类型感知检查 ──
  {
    ...tseslint.configs.disableTypeChecked,
    files: ['src/**/*.js', 'server/**/*.js', 'libs/**/*.js', 'scripts/**/*.{js,mjs,cjs}'],
  },
);
