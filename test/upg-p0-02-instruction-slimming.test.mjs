// UPG-P0-02 指令与治理减重 — HK-01 红→绿机器门禁（2026-12-14）
//
// 断言面（全部现读，不写死易漂移数字）：
//  1) 指令体量：AGENTS.md + .agents/skills/**/*.md 字符数 ≤ 60,000 且较基线降幅 ≥ 50%；.md 文件数不增删（度量面口径不缩水）。
//  2) 七组重复规则：每组唯一 canonical 存在，其余承载点必须含指向 canonical 的指针（不再整段复制）。
//  3) 规则保全对照表：acceptance/upgrade-2026-12-14/UPG-P0-02-RULE-PARITY.md 存在，逐组逐条映射，canonical 路径真实存在。
//  4) 六件套回写自动化：scripts/ledger-write.mjs 可运行、两次输出逐字节一致（可复现）。
//  5) docs-touch 占比监控：scripts/docs-touch-monitor.mjs 可运行、输出含 30 天窗口与目标阈值字段。
//  6) 机器锚点保全：AGENTS.md 仍含 `G0 开发期`（block491 noG1Plus 读数依赖）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_PATH = path.join(ROOT, 'acceptance/upgrade-2026-12-14/baseline.json');
const PARITY_PATH = path.join(ROOT, 'acceptance/upgrade-2026-12-14/UPG-P0-02-RULE-PARITY.md');

function walkMd(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walkMd(abs, out);
    else if (entry.name.endsWith('.md')) out.push(abs);
  }
  return out;
}

function instructionStats() {
  const files = [path.join(ROOT, 'AGENTS.md'), ...walkMd(path.join(ROOT, '.agents/skills'))];
  let chars = 0;
  let lines = 0;
  let redLineWordCount = 0;
  for (const abs of files) {
    const text = fs.readFileSync(abs, 'utf8');
    chars += text.length;
    for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) lines += 1;
    redLineWordCount += (text.match(/必须|不得|禁止|红线/g) || []).length;
  }
  return { files: files.length, lines, chars, redLineWordCount };
}

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// 七组重复规则 → 唯一 canonical + 必须带指针的承载点（指针=出现 canonical 的 basename 或链接路径）。
const GROUPS = [
  {
    id: 'G1',
    name: '下一步建议唯一化',
    canonical: '.agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md',
    pointers: [
      'AGENTS.md',
      '.agents/skills/petri-dev-infra/SKILL.md',
      '.agents/skills/petri-project-governance/SKILL.md',
      '.agents/skills/petri-project-governance/references/NEXT-PHASE-PROMPT-HANDOFF.md',
      '.agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md',
    ],
  },
  {
    id: 'G2',
    name: '观感零代签 + 偏好预审闭环',
    canonical: 'AGENTS.md',
    pointers: [
      '.agents/skills/petri-ui-design/SKILL.md',
      '.agents/skills/petri-ui-design/references/review-checklist.md',
      '.agents/skills/petri-project-governance/references/NEXT-PHASE-PROMPT-HANDOFF.md',
      '.agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md',
    ],
  },
  {
    id: 'G3',
    name: '收口门禁 + 未验不得宣称',
    canonical: '.agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md',
    pointers: [
      'AGENTS.md',
      '.agents/skills/petri-dev-infra/SKILL.md',
      '.agents/skills/petri-project-governance/SKILL.md',
    ],
  },
  {
    id: 'G4',
    name: '定向验证最小充分 + fail-closed',
    canonical: '.agents/skills/petri-project-governance/SKILL.md',
    pointers: [
      'AGENTS.md',
      '.agents/skills/petri-dev-infra/SKILL.md',
      '.agents/skills/petri-dev-infra/references/PRODUCT-PRINCIPLES.md',
    ],
  },
  {
    id: 'G5',
    name: '单一真源 / 不造第二套',
    canonical: 'AGENTS.md',
    pointers: [
      '.agents/skills/petri-project-governance/SKILL.md',
      '.agents/skills/petri-code-review/SKILL.md',
      '.agents/skills/capability-intake/SKILL.md',
      '.agents/skills/petri-dev-infra/references/PRODUCT-PRINCIPLES.md',
    ],
  },
  {
    id: 'G6',
    name: '回归→门禁转化 / 固化三判据',
    canonical: '.agents/skills/petri-project-governance/SKILL.md',
    pointers: [
      '.agents/skills/petri-code-review/SKILL.md',
      '.agents/skills/petri-code-review/references/REVIEW-REPORT-TEMPLATE.md',
      '.agents/skills/petri-dev-infra/references/DEBUGGING-ATTRIBUTION-DISCIPLINE.md',
      '.agents/skills/petri-dev-infra/references/PRODUCT-PRINCIPLES.md',
    ],
  },
  {
    id: 'G7',
    name: '决策建议器到点即跑 + jev×N 标签',
    canonical: '.agents/skills/petri-dev-infra/references/DEV-DECISION-TOOLS.md',
    pointers: [
      'AGENTS.md',
      '.agents/skills/petri-dev-infra/SKILL.md',
      '.agents/skills/petri-project-governance/SKILL.md',
    ],
  },
];

