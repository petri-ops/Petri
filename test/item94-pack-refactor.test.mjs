/**
 * item 94 领域包重构验收契约（退役钉 + 零内核改动纯内容包闭环测试）。
 *
 * 1. 退役钉：
 *    - /api/do/coaching/* 全端返回 404；
 *    - 迁移至 029_drop_do_tables.sql 后 5 张 do_* 表与 4 个 append-only 触发器均不存在
 *      （含「先升至 027 并插入行，再执行 029」真实升级路径）；
 *    - core/ 与 frontend/src/ 无 PILOT_DOMAINS / do-* / content-plugins / DOMAIN_CATEGORY_PREFIXES 残留；
 *    - citation-verify.js 通用能力与 025/027 历史迁移文件原样保留。
 *
 * 2. 零内核改动纯内容包闭环测试：
 *    - 临时构造虚构纯内容包 petri-pack-chem（仅 pack.json + skills/nmr-analysis/SKILL.md +
 *      promptFragments/chem.md，无 plugins/、无 requires.runtimes）；
 *    - validatePackDir → describePackContents → installPack → SkillRegistry.discover()（source='pack'）
 *      → renderPackPromptFragments() → loadPackContributions() → uninstallPack 全闭环绿。
 */
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireFrom = (rel) => require(path.join(ROOT, rel));

const { bootstrapTestDb } = requireFrom('test/helpers/bootstrap-db.mjs');
const registerRoutes = requireFrom('core/petri-server/routes/index.js');
const Database = requireFrom('core/petri-server/node_modules/better-sqlite3');
const { runMigrations } = requireFrom('src/migration-runner.js');
const packRegistry = requireFrom('core/shared-backend/pack-registry.js');
const { SkillRegistry } = requireFrom('core/shared-backend/skill-registry.js');
const { renderPackPromptFragments } = requireFrom('core/petri-server/helpers/pack/pack-prompt-fragments.js');
const { loadPackContributions } = requireFrom('core/petri-server/helpers/pack-contributions.js');
const toolRegistry = requireFrom('core/petri-server/tool-registry.js');
const citationVerify = requireFrom('core/shared-backend/citation-verify.js');

const dbPath = bootstrapTestDb('item94-retired-');

function callHttp(app, method, url, body) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      fetch(`http://127.0.0.1:${port}${url}`, {
        method,
        headers: { 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      })
        .then(async (res) => {
          const text = await res.text();
          server.close();
          resolve({ status: res.status, text });
        })
        .catch((err) => {
          server.close();
          resolve({ status: -1, text: String(err) });
        });
    });
  });
}

function walkCodeFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkCodeFiles(full, out);
    else if (/\.(js|cjs|mjs|ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('item 94 退役钉①：/api/do/coaching/* 全部返回 404', async () => {
  const app = express();
  app.use(express.json({ limit: '16kb' }));
  app.use((req, _res, next) => { req.user = { id: 'local', role: 'admin' }; next(); });
  await registerRoutes(app);

  for (const [method, url] of [
    ['GET', '/api/do/coaching/summary?projectId=p1'],
    ['GET', '/api/do/coaching/samples?domain=bioinformatics'],
    ['GET', '/api/do/coaching/compare?domain=bioinformatics'],
    ['POST', '/api/do/coaching/runs'],
    ['POST', '/api/do/coaching/decisions'],
    ['POST', '/api/do/coaching/reviews'],
    ['POST', '/api/do/coaching/samples/seed'],
  ]) {
    const res = await callHttp(app, method, url, method === 'POST' ? {} : undefined);
    assert.equal(res.status, 404, `${method} ${url} 必须 404（实际 ${res.status}）`);
  }
});

test('item 94 退役钉②：029 迁移后 5 张 do_* 表与 append-only 触发器不存在（含先插行再升级）', async () => {
  const sqlite = new Database(dbPath);
  const droppedTables = [
    'do_competence_profiles',
    'do_coaching_runs',
    'do_sample_libraries',
    'do_citation_records',
    'do_knowledge_cards',
  ];
  try {
    const existingTables = new Set(
      sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name),
    );
    for (const table of droppedTables) {
      assert.equal(existingTables.has(table), false, `全量迁移后 ${table} 不得存在`);
    }
    const existingTriggers = new Set(
      sqlite.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all().map((r) => r.name),
    );
    for (const trig of [
      'do_knowledge_cards_append_only_update',
      'do_knowledge_cards_append_only_delete',
      'do_citation_records_append_only_update',
      'do_citation_records_append_only_delete',
    ]) {
      assert.equal(existingTriggers.has(trig), false, `触发器 ${trig} 必须被 029 清理`);
    }
  } finally {
    sqlite.close();
  }

  // 真实升级验证：先复制到 027 停下插入带 append-only 触发器约束的数据，再跑 028+029
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'item94-mig-upgrade-'));
  try {
    const mig027Dir = path.join(tmpDir, 'migs-pre');
    fs.mkdirSync(mig027Dir, { recursive: true });
    for (const file of fs.readdirSync(path.join(ROOT, 'src', 'migrations')).filter((f) => f.endsWith('.sql')).sort()) {
      const ver = parseInt(file.slice(0, 3), 10);
      if (ver <= 27) {
        fs.copyFileSync(path.join(ROOT, 'src', 'migrations', file), path.join(mig027Dir, file));
      }
    }
    const upgradeDbPath = path.join(tmpDir, 'upgrade.db');
    await runMigrations(upgradeDbPath, mig027Dir);
    const dbPre = new Database(upgradeDbPath);
    dbPre.prepare(`INSERT INTO do_knowledge_cards (
      card_id, contract_version, domain, topic, conclusion, evidence_level,
      source_id, source_name, source_url, source_date, valid_until, freshness_class, created_at
    ) VALUES ('c1', 1, 'bio', 't', 'concl', 'official', 's1', 'S1', 'https://example.com', '2026-01-01', '2027-01-01', 'stable', '2026-01-01T00:00:00Z')`).run();
    dbPre.prepare(`INSERT INTO do_citation_records (
      citation_id, contract_version, doi, title, registry, verify_status, created_at
    ) VALUES ('cit1', 1, '10.1000/test', 'Test', 'crossref', 'verified', '2026-01-01T00:00:00Z')`).run();
    dbPre.close();

    // 跑完整 src/migrations 到 029
    await runMigrations(upgradeDbPath, path.join(ROOT, 'src', 'migrations'));
    const dbPost = new Database(upgradeDbPath);
    const afterTables = new Set(
      dbPost.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name),
    );
    dbPost.close();
    for (const table of droppedTables) {
      assert.equal(afterTables.has(table), false, `升级至 029 后 ${table} 不得再存在`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('item 94 退役钉③：core/ 与 frontend/src/ 无 PILOT_DOMAINS 与已拆除旁路残留，citation-verify 仍在', () => {
  const files = [
    ...walkCodeFiles(path.join(ROOT, 'core')),
    ...walkCodeFiles(path.join(ROOT, 'frontend', 'src')),
  ];
  const forbidden = [
    /\bPILOT_DOMAINS\b/,
    /\/api\/do\/coaching\b/,
    /\bDOMAIN_CATEGORY_PREFIXES\b/,
    /do-coaching-schema|do-knowledge-schema|do-knowledge-store|do-ingest|do-sources|citation-discipline/,
    /agent-tools\/content-plugins/,
  ];
  for (const file of files) {
    // 跳过测试文件自身（仅检查生产源码）
    if (/\.test\.(ts|tsx|js|mjs|cjs)$/.test(file)) continue;
    const content = fs.readFileSync(file, 'utf8');
    for (const pattern of forbidden) {
      assert.equal(pattern.test(content), false, `生产文件 ${path.relative(ROOT, file)} 不得残留 ${pattern}`);
    }
  }
  assert.equal(fs.existsSync(path.join(ROOT, 'resources', 'domain-onboarding')), false, 'resources/domain-onboarding 应已删除');
  assert.equal(fs.existsSync(path.join(ROOT, 'core', 'petri-server', 'agent-tools', 'content-plugins.js')), false, 'content-plugins.js 应已删除');
  assert.equal(typeof citationVerify.verifyCitation, 'function', 'citation-verify.js 通用能力应保留');
  assert.equal(typeof citationVerify.normalizeDoi, 'function');
  assert.ok(fs.existsSync(path.join(ROOT, 'src', 'migrations', '025_domain_knowledge.sql')), '025 历史迁移必须保留');
  assert.ok(fs.existsSync(path.join(ROOT, 'src', 'migrations', '027_do_coaching.sql')), '027 历史迁移必须保留');
});

test('item 94 闭环：零内核改动纯内容包（petri-pack-chem）装/发现/引导/贡献/卸全绿', () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'item94-chem-pack-'));
  const prevDataDir = process.env.PETRI_LOCAL_DATA_DIR;
  const prevUserDataDir = process.env.PETRI_USER_DATA_DIR;
  try {
    const dataDir = path.join(sandbox, 'data');
    process.env.PETRI_LOCAL_DATA_DIR = dataDir;
    process.env.PETRI_USER_DATA_DIR = dataDir;

    // 负例：空目录（仅有 pack.json，无 plugins/installed.json、skills/、promptFragments/）必须拒绝
    const emptyPackDir = path.join(sandbox, 'empty-pack');
    fs.mkdirSync(emptyPackDir, { recursive: true });
    fs.writeFileSync(path.join(emptyPackDir, 'pack.json'), JSON.stringify({ packId: 'empty-pack', version: '0.1.0' }));
    const emptyVal = packRegistry.validatePackDir(emptyPackDir);
    assert.equal(emptyVal.ok, false);
    assert.equal(emptyVal.error, 'pack_content_missing');

    // 构造纯内容包 petri-pack-chem（无 plugins/、无 requires.runtimes）
    const chemRoot = path.join(sandbox, 'petri-pack-chem');
    fs.mkdirSync(path.join(chemRoot, 'skills', 'nmr-analysis'), { recursive: true });
    fs.mkdirSync(path.join(chemRoot, 'promptFragments'), { recursive: true });
    fs.writeFileSync(path.join(chemRoot, 'pack.json'), JSON.stringify({
      packId: 'petri-pack-chem',
      name: '格物 · 化学核磁分析包',
      version: '0.1.0',
      provides: {
        skills: 'skills/',
        promptFragments: 'promptFragments/',
        modalities: ['spectroscopy'],
      },
    }, null, 2));
    fs.writeFileSync(path.join(chemRoot, 'skills', 'nmr-analysis', 'SKILL.md'), `---
name: NMR 谱图解析
description: 1H/13C 核磁共振谱图化学位移归属与耦合常数解析流程
version: 1.0.0
category: chemistry/spectroscopy
---

# NMR 谱图解析参考路线

1. 核对溶剂峰与内标 TMS 化学位移校准。
2. 逐峰归属积分比、裂分多重性与耦合常数 J。
`);
    fs.writeFileSync(path.join(chemRoot, 'promptFragments', 'chem.md'), `## 化学分析引导

- 核磁解析优先确认溶剂与氘代试剂信息，再进行化学位移归属。
`);

    // 1. validatePackDir + describePackContents
    const val = packRegistry.validatePackDir(chemRoot);
    assert.equal(val.ok, true, JSON.stringify(val));
    assert.deepEqual(val.pack.requiresRuntimes, []);
    const contents = packRegistry.describePackContents(chemRoot);
    assert.equal(contents.pluginCount, 0);
    assert.equal(contents.scriptCount, 0);
    assert.equal(contents.demoDataCount, 0);
    assert.equal(contents.skillCount, 1);
    assert.equal(contents.promptFragmentCount, 1);

    // 2. installPack
    const installed = packRegistry.installPack(dataDir, chemRoot);
    assert.equal(installed.ok, true);

    // 3. skillRegistry.discover() -> source='pack'
    const registry = new SkillRegistry();
    registry.clear();
    const skills = registry.discover();
    const nmr = skills.find((s) => s.id === 'nmr-analysis');
    assert.ok(nmr, '安装纯内容包后应能发现 nmr-analysis 技能');
    assert.equal(nmr.source, 'pack');
    assert.equal(nmr.category, 'chemistry/spectroscopy');
    assert.equal(nmr._format, 'skill-md');
    assert.match(nmr.prompts.system, /核对溶剂峰/);

    // 4. renderPackPromptFragments()
    const rendered = renderPackPromptFragments();
    assert.match(rendered, /pack:petri-pack-chem\/chem\.md/);
    assert.match(rendered, /化学分析引导/);
    assert.match(rendered, /元规则/);

    // 5. loadPackContributions + 无 plugins/tool-registry 零报错
    const contribs = loadPackContributions({ dataDir });
    assert.equal(contribs.diagnostics.length, 0);
    assert.equal(contribs.packs.length, 1);
    assert.deepEqual(contribs.packs[0].modalities, ['spectroscopy']);
    const missingReg = toolRegistry.registerDomainToolsFile(path.join(chemRoot, 'registry', 'tool-registry.json'));
    assert.equal(missingReg.ok, false);
    assert.equal(missingReg.error, 'registry_file_missing');

    // 6. uninstallPack -> 技能与引导干净退场
    const removed = packRegistry.uninstallPack(dataDir, 'petri-pack-chem');
    assert.equal(removed.ok, true);
    const afterSkills = registry.discover();
    assert.equal(afterSkills.some((s) => s.id === 'nmr-analysis'), false, '卸载后 nmr-analysis 应从注册表消失');
    assert.equal(renderPackPromptFragments(), '', '卸载后领域引导应为空');
  } finally {
    if (prevDataDir === undefined) delete process.env.PETRI_LOCAL_DATA_DIR;
    else process.env.PETRI_LOCAL_DATA_DIR = prevDataDir;
    if (prevUserDataDir === undefined) delete process.env.PETRI_USER_DATA_DIR;
    else process.env.PETRI_USER_DATA_DIR = prevUserDataDir;
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});
