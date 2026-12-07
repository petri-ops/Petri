/**
 * item 87 第一阶段 HK-01 — 引用纪律钉 + bio 三件套资产自洽。
 *
 * item 94 迁移：do-sources.js 与 citation-discipline.js 已从运行时迁出收敛为
 * scripts/pack-asset-lint.mjs；三件套资产目录迁入 petri-pack-bio/skills/deseq2-differential-analysis/。
 */
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseSourcesYaml,
  validateSourcesFile,
  buildSourceIndex,
  checkCitationDiscipline,
  extractPlaybookSourceRefs,
  lintPackSkillAssets,
} from '../scripts/pack-asset-lint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIO_ROOT = process.env.PETRI_BIO_PACK_ROOT
  ? path.resolve(process.env.PETRI_BIO_PACK_ROOT)
  : path.resolve(ROOT, '..', 'petri-pack-bio');
const SKILL_DIR = path.join(BIO_ROOT, 'skills', 'deseq2-differential-analysis');
const SOURCES_PATH = path.join(SKILL_DIR, 'references', 'sources.yaml');
const SKILL_MD_PATH = path.join(SKILL_DIR, 'SKILL.md');
const TASTE_PATH = path.join(SKILL_DIR, 'references', 'taste-samples.md');
const HAS_BIO_ASSETS = fs.existsSync(SOURCES_PATH) && fs.existsSync(SKILL_MD_PATH) && fs.existsSync(TASTE_PATH);

test('HK-87-12：sources.yaml 解析与 schema 校验——缺字段/未知权威等级=红', () => {
  const ok = validateSourcesFile(`meta:
  domain: bioinformatics
  status: draft
sources:
  - id: ncbi-bookshelf
    name: NCBI Bookshelf
    url: https://www.ncbi.nlm.nih.gov/books/
    authority_level: official
    freshness: stable
    verified_date: 2026-11-27
    notes: 官方教材库
`);
  assert.ok(ok.ok, `合法清单应通过：${JSON.stringify(ok)}`);
  assert.equal(ok.sources.length, 1);

  assert.equal(validateSourcesFile(`meta:
  domain: bioinformatics
  status: draft
sources:
  - id: x
    name: X
    authority_level: official
    freshness: stable
    verified_date: 2026-11-27
`).ok, false, '缺 url 必须拒绝');

  assert.equal(validateSourcesFile(`meta:
  domain: bioinformatics
  status: draft
sources:
  - id: x
    name: X
    url: https://example.com
    authority_level: vibes
    freshness: stable
    verified_date: 2026-11-27
`).ok, false, '未知权威等级必须拒绝');

  assert.throws(() => parseSourcesYaml('sources:\n\t- id: x\n'), /YAML|解析|tab/i);
});

test('HK-87-13（钉③）：领域断言无来源=红，来源不在清单=红（自包含）', () => {
  const parsed = validateSourcesFile(`meta:
  domain: bioinformatics
  status: confirmed
sources:
  - id: bioconductor-deseq2
    name: DESeq2 vignette
    url: https://bioconductor.org/packages/release/bioc/vignettes/DESeq2/inst/doc/DESeq2.html
    authority_level: official
    freshness: stable
    verified_date: 2026-11-27
  - id: star-manual
    name: STAR Manual
    url: https://github.com/alexdobin/STAR/blob/master/doc/STARmanual.pdf
    authority_level: official
    freshness: fast
    verified_date: 2026-11-27
`);
  const index = buildSourceIndex(parsed.sources);
  const bad = checkCitationDiscipline([
    { statement: 'DESeq2 默认使用 Wald 检验' },
  ], index);
  assert.equal(bad.ok, false, '无来源的领域断言必须红');
  assert.ok(bad.violations[0].statement.includes('DESeq2'));

  const unknown = checkCitationDiscipline([
    { statement: 'STAR 默认输出 BAM', sourceId: 'not-in-list' },
  ], index);
  assert.equal(unknown.ok, false, '不在真理源清单的 sourceId 必须红');

  const good = checkCitationDiscipline([
    { statement: 'DESeq2 默认使用 Wald 检验', sourceId: 'bioconductor-deseq2' },
    { statement: 'STAR 是比对剪接读段的工具', sourceId: 'star-manual' },
  ], index);
  assert.ok(good.ok, `带有效来源的断言应通过：${JSON.stringify(good)}`);
});

test('HK-87-14-fixture：pack-asset-lint 对临时三件套自洽检查生效（正/负测）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-asset-lint-'));
  try {
    const sourcesPath = path.join(tmp, 'sources.yaml');
    const skillMdPath = path.join(tmp, 'SKILL.md');
    const tastePath = path.join(tmp, 'taste-samples.md');
    fs.writeFileSync(sourcesPath, `meta:\n  domain: chem\n  status: confirmed\nsources:\n  - id: iupac-gold\n    name: IUPAC Gold Book\n    url: https://goldbook.iupac.org/\n    authority_level: official\n    freshness: stable\n    verified_date: 2026-12-01\n`);
    fs.writeFileSync(skillMdPath, `# NMR\n- 依据: iupac-gold\n`);
    fs.writeFileSync(tastePath, `# Taste\n来源: iupac-gold\n`);
    const okRes = lintPackSkillAssets({ sourcesPath, skillMdPath, tastePath });
    assert.equal(okRes.ok, true, JSON.stringify(okRes));

    fs.writeFileSync(skillMdPath, `# NMR\n- 依据: unknown-source\n`);
    const badRes = lintPackSkillAssets({ sourcesPath, skillMdPath, tastePath });
    assert.equal(badRes.ok, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('HK-87-14：petri-pack-bio 三件套资产自洽——SKILL.md/品味样本来源全部解析回 references/sources.yaml', {
  skip: !HAS_BIO_ASSETS && 'petri-pack-bio 兄弟仓未检出（设 PETRI_BIO_PACK_ROOT=<path> 启用）',
}, () => {
  const result = lintPackSkillAssets({
    sourcesPath: SOURCES_PATH,
    skillMdPath: SKILL_MD_PATH,
    tastePath: TASTE_PATH,
  });
  assert.ok(result.ok, `三件套自洽校验必须通过：${JSON.stringify(result)}`);
  assert.equal(result.meta.status, 'confirmed', 'owner 确认后 status 应为 confirmed');
  assert.ok(result.sourceCount >= 4, '至少覆盖四类权威源');
  const refs = extractPlaybookSourceRefs(fs.readFileSync(SKILL_MD_PATH, 'utf8'));
  assert.ok(refs.length > 0);
  const tasteText = fs.readFileSync(TASTE_PATH, 'utf8');
  assert.ok(/confirmed/.test(tasteText), '品味样本已确认');
});