test('HK-01 指令体量：≤60,000 字符且较基线降幅 ≥50%，.md 文件数不缩水', () => {
  const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  const stats = instructionStats();
  assert.equal(stats.files, baseline.instructions.files, '不得靠增删 .md 文件改度量面');
  assert.ok(
    stats.chars <= 60000,
    `指令体量 ${stats.chars} 字符 > 60,000 目标（基线 ${baseline.instructions.chars}）`,
  );
  assert.ok(
    stats.chars <= baseline.instructions.chars * 0.5,
    `指令体量 ${stats.chars} 未达 ≥50% 降幅（基线 ${baseline.instructions.chars}）`,
  );
  assert.ok(stats.redLineWordCount > 0, '红线词不得被清空（约束语义保全）');
});

test('HK-01 七组重复规则：唯一 canonical 存在且其余承载点只留指针', () => {
  for (const g of GROUPS) {
    const canonicalAbs = path.join(ROOT, g.canonical);
    assert.ok(fs.existsSync(canonicalAbs), `${g.id} canonical 缺失: ${g.canonical}`);
    const canonicalBase = path.basename(g.canonical);
    for (const ptr of g.pointers) {
      const text = read(ptr);
      assert.ok(
        text.includes(canonicalBase) || text.includes(g.canonical),
        `${g.id} 指针缺失: ${ptr} 未指向 ${g.canonical}`,
      );
    }
  }
});

test('HK-01 规则保全对照表：7 组逐条映射且 canonical 路径真实存在', () => {
  assert.ok(fs.existsSync(PARITY_PATH), '缺规则保全对照表 UPG-P0-02-RULE-PARITY.md');
  const table = fs.readFileSync(PARITY_PATH, 'utf8');
  const rows = table.split('\n').filter((line) => line.startsWith('|') && line.includes('.md'));
  assert.ok(rows.length >= 21, `规则保全行数 ${rows.length} < 21（7 组 × 至少 3 条）`);
  for (const g of GROUPS) {
    assert.ok(table.includes(g.id), `对照表缺组 ${g.id}`);
    assert.ok(table.includes(g.canonical), `对照表缺 canonical 路径 ${g.canonical}`);
  }
  const canonicals = new Set(GROUPS.map((g) => g.canonical));
  for (const c of canonicals) {
    assert.ok(fs.existsSync(path.join(ROOT, c)), `对照表 canonical 不存在: ${c}`);
  }
});

test('HK-01 六件套回写自动化：scripts/ledger-write.mjs 可复现（两次输出一致）', () => {
  const script = path.join(ROOT, 'scripts/ledger-write.mjs');
  assert.ok(fs.existsSync(script), '缺 scripts/ledger-write.mjs');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts && pkg.scripts['ledger:write'], 'package.json 缺 ledger:write 脚本');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'upg-p0-02-ledger-'));
  const outA = path.join(tmpDir, 'a.json');
  const outB = path.join(tmpDir, 'b.json');
  execFileSync(process.execPath, [script, '--out', outA], { cwd: ROOT, stdio: 'pipe' });
  execFileSync(process.execPath, [script, '--out', outB], { cwd: ROOT, stdio: 'pipe' });
  const a = fs.readFileSync(outA, 'utf8');
  const b = fs.readFileSync(outB, 'utf8');
  assert.equal(a, b, 'ledger-write 两次输出不一致（不可复现）');
  const json = JSON.parse(a);
  for (const key of ['schemaVersion', 'kind', 'head', 'branch', 'date', 'instructions', 'docsTouch', 'evidence']) {
    assert.ok(key in json, `ledger 摘要缺字段 ${key}`);
  }
  assert.ok(json.instructions && typeof json.instructions.chars === 'number');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('HK-01 docs-touch 占比监控：scripts/docs-touch-monitor.mjs 可运行并带目标阈值', () => {
  const script = path.join(ROOT, 'scripts/docs-touch-monitor.mjs');
  assert.ok(fs.existsSync(script), '缺 scripts/docs-touch-monitor.mjs');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts && pkg.scripts['docs:touch:monitor'], 'package.json 缺 docs:touch:monitor 脚本');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'upg-p0-02-touch-'));
  const out = path.join(tmpDir, 'touch.json');
  const history = path.join(tmpDir, 'history.jsonl');
  execFileSync(process.execPath, [script, '--out', out, '--history', history], { cwd: ROOT, stdio: 'pipe' });
  const json = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(json.windowDays, 30);
  assert.equal(json.target, 0.3);
  assert.ok(typeof json.ratio === 'number' || json.ratio === null);
  assert.ok(json.ratio !== null, 'docs-touch ratio 不得为 null（git 可用）');
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('HK-01 机器锚点与漂移修正：G0 开发期保留；六维/旧口径等漂移已清', () => {
  const agents = read('AGENTS.md');
  assert.ok(agents.includes('G0 开发期'), 'AGENTS.md 必须保留字面 `G0 开发期`（block491 noG1Plus 锚点）');
  assert.ok(!agents.includes('六维度评审'), '评审维度已统一为七维：AGENTS.md 不得再写六维度');
  assert.ok(!read('.agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md').includes('六维自查'));
  assert.ok(!read('.agents/skills/petri-dev-infra/references/PRODUCT-PRINCIPLES.md').includes('G0 开发期'));
  assert.ok(!read('.agents/skills/petri-dev-infra/SKILL.md').includes('十三门'));
  assert.ok(!read('.agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md').includes('RS-P7'));
  const css = read('.agents/skills/petri-css-theme/SKILL.md');
  assert.equal((css.match(/^5\. /gm) || []).length, 1, 'css-theme 编号 5. 重复未修');
});
