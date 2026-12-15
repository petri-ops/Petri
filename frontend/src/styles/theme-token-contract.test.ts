import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { familyRootOf, readLogicalSource } from './cssLogicalRead';

const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// UPG-P0-04 — CSS 拆为 @import 桶 + family partials 后走逻辑读取：partial 不单独入列，
// 桶文件按原顺序内联 partials，per-file 棘轮 key/总数保持原口径。
const readSource = (file: string): string => readLogicalSource(file);

function walk(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(fullPath));
      continue;
    }
    if (!/\.(css|ts|tsx|js|jsx)$/.test(entry.name)) continue;
    if (/\.test\.(ts|tsx|js|jsx)$/.test(entry.name) || /\.spec\.(ts|tsx|js|jsx)$/.test(entry.name)) continue;
    if (fullPath.endsWith('.css') && familyRootOf(fullPath) !== null) continue;
    files.push(fullPath);
  }
  return files;
}

function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^\S\r\n])\/\/.*$/gm, '$1');
}

describe('theme token contract', () => {
  it('defines every Petri token referenced in frontend source', () => {
    const definitions = new Set<string>();
    const references = new Set<string>();

    for (const file of walk(srcRoot)) {
      const text = stripComments(readSource(file));
      for (const match of text.matchAll(/--petri-[A-Za-z0-9-]+(?=\s*:)/g)) {
        definitions.add(match[0]);
      }
      for (const match of text.matchAll(/var\(--(petri-[A-Za-z0-9-]+)/g)) {
        references.add(`--${match[1]}`);
      }
    }

    // JS 运行时 setProperty 注入的拖拽期 live token（useResizableColumns），
    // 无静态定义属预期——白名单见 BLOCK-76 会话 🟢 清债登记（AUDIT-LOG 2026-09-08）。
    const JS_INJECTED_TOKENS = new Set([
      '--petri-live-left-width',
      '--petri-live-left-span',
      '--petri-live-right-width',
      '--petri-live-right-span',
      '--petri-live-result-right-width',
    ]);
    const missing = [...references]
      .filter((token) => !definitions.has(token) && !JS_INJECTED_TOKENS.has(token))
      .sort();
    expect(missing).toEqual([]);
  });

  // UI-392 — 海军蓝家族统一后的防回潮门禁（规范见 .agents/skills/petri-css-theme）。

  it('holds no legacy undefined --color-* token references (零定义家族禁回潮)', () => {
    const offenders: string[] = [];
    for (const file of walk(srcRoot)) {
      const text = stripComments(readSource(file));
      if (/var\(--color-/.test(text)) offenders.push(path.relative(srcRoot, file));
    }
    expect(offenders).toEqual([]);
  });

  it('holds no slate-family color literals (navy 家族外禁回潮)', () => {
    const FORBIDDEN = [/rgba\(148,\s*163,\s*184/i, /#0f172a\b/i, /#1b1b1d\b/i, /#334155\b/i];
    // 豁免清单（带理由）：light 终端主题在白底上用近黑文字/ANSI 色，属浅色面
    // 正当用色，非暗色 navy 家族管辖范围。
    const ALLOWED_FILES = new Map([['themes/terminal-themes.ts', new Set(['#0f172a\\b'])]]);
    const offenders: string[] = [];
    for (const file of walk(srcRoot)) {
      const rel = path.relative(srcRoot, file);
      const allowed = ALLOWED_FILES.get(rel.replaceAll('\\', '/')) || new Set<string>();
      const text = stripComments(readSource(file));
      for (const pattern of FORBIDDEN) {
        if (pattern.test(text) && !allowed.has(pattern.source)) {
          offenders.push(`${rel} :: ${pattern}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('dark token-definition blocks in styles/ out-rank infima (html 前缀特异性)', () => {
    // infima 暗色默认用 html[data-theme='dark']（0,1,1）；本仓 styles/ 下的
    // 暗色定义块若只写 [data-theme='dark']（0,1,0）即为死字（UI-392 根因二：
    // --ifm-background-color/emphasis 系曾整块失效）。多行 selector 组
    // （逗号续行）需整组包含 html 前缀。
    const stylesDir = path.join(srcRoot, 'styles');
    const offenders: string[] = [];
    for (const file of walk(stylesDir)) {
      const text = stripComments(readSource(file));
      for (const match of text.matchAll(
        /(?:^|\n)((?:[^\n{}]*,\n)*[^\n{}]*\[data-theme='dark'\][^\n{}]*)\s*\{([^{}]*)\}/g,
      )) {
        const selectorGroup = match[1];
        const body = match[2];
        if (body.includes('--ifm-') && !selectorGroup.includes("html[data-theme='dark']")) {
          offenders.push(`${path.relative(srcRoot, file)} :: ${selectorGroup.trim().slice(0, 60)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  // ============================================================
  // BLOCK-161 W2 — 档位体系 + 门禁棘轮（plan §3-W2；出口判据 §8）
  // ============================================================

  const CSS_FILES = (): string[] => walk(srcRoot).filter((f) => f.endsWith('.css'));

  it('defines the tier token sets (间距 8 档 / 圆角 4 档 / z-index 8 档)', () => {
    const text = stripComments(
      fs.readFileSync(path.join(srcRoot, 'styles', 'global.css'), 'utf8')
      + fs.readFileSync(path.join(srcRoot, 'styles', 'custom.css'), 'utf8'),
    );
    for (const token of [
      '--petri-space-1', '--petri-space-2', '--petri-space-3', '--petri-space-4',
      '--petri-space-5', '--petri-space-6', '--petri-space-7', '--petri-space-8',
      '--petri-radius-sm', '--petri-radius-md', '--petri-radius-lg', '--petri-radius-pill',
      '--petri-radius-seal', '--petri-radius-icon', '--petri-radius-card',
      '--petri-z-base', '--petri-z-raised', '--petri-z-sticky', '--petri-z-dropdown',
      '--petri-z-overlay', '--petri-z-modal', '--petri-z-chrome', '--petri-z-lightbox',
      '--petri-z-toast',
    ]) {
      expect(text).toMatch(new RegExp(`${token.replace(/-/g, '\\-')}\\s*:`));
    }
    // 语义倒挂守卫（审计 P0）：Toast 必须是最高档（原 9999 < TitleBar 10001）。
    const zValue = (name: string) => {
      const m = text.match(new RegExp(`${name.replace(/-/g, '\\-')}\\s*:\\s*(\\d+)`));
      return m ? Number(m[1]) : -1;
    };
    const toast = zValue('--petri-z-toast');
    expect(toast).toBeGreaterThan(zValue('--petri-z-lightbox'));
    expect(toast).toBeGreaterThan(zValue('--petri-z-chrome'));
    expect(toast).toBeGreaterThan(zValue('--petri-z-modal'));
    expect(toast).toBeGreaterThan(zValue('--petri-z-overlay'));
    // 标题栏必须压过普通弹窗（保持顶栏常驻可见），但不得高于 Toast。
    expect(zValue('--petri-z-chrome')).toBeGreaterThan(zValue('--petri-z-modal'));
  });

  it('holds no duplicate token definitions in the same :root/dark block (重复定义禁)', () => {
    const offenders: string[] = [];
    for (const file of CSS_FILES()) {
      const text = stripComments(readSource(file));
      for (const block of text.matchAll(/:root\s*\{([^{}]*)\}|html\[data-theme='dark'\][^{]*\{([^{}]*)\}/g)) {
        const body = block[1] ?? block[2] ?? '';
        const seen = new Set<string>();
        for (const m of body.matchAll(/--petri-[A-Za-z0-9-]+(?=\s*:)/g)) {
          if (seen.has(m[0])) offenders.push(`${path.relative(srcRoot, file)} :: ${m[0]}`);
          seen.add(m[0]);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('dark blocks pair with :root for color tokens (明暗成对棘轮 — 24 个存量冻结)', () => {
    // W3 将把存量清零；本断言冻结现状：新 token 只许成对定义，未配对名单只许收缩。
    const PAIRED_EXEMPT = new Set([
      // 功能性/派生 token：仅亮色语义或由暗色块整体继承（BLOCK-161 W2 核实）
      '--petri-font-scale', '--petri-font-size-xs', '--petri-font-size-sm',
      '--petri-font-size-body', '--petri-font-size-lg',
      '--petri-font-size-xl', '--petri-font-size-2xl', '--petri-font-size-base',
      '--petri-space-1', '--petri-space-2', '--petri-space-3', '--petri-space-4', '--petri-space-5',
      '--petri-space-6', '--petri-space-7', '--petri-space-8', '--petri-live-result-right-width',
      '--petri-titlebar-height', '--petri-radius-sm', '--petri-radius-md', '--petri-radius-lg',
      '--petri-radius-pill', '--petri-radius-seal', '--petri-radius-icon', '--petri-radius-card',
      '--petri-z-base', '--petri-z-raised', '--petri-z-sticky',
      '--petri-z-dropdown', '--petri-z-overlay', '--petri-z-modal', '--petri-z-chrome',
      '--petri-z-lightbox', '--petri-z-toast',
      '--petri-font-sans', '--petri-font-mono', '--petri-mono',
      '--petri-shadow-sm',
      // BLOCK-178 — 功能性尺寸 token（焦点环宽度，非颜色；主题无关）
      '--petri-ring-width',
      // UI-591 — 功能性几何 token（拖拽边界渐晕中心 Y，px；主题无关，同 ring-width 理由）
      '--petri-resize-glow-y',
      // 派生层（color-mix(var(--petri-*)) 自动适配主题）非缺失
      '--petri-accent-weak',
      // BLOCK-167 W0 — 宪章派生 token：border 三语义引用主题变量按元素解析；
      // duration/ease 为非色功能 token（同 space/z 豁免理由）。
      '--petri-border-input', '--petri-border-card', '--petri-divider',
      '--petri-duration-fast', '--petri-duration-base', '--petri-duration-slow',
      '--petri-ease-standard', '--petri-ease-emphasized',
      '--petri-bg-base', '--petri-fg', '--petri-fg-muted', '--petri-bg-elev',
      '--petri-bg-button', '--petri-bg-button-hover', '--petri-bg-hover',
      '--petri-surface-raised', '--petri-bg-surface-raised', '--petri-surface-strong',
      '--petri-border-color', '--petri-text-primary', '--petri-warning-bg', '--petri-warning-text',
      '--petri-warning', '--petri-danger-bg', '--petri-bg-terminal', '--petri-text-terminal',
      '--petri-text-terminal-strong', '--petri-text-terminal-muted', '--petri-text-terminal-prompt',
    ]);
    const rootTokens = new Set<string>();
    const darkTokens = new Set<string>();
    for (const file of CSS_FILES()) {
      const text = stripComments(readSource(file));
      for (const block of text.matchAll(/:root\s*\{([^{}]*)\}/g)) {
        for (const m of block[1].matchAll(/--petri-[A-Za-z0-9-]+(?=\s*:)/g)) rootTokens.add(m[0]);
      }
      for (const block of text.matchAll(/\[data-theme='dark'\][^{]*\{([^{}]*)\}/g)) {
        for (const m of block[1].matchAll(/--petri-[A-Za-z0-9-]+(?=\s*:)/g)) darkTokens.add(m[0]);
      }
    }
    const unpaired = [...rootTokens]
      .filter((t) => !darkTokens.has(t) && !PAIRED_EXEMPT.has(t))
      .sort();
    expect(unpaired).toEqual([]);
  });

  it('holds no bare px font-size beyond the frozen ratchet (裸 font-size 棘轮 — W3 清零)', () => {
    // W3 出口=0；本断言冻结现状计数（BLOCK-161 W2 盘点：>1000 处裸 font-size 于
    // css/tsx 内联样式——棘轮按文件粒度登记存量，新增文件或存量文件加行即红）。
    const FORBIDDEN = /font-size:\s*\d+(?:\.\d+)?px/;
    const offenders: string[] = [];
    for (const file of CSS_FILES()) {
      const text = stripComments(readSource(file));
      const count = (text.match(new RegExp(FORBIDDEN.source, 'g')) || []).length;
      if (count > 0) offenders.push(`${path.relative(srcRoot, file)}:${count}`);
    }
    // 棘轮快照（W2 盘点时点）。收缩后更新此表（只许减不许增）；W3 清零后整表删除。
    const RATCHET: Record<string, number> = {}; // W3 已清零（2026-10-11）：121 处全部归档 --petri-font-size-* 档
    const actual: Record<string, number> = {};
    for (const entry of offenders) {
      const [rel, count] = entry.split(':');
      const key = rel.replaceAll('\\', '/');
      actual[key] = (actual[key] || 0) + Number(count);
    }
    // 白名单外的任何文件出现裸 font-size 即红；白名单内只许 ≤ 快照值。
    const allKeys = new Set([...Object.keys(RATCHET), ...Object.keys(actual)]);
    const problems: string[] = [];
    for (const key of allKeys) {
      // 误报豁免：key 来自同两对象的 Object.keys 并集，非外部输入（security/detect-object-injection）。
      // eslint-disable-next-line security/detect-object-injection
      const allowed = RATCHET[key] || 0;
      // eslint-disable-next-line security/detect-object-injection
      const found = actual[key] || 0;
      if (found > allowed) problems.push(`${key}: ${found} > ratchet ${allowed}`);
    }
    expect(problems).toEqual([]);
  });

  it('holds no raw-color var() fallbacks beyond the frozen ratchet (禁颜色 fallback 棘轮)', () => {
    // var(--petri-*, #hex|rgba) 的字面色 fallback 绕过主题系统——存量冻结、新增即红。
    const offenders: string[] = [];
    for (const file of CSS_FILES()) {
      const text = stripComments(readSource(file));
      const count = (text.match(/var\(--petri-[A-Za-z0-9-]+\s*,\s*(?:#[0-9a-fA-F]{3,8}|rgba?\()/g) || []).length;
      if (count > 0) offenders.push(`${path.relative(srcRoot, file)}:${count}`);
    }
    const RATCHET: Record<string, number> = {
      // W2 盘点快照（2026-10-11 实测 235 处/19 文件；逐批归并后收缩）。
      // UI-D3 / BLOCK-418 — 按当次现值重打：17 文件 / 190 处（原 19/235），
      // 归零的 MobileSync.module.css 与 styles/custom.css 两键删除（更严，非放宽），
      // 其余逐键下调到现值；新增 fallback 即红。WIP 文件 39 处零触碰、保持现值。
      'components/copilot/integration/integration.module.css': 2,
      'components/copilot/renderers/ChartRenderer.module.css': 1,
      'components/copilot/ResultCard.module.css': 16,
      'components/copilot/simple-chat.css': 45,
      'components/desktop/DesktopSettingsPanel/sections/Federation.module.css': 1,
      'components/desktop/FolderPicker.module.css': 1,
      'components/desktop/TestInstanceBadge.module.css': 1,
      'components/desktop/WorkingTreeReview/CodeReviewDrawer.module.css': 14,
      'components/result-studio/ResultStudioChangeSetPanel.module.css': 1,
      'components/settings/ExperimentalFeaturesSection.module.css': 6,
      'components/ui/code-highlight.css': 6,
      'components/window/window-shell.module.css': 15,
      'components/workspace-panels/SshStatusDot.module.css': 3,
      'pages/home.module.css': 1,
      'pages/project-workspace.module.css': 39,
      'pages/welcome.module.css': 1,
      'pages/window/command-center.module.css': 37,
    };
    const actual: Record<string, number> = {};
    for (const entry of offenders) {
      const [rel, count] = entry.split(':');
      const key = rel.replaceAll('\\', '/');
      actual[key] = (actual[key] || 0) + Number(count);
    }
    const allKeys = new Set([...Object.keys(RATCHET), ...Object.keys(actual)]);
    const problems: string[] = [];
    for (const key of allKeys) {
      // 误报豁免：key 来自同两对象的 Object.keys 并集，非外部输入（security/detect-object-injection）。
      // eslint-disable-next-line security/detect-object-injection
      const allowed = RATCHET[key] || 0;
      // eslint-disable-next-line security/detect-object-injection
      const found = actual[key] || 0;
      if (found > allowed) problems.push(`${key}: ${found} > ratchet ${allowed}`);
    }
    expect(problems).toEqual([]);
  });

  // ============================================================
  // BLOCK-167 — 产品质感提升（设计宪章用法门禁；docs/design-charter.md §7）
  // 棘轮形态与 BLOCK-161 一致：冻结基线快照，波次收缩时只许下调快照值。
  // 口径=全 CSS 面（module.css + 普通 css），为 plan §3 数字的 canonical 计数器。
  // ============================================================

  const stripCss = (file: string): string => stripComments(readSource(file));

  /** 每文件计数快照（相对 frontend/src 的 posix 路径 → 次数）。 */
  function countPerFile(re: RegExp, transform: (css: string) => string = (css) => css): Record<string, number> {
    const actual: Record<string, number> = {};
    for (const file of CSS_FILES()) {
      const count = (transform(stripCss(file)).match(new RegExp(re.source, 'g')) || []).length;
      if (count > 0) actual[path.relative(srcRoot, file).replaceAll('\\', '/')] = count;
    }
    return actual;
  }

  /** 棘轮对账：actual 超出快照即红；收缩后下调快照（只许减不许增）。 */
  function expectRatchet(ratchet: Record<string, number>, actual: Record<string, number>) {
    const allKeys = new Set([...Object.keys(ratchet), ...Object.keys(actual)]);
    const problems: string[] = [];
    for (const key of allKeys) {
      // 误报豁免：key 来自同两对象的 Object.keys 并集，非外部输入（security/detect-object-injection）。
      // eslint-disable-next-line security/detect-object-injection
      const allowed = ratchet[key] || 0;
      // eslint-disable-next-line security/detect-object-injection
      const found = actual[key] || 0;
      if (found > allowed) problems.push(`${key}: ${found} > ratchet ${allowed}`);
    }
    expect(problems).toEqual([]);
  }

  it('defines charter motion tiers and border semantics (宪章 token 存在性)', () => {
    const text =
      stripCss(path.join(srcRoot, 'styles', 'custom.css'))
      + stripCss(path.join(srcRoot, 'styles', 'global.css'));
    for (const token of [
      '--petri-duration-fast', '--petri-duration-base', '--petri-duration-slow',
      '--petri-ease-standard', '--petri-ease-emphasized',
      '--petri-border-input', '--petri-border-card', '--petri-divider',
    ]) {
      expect(text).toMatch(new RegExp(`${token.replace(/-/g, '\\-')}\\s*:`));
    }
    // duration 档值守卫（宪章 §4：150/200/300ms）
    const duration = (name: string) => {
      const m = text.match(new RegExp(`${name.replace(/-/g, '\\-')}\\s*:\\s*([\\d.]+)ms`));
      return m ? Number(m[1]) : -1;
    };
    expect(duration('--petri-duration-fast')).toBeLessThan(duration('--petri-duration-base'));
    expect(duration('--petri-duration-base')).toBeLessThan(duration('--petri-duration-slow'));
  });

  it('defines ::selection exactly once (选中色全局唯一·accent 派生)', () => {
    const hits: string[] = [];
    for (const file of CSS_FILES()) {
      const count = (stripCss(file).match(/::selection/g) || []).length;
      if (count > 0) hits.push(`${path.relative(srcRoot, file).replaceAll('\\', '/')}:${count}`);
    }
    expect(hits).toEqual(['styles/global.css:1']);
    expect(stripCss(path.join(srcRoot, 'styles', 'global.css'))).toMatch(
      /::selection\s*\{[^}]*var\(--petri-accent\)/,
    );
  });

  it('small font usage holds the frozen ratchet (小字号棘轮 W1=227；终态≤40 仅徽标域)', () => {
    // xs(11px)+sm(12px) 引用——W1 已重分类 519 处正文性小字→inherit(14)；
    // 剩余应为徽标/元信息语境（宪章 §1）。W2/W4 逐域审计后继续收缩并下调快照。
    const RATCHET: Record<string, number> = {
      'components/common/ToastProvider.module.css': 5,
      // L3-7 断线相位横幅（BLOCK-412 期接入）：元信息读数 sm 域（对标 UI-523 RunStatsBar 先例）
      'components/projection-stream-banner.module.css': 1,
      'components/annotations/AnnotationOverlay.module.css': 1, // BLOCK-254 文字批注正文（图内注释；框内需小于页面正文，非正文性小字）
      'components/ui/controls/status.module.css': 3, // W4 三件套元信息（ErrorNotice/LoadingLabel）合法 sm 域
      // UI-593 空态重排：+2 = 工作区描述文案 + 入口卡说明行（次级元信息合法 sm 域，对标 status.module.css 先例）
      // UI-596 最近使用徽章：+1 = 「上次使用」pill（合法徽标域，对标 OrchestrationGraph 先例）
      'pages/project-workspace.module.css': 55,
      'components/copilot/simple-chat.css': 24,
      'components/workspace-panels/OrchestrationGraph.module.css': 1, // BLOCK-178 定性：节点状态徽标 pill（合法徽标域）
      // BLOCK-423/424/425 设置页：+11 = 导航描述 / 分组标签 / 字段提示 / 导入面板元信息 / 高级折叠标签与计数 / 字段右侧读数
      // （次级元信息合法 sm 域，对标 status.module.css 与 UI-593 空态描述先例；正文性文字一律 body）。
      // UI-752：文件由 CSS module 转纯 CSS 承载（防生产摇树），条目随文件改名平移，计数不变。
      'components/desktop/settings-redesign.css': 11,
      // UI-704 — 维护分区「手动检查更新」折叠摘要行：+1（次级元信息合法 sm 域，对标 BLOCK-424 高级折叠标签先例）
      'components/desktop/desktop.css': 17,
      // UI-704 — models「能力渠道」折叠开关元信息：+1（次级元信息合法 sm 域）
      'components/desktop/DesktopSettingsPanel/sections/SettingsQuickwins.module.css': 1,
      // UI-705 — 标题栏 UpdatePill：pill 文本/面板说明/错误行三处次级元信息
      // （合法 sm 域，对标 status.module.css 先例；UI-704 UpdateCard 形态迭代退役，
      // 其旧键 2 随文件删除出籍=更严）。
      'components/desktop/titlebar/UpdatePill.module.css': 3,
      'components/result-studio/ScientificInteractionViewer.module.css': 15,
      'components/result-studio/ResultStudioChangeSetPanel.module.css': 13,
      'pages/extensions/styles.module.css': 12,
      'components/desktop/WorkingTreeReview/ReviewMode.css': 11,
      'components/workspace-panels/WorkspaceFileIcon.module.css': 9,
      'components/desktop/DesktopSettingsPanel/sections/MobileSync.module.css': 6,
      'components/workspace-panels/KnowledgeSpacePanel.module.css': 5,
      'pages/home.module.css': 5,
      'pages/window/command-center.module.css': 5,
      'components/desktop/DesktopSettingsPanel/sections/Federation.module.css': 4,
      'components/desktop/TitleBar.module.css': 4,
      'components/desktop/WorkingTreeReview/WorkingTreeReview.css': 4,
      'components/result-studio/RevisionCodeView.module.css': 4,
      'pages/welcome.module.css': 4,
      'components/copilot/LlmTranscriptViewer.css': 3,
      'components/copilot/RunStatsBar.module.css': 1, // UI-523 计量条元信息读数（本次/会话/上下文=合法徽标域）
      'components/window/rail-page.module.css': 3,
      'components/copilot/gen-ui/GenUiCard.module.css': 2,
      'components/copilot/ResultCard.module.css': 2,
      'components/desktop/TestInstanceBadge.module.css': 2,
      'components/window/window-shell.module.css': 2,
      'pages/extensions/extensions.module.css': 2,
      'styles/custom.css': 2,
      'components/desktop/FolderPicker.module.css': 1,
      'components/desktop/WorkingTreeReview/CodeReviewDrawer.module.css': 1,
      'components/knowledge/KnowledgeConsoleChat.module.css': 1,
      'components/result-studio/CompactResultNavigator.module.css': 1,
      'components/ui/Lightbox.css': 1,
      'components/ui/WorkbenchEmpty.module.css': 1,
      'components/workspace-panels/WorkspaceCitationsSection.module.css': 1,
      'components/workspace-panels/WorkspaceTodoSection.module.css': 1,
    };
    expectRatchet(RATCHET, countPerFile(/var\(--petri-font-size-(?:xs|sm)\)/));
  });

  it('accent usage holds the frozen ratchet (accent 棘轮 W1=335；预算可执行形态=五类语义)', () => {
    // 宪章 §2：W1 装饰性清除 37 处（图标族/标签文本/notice 文本），其余为交互态/
    // 链接/状态点/badge=合法五类语义。预算的机械守护随 W2 控件收敛加 grep 守卫
    // （装饰性新增即红）；W2 后继续收缩并下调快照。
    const RATCHET: Record<string, number> = {
      // UI-705 — 标题栏 UpdatePill pill 主按钮底+hover 深化+就绪态 fallback 三处（发现新版本=需要行动的主按钮语义，五类合法；同 .primary 先例）：
      'components/desktop/titlebar/UpdatePill.module.css': 3,'components/ui/controls/button.module.css': 1, // W2 共享 .primary 主按钮（五类合法语义）
      // UI-612 选择态：+2 = 选中批注 accent 外环（box）+ SVG 光晕（箭头/画笔）——「选中态」合法语义
      'components/annotations/AnnotationOverlay.module.css': 2,
      // BLOCK-178 存量清偿定性：W3/W5 两件的交互态焦点环/拖拽把手态（宪章五类合法；
      // LineageViewSwitch 既有条目 2 已覆盖其选中态计数，不重复登记）
      'components/workspace-panels/ArtifactPinPane.module.css': 2, // 拖拽把手态+键盘可达 focus ring
      'components/workspace-panels/OrchestrationGraph.module.css': 1, // 节点选中态
      // BLOCK-273 拖拽边界统一规范：+2 = 文件树把手悬停渐隐 glow（accent 16% 渐变）+
      // 分隔线 hover 转 accent（:has）——宪章五类「交互态拖拽把手」合法语义（同 ArtifactPinPane 先例）
      // UI-591 指针跟随渐晕：+1 = resizeHandleV::before 跟手 radial glow；
      // 用户裁决「有光晕后同色竖带冗余」：hover accent 线与 :has 分隔线转色退场（-2）
      // UI-593 空态重排：+7 = 工作区标题章底色/入口卡图标章（默认+hover）/卡片 hover accent 描边与底色——宪章五类「交互态入口卡」合法语义（同 ArtifactPinPane/拖拽把手先例）
      // UI-596 最近使用徽章：+2 = pill 底色+文字色（交互态入口卡语义延续）
      'pages/project-workspace.module.css': 63,
      // W11-02/UI-727 偏好预审闭环（owner 2026-12-10「按照你的建议推进下去」采纳「统一 token 环」标准）：
      // +2 = composer 交互件分组 :focus-visible token 环（10 类 + 第一轮实机探针抓真补收编
      // ContextBudgetBar 圆钮，宪章五类「focus/键盘可达」合法语义，同 ArtifactPinPane
      // 「键盘可达 focus ring」先例；判据=test/w11-02-composer-focus-ring-contract.test.mjs）。
      // 同日 R3（owner 裁决「行」登记 ≥3:1 硬线）：两处环色换 --petri-focus-ring 派生 token，
      // accent 用量 21→19，棘轮随事实下调。
      'components/copilot/simple-chat.css': 19,
      // BLOCK-423 设置页视觉改版：+4 = checkbox / 搜索框 focus 描边 / 导入来源选中卡片描边 / 输入 focus 描边
      // （宪章五类「交互态」合法语义，对标 button.module.css .primary 与 AnnotationOverlay 选中态先例）。
      // UI-752：文件由 CSS module 转纯 CSS 承载，条目随文件改名平移，计数不变。
      'components/desktop/settings-redesign.css': 3,
      'components/desktop/desktop.css': 10,
      'pages/extensions/styles.module.css': 7,
      'components/workspace-panels/KnowledgeSpacePanel.module.css': 11,
      'components/desktop/WorkingTreeReview/ReviewMode.css': 7,
      'pages/home.module.css': 10,
      'components/desktop/TitleBar.module.css': 10,
      // W11-02 R3（2026-12-10 owner 裁决「行」）：--petri-focus-ring 派生 token 亮暗双套定义
      // （color-mix 引 var(--petri-accent) 跟随 data-accent 级联，≥3:1 硬线），8→10 随事实上调留因。
      'styles/custom.css': 10,
      'components/result-studio/ResultStudioChangeSetPanel.module.css': 4,
      'components/copilot/ToolActivityDock.module.css': 5,
      'components/result-studio/ScientificInteractionViewer.module.css': 7,
      'components/branch/BranchTabs.module.css': 5,
      'pages/extensions/extensions.module.css': 5,
      'components/result-studio/LineageStrip.module.css': 5,
      // harness 队列 B4（UI-727）键盘可达性：+1 = 首屏 4 个交互类共用 :focus-visible
      // 焦点环 outline（welcome.module.css:397），宪章五类「交互态焦点环」合法语义，
      // 修的是「Tab 50 次困在左栏、主区不可达」P0。ratchet 2→3 带因上调。
      // W11-02 R3（2026-12-10 owner 裁决「行」）：环色换 --petri-focus-ring 派生 token
      // （≥3:1 硬线），accent 用量 -1，棘轮随事实下调 3→2。
      'pages/welcome.module.css': 2,
      'components/copilot/integration/integration.module.css': 4,
      'components/desktop/WorkingTreeReview/WorkingTreeReview.css': 4,
      'components/result-studio/CompactResultNavigator.module.css': 2,
      'components/knowledge/KnowledgeConsoleChat.module.css': 3,
      'components/result-studio/LineageGraph.module.css': 3,
      'components/window/rail-page.module.css': 3,
      'components/workspace-panels/WorkspaceTodoSection.module.css': 3,
      'components/copilot/MessageRail.module.css': 2,
      'components/knowledge/KnowledgeConsoleDock.module.css': 1,
      'components/result-studio/LineageViewSwitch.module.css': 1,
      'components/RouteErrorBoundary.module.css': 2,
      'components/workspace-panels/FloatCardResizer.module.css': 1, // 拖拽把手态：UI-591 跟手渐晕（同色 hover 线按用户裁决退场，常驻线本就中性）
      // BLOCK-342 切片2 — 路径节点编辑/钢笔 overlay：锚点/手柄/预览线 = 选中态编辑把手（五类合法语义，
      // 同 AnnotationOverlay「选中批注 accent 外环」先例）
      'components/svg-editor/SvgEditorViewer.module.css': 5, // BLOCK-343 P1 +1 = 选区浮动工具条边框（选中态语义延续）
      'components/viewers/MarkdownViewer.module.css': 1, // BLOCK-334 P2 — 自 workspace-panels/MarkdownResultViewer.module.css 平移（accent 用法不变）
      'components/viewers/SpreadsheetViewer.module.css': 0, // BLOCK-334 P2 Slice D — V1 装饰 glow 收敛归零
      'components/copilot/LlmTranscriptViewer.css': 1,
      'components/copilot/renderers/TableRenderer.module.css': 1,
      'components/copilot/ResultCard.module.css': 1,
      'components/result-studio/RevisionCodeView.module.css': 1,
      'pages/window/command-center.module.css': 1,
      'styles/global.css': 1,
    };
    expectRatchet(RATCHET, countPerFile(/var\(--petri-accent\)/));
  });

  it('non-semantic 1px borders hold zero tolerance (结构无语义细线=0·宪章 §3 终态)', () => {
    // W1 迁移 447 处后达成 0。计数器排除四类非治理对象（宪章豁免族）：
    // ①三语义 token 本体 ②transparent 占位（非视觉线）③状态/信号色边
    // （danger/warning/accent/status/titlebar/sc-border 沙箱族=彩色信号线）
    // ④currentControl 语义线。新增任何结构性 1px solid 即红。
    const BORDER_SEMANTIC = /border[^:{}]*:\s*[^;{}]*\b1px\s+solid[^;}]*var\(--petri-(?:border-input|border-card|divider)\)/;
    const ALL_1PX = /border[^:{}]*:\s*[^;{}]*\b1px\s+solid[^;}]*(:?;|\}|$)/;
    const EXEMPT = /transparent|status|danger|warning|accent|titlebar|sc-border|currentcolor/i;
    const actual: Record<string, number> = {};
    for (const file of CSS_FILES()) {
      const css = stripCss(file);
      const all = (css.match(new RegExp(ALL_1PX.source, 'g')) || []).filter(
        (decl) => !BORDER_SEMANTIC.test(decl) && !EXEMPT.test(decl),
      ).length;
      if (all > 0) actual[path.relative(srcRoot, file).replaceAll('\\', '/')] = all;
    }
    expect(Object.entries(actual)).toEqual([]);
  });

  it('button class definitions hold the frozen inventory (按钮清单棘轮 W2=31 文件/125 定义)', () => {
    // 宪章 §6：新按钮一律用 ui/controls/button.module.css 变体（base/primary/ghost/
    // ghostCard/danger/iconBase）；组件文件不再新增按钮类定义——既有清单冻结，
    // 新文件出现定义或存量文件加定义即红。W2 起逐域迁移后下调快照。
    const RE = /\.([a-zA-Z]*[bB]tn[a-zA-Z]*|[a-zA-Z]*utton[a-zA-Z]*)\s*[,{]/g;
    const actual: Record<string, number> = {};
    for (const file of CSS_FILES()) {
      const count = (stripCss(file).match(new RegExp(RE.source, 'g')) || []).length;
      if (count > 0) actual[path.relative(srcRoot, file).replaceAll('\\', '/')] = count;
    }
    const RATCHET: Record<string, number> = {
      'components/ui/controls/status.module.css': 1, // W4 三件套 retryBtn（controls 家族豁免同 button.module.css）
      'pages/project-workspace.module.css': 40,
      'components/workspace-panels/KnowledgeSpacePanel.module.css': 10,
      'components/desktop/TitleBar.module.css': 10,
      'pages/extensions/styles.module.css': 8,
      'pages/window/command-center.module.css': 8,
      'components/RouteErrorBoundary.module.css': 1,
      'components/copilot/ToolActivityDock.module.css': 3,
      'components/knowledge/KnowledgeConsoleChat.module.css': 3,
      'components/branch/BranchTabs.module.css': 2,
      'components/copilot/renderers/ChartRenderer.module.css': 2,
      'components/desktop/FolderPicker.module.css': 2,
      'components/desktop/TestInstanceBadge.module.css': 2,
      'components/desktop/WorkingTreeReview/CodeReviewDrawer.module.css': 2,
      'components/result-studio/LineageViewSwitch.module.css': 2,
      'components/window/rail-page.module.css': 2,
      'components/window/window-shell.module.css': 2,
      'components/workspace-panels/KnowledgeSpaceSwitcher.module.css': 2,
      'components/copilot/gen-ui/GenUiCard.module.css': 1,
      'components/copilot/MessageRail.module.css': 1,
      'components/copilot/renderers/TableRenderer.module.css': 1,
      'components/desktop/desktop.css': 1,
      'components/knowledge/KnowledgeConsoleDock.module.css': 1,
      'components/result-studio/ResultStudioChangeSetPanel.module.css': 1,
      'components/ui/controls/button.module.css': 6,
      // UI-627（BLOCK-321）— 侧聊独立窗 ✕ 按钮（同 SideChatDock closeBtn 先例：窗口级关闭钮）
      'pages/window/SideChatWindowPage.module.css': 1,
      'components/workspace-panels/SshStatusDot.module.css': 1,
      'pages/extensions/extensions.module.css': 1,
      'pages/global-page.module.css': 1,
      'pages/welcome.module.css': 1,
      'styles/custom.css': 1,
    };
    expectRatchet(RATCHET, actual);
  });

  it('transition durations use motion tokens (motion 棘轮：字面量时长仅存功能保留)', () => {
    // 宪章 §4：W3 起全站 transition 时长走 duration 三档 token；唯一豁免=
    // global.css reduced-motion 功能块的 transition-delay: 0ms（0 值非档位语义）。
    const LITERAL_TIME = /transition[a-z-]*:\s*[^;]*\d*\.?\d+m?s/;
    const offenders: { file: string; decl: string }[] = [];
    for (const file of CSS_FILES()) {
      const css = stripCss(file);
      for (const m of css.matchAll(new RegExp(LITERAL_TIME.source, 'g'))) {
        offenders.push({ file: path.relative(srcRoot, file), decl: m[0].trim().slice(0, 70) });
      }
    }
    const ALLOWED = offenders.filter(
      (o) => o.file.replaceAll('\\', '/') === 'styles/global.css' && /transition-delay:\s*0/.test(o.decl),
    );
    expect(offenders.filter((o) => !ALLOWED.includes(o))).toEqual([]);
    // token 化存量守卫：duration token 引用必须存在（防整段退化）
    let tokenUses = 0;
    for (const file of CSS_FILES()) {
      tokenUses += (
        stripCss(file).match(/var\(--petri-duration-(?:fast|base|slow)\)/g) || []
      ).length;
    }
    expect(tokenUses).toBeGreaterThan(150);
  });

  it('charter counters catch synthetic violations (红证据自检)', () => {
    // 合成违例必须被计数器抓住——棘轮「新增即红」的机制证明（HK-04 精确红先例）。
    const count = (css: string, re: RegExp) => (css.match(new RegExp(re.source, 'g')) || []).length;
    const smallHit = count(
      '.x { font-size: var(--petri-font-size-xs); }',
      /var\(--petri-font-size-(?:xs|sm)\)/,
    );
    const accentHit = count('.x { color: var(--petri-accent); }', /var\(--petri-accent\)/);
    const bare = '.x { border: 1px solid var(--petri-border); }';
    const semantic = '.x { border: 1px solid var(--petri-border-input); }';
    const ALL_1PX = /border[^:{}]*:\s*[^;{}]*\b1px\s+solid[^;}]*(:?;|\}|$)/;
    const BORDER_SEMANTIC = /border[^:{}]*:\s*[^;{}]*\b1px\s+solid[^;}]*var\(--petri-(?:border-input|border-card|divider)\)/;
    const bareHit = (bare.match(new RegExp(ALL_1PX.source, 'g')) || []).filter(
      (d) => !BORDER_SEMANTIC.test(d),
    ).length;
    const semanticHit = (semantic.match(new RegExp(ALL_1PX.source, 'g')) || []).filter(
      (d) => !BORDER_SEMANTIC.test(d),
    ).length;
    expect(smallHit).toBe(1);
    expect(accentHit).toBe(1);
    expect(bareHit).toBe(1);
    expect(semanticHit).toBe(0);
  });

  // ============================================================
  // BLOCK-413（L-66/L-67 补腿）——全源 .tsx/.css 数字 z-index 棘轮
  // 与内联颜色字面量全量 .tsx 只减棘轮（蓝图 §4-L6；存量冻结、新增即红）。
  // 计数器口径自检见 'charter counters catch synthetic violations'。
  // ============================================================

  it('holds no digital z-index beyond the frozen ratchet across tsx/ts/css (BLOCK-413 L-66/L-71 棘轮)', () => {
    const offenders: string[] = [];
    for (const file of walk(srcRoot)) {
      const text = stripComments(readSource(file));
      const count = (text.match(/z-?[Ii]ndex\s*:\s*(?!["'`]?\s*var\()\d/g) || []).length;
      if (count > 0) offenders.push(`${path.relative(srcRoot, file)}:${count}`);
    }
    // B1（队列 3，2026-11-25）— 存量 104 处（CSS 94 + TS/TSX 内联 10）已全量
    // 迁移到 --petri-z-* 语义档位，棘轮归零：任何裸数值（含 code-size 入册文件
    // 曾经的 SvgEditorViewer ×2 / TitleBar ×1 冻结例外）新增即红。
    // 迁移判据与逐处语义见 acceptance/harness-invisible-issues/A3-B1-EVIDENCE.md。
    const RATCHET: Record<string, number> = {}
    const actual: Record<string, number> = {};
    for (const entry of offenders) {
      const [rel, count] = entry.split(':');
      const key = rel.replaceAll('\\', '/');
      // 误报豁免：key 来自 offenders 自建清单与冻结基线（同 306-309 先例），非外部输入。
      // eslint-disable-next-line security/detect-object-injection
      actual[key] = (actual[key] || 0) + Number(count);
    }
    const allKeys = new Set([...Object.keys(RATCHET), ...Object.keys(actual)]);
    const problems: string[] = [];
    for (const key of allKeys) {
      // 误报豁免：key 来自同两对象的 Object.keys 并集，非外部输入（security/detect-object-injection）。
      // eslint-disable-next-line security/detect-object-injection
      const allowed = RATCHET[key] || 0;
      // eslint-disable-next-line security/detect-object-injection
      const found = actual[key] || 0;
      if (found > allowed) problems.push(`${key}: ${found} > ratchet ${allowed}`);
    }
    expect(problems).toEqual([]);
  });

  it('holds inline color literals across all tsx to the frozen ratchet (BLOCK-413 L-67 全量扫描)', () => {
    const offenders: string[] = [];
    for (const file of walk(srcRoot)) {
      if (!file.endsWith('.tsx')) continue;
      const text = stripComments(readSource(file));
      const count = (text.match(/#[0-9a-fA-F]{6}\b|rgba?\(\s*\d{1,3}/g) || []).length;
      if (count > 0) offenders.push(`${path.relative(srcRoot, file)}:${count}`);
    }
    const RATCHET: Record<string, number> = {
      'App.tsx': 1,
      'components/copilot/ChatArtifactCard.tsx': 9,
      'components/copilot/ContextBudgetBar.tsx': 18,
      'components/copilot/SimpleChat/SlashCommandPanel.tsx': 1,
      'components/desktop/DesktopSettingsPanel/sections/AgentRulesPanel.tsx': 2,
      'components/desktop/DesktopSettingsPanel/sections/MemoryPanel.tsx': 1,
      'components/desktop/DesktopSettingsPanel/sections/ToolApprovalPanel.tsx': 1,
      'components/desktop/InstallDeepLinkDialog.tsx': 1,
      'components/desktop/PluginStorePanel.tsx': 8,
      'components/svg-editor/SvgEditorViewer.tsx': 5,
      'components/work-surface/Model3DScene.tsx': 1,
      'components/workspace-panels/AnalysisLaunchPanel.tsx': 1,
      'components/workspace-panels/OrchestrationGraph.tsx': 8,
      'pages/project-workspace/WorkspaceFilePreview.tsx': 1,
    }
    const actual: Record<string, number> = {};
    for (const entry of offenders) {
      const [rel, count] = entry.split(':');
      const key = rel.replaceAll('\\', '/');
      // 误报豁免：key 来自 offenders 自建清单与冻结基线（同 306-309 先例），非外部输入。
      // eslint-disable-next-line security/detect-object-injection
      actual[key] = (actual[key] || 0) + Number(count);
    }
    const allKeys = new Set([...Object.keys(RATCHET), ...Object.keys(actual)]);
    const problems: string[] = [];
    for (const key of allKeys) {
      // 误报豁免：key 来自同两对象的 Object.keys 并集，非外部输入（security/detect-object-injection）。
      // eslint-disable-next-line security/detect-object-injection
      const allowed = RATCHET[key] || 0;
      // eslint-disable-next-line security/detect-object-injection
      const found = actual[key] || 0;
      if (found > allowed) problems.push(`${key}: ${found} > ratchet ${allowed}`);
    }
    expect(problems).toEqual([]);
  });


  // W9-09/10/11 — 前端样式/存储债务总量棘轮（只减不增；扩张须显式改基线并留因）
  it('holds style/!important/localStorage debt totals to frozen ratchet (W9-09/10/11)', () => {
    let inlineStyles = 0;
    let important = 0;
    let localStorageRaw = 0;
    for (const file of walk(srcRoot)) {
      const rel = path.relative(srcRoot, file).replaceAll('\\', '/');
      const isTest = rel.includes('.test.');
      const text = readSource(file);
      if (!isTest && rel.endsWith('.tsx')) inlineStyles += (text.match(/style=\{\{/g) || []).length;
      if (rel.endsWith('.css')) important += (text.match(/!important/g) || []).length;
      if (!isTest && /\.(ts|tsx)$/.test(rel)) localStorageRaw += (text.match(/localStorage\./g) || []).length;
    }
    // 冻结于 2026-12-08 实测：357 / 47 / 87（与审查 357 / 47 口径一致）
    expect(inlineStyles).toBeLessThanOrEqual(357);
    expect(important).toBeLessThanOrEqual(47);
    expect(localStorageRaw).toBeLessThanOrEqual(87);
  });


  // W9-08 — hook 密度冻结（只减不增；抽 hook 后下调基线）
  it('holds hook density of large components to frozen ratchet (W9-08)', () => {
    const targets: Record<string, number> = {
      'components/svg-editor/SvgEditorViewer.tsx': 67,
      'components/copilot/SimpleChat.tsx': 103,
      'pages/project-workspace.tsx': 78,
    };
    for (const [rel, frozen] of Object.entries(targets)) {
      const text = fs.readFileSync(path.join(srcRoot, rel), 'utf8');
      const count = (text.match(/\buse[A-Z]\w*\s*\(/g) || []).length;
      expect(count, rel).toBeLessThanOrEqual(frozen);
    }
  });

});
