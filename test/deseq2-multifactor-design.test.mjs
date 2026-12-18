// D3 多因子 design 契约测试（desktop 校验链 · item 94 移除失效的 R 插件跳过分支）
//
// item 94 后 petri-pack-bio 转为纯内容包，不再包含 plugins/deseq2/scripts/deseq2.R；
// desktop 侧 host/shared-backend/domain/scientific-task-planner.js 的多因子 designFormula /
// designTerms 契约保持完整覆盖，不留虚假跳过。

import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { planScientificTask, STATUS } = require('../host/shared-backend/domain/scientific-task-planner.js');

const PLUGINS = [
  { id: 'sample-metadata-validator', title: '样本元数据校验', category: 'bulk RNA-seq', version: '1.0.0', entryPoint: 'scripts/sample-metadata-validator.R', inputs: [{ id: 'counts' }, { id: 'metadata' }] },
  { id: 'deseq2', title: '差异表达分析', category: 'bulk RNA-seq', version: '1.0.0', entryPoint: 'scripts/deseq2.R', inputs: [{ id: 'counts' }, { id: 'metadata' }] },
];

const MULTI_FACTOR_EVIDENCE = [
  { relativePath: 'data/counts.csv', sha256: 'a'.repeat(64), kind: 'csv', headers: ['gene', 'S1', 'S2'], rows: 100, columns: 3 },
  { relativePath: 'data/metadata.csv', sha256: 'b'.repeat(64), kind: 'csv', headers: ['sample', 'batch', 'condition'], rows: 6, columns: 3 },
];

const PLANNER_RULES = [{
  toolId: 'deseq2',
  when: { rolesAll: ['counts'], any: [{ questionTypes: ['differential_expression'] }] },
  rationale: 'deg',
  prerequisites: ['validated_metadata', 'qc_summary', 'contrast'],
  risks: ['no inference'],
  order: 30,
}];

function multiFactorSpec(overrides = {}) {
  return {
    taskId: 'task_d3_mf',
    projectId: 'project_d3',
    conversationId: 'conv_d3',
    originalRequest: '校正 batch 效应后比较处理组与对照组的差异表达。',
    question: { domain: 'bulk RNA-seq', analysisUnit: 'gene', questionType: 'differential_expression' },
    method: { category: 'bulk RNA-seq' },
    design: { groups: ['condition'], covariates: ['batch'], contrast: { ref: 'Control', treat: 'Treatment' } },
    inputs: [
      { role: 'counts', relativePath: 'data/counts.csv' },
      { role: 'metadata', relativePath: 'data/metadata.csv' },
    ],
    ...overrides,
  };
}

test('D3① desktop 校验链：taskSpec.design 声明 covariates+groups 时 coldataBinding 必须携带 designFormula/designTerms，不得静默收窄为单列', () => {
  const result = planScientificTask({
    taskSpec: multiFactorSpec(),
    evidence: MULTI_FACTOR_EVIDENCE,
    plugins: PLUGINS,
    plannerRules: PLANNER_RULES,
  });
  assert.equal(result.status, STATUS.READY);
  assert.equal(result.coldataBinding.designFormula, '~ batch + condition');
  assert.deepEqual(result.coldataBinding.designTerms, ['batch', 'condition']);
});

test('D3② desktop 校验链：单因子 design 保持 designFormula 为 "~ condition" 与 designTerms ["condition"]', () => {
  const result = planScientificTask({
    taskSpec: multiFactorSpec({
      design: { groups: ['condition'], covariates: [], contrast: { ref: 'Control', treat: 'Treatment' } },
    }),
    evidence: MULTI_FACTOR_EVIDENCE,
    plugins: PLUGINS,
    plannerRules: PLANNER_RULES,
  });
  assert.equal(result.status, STATUS.READY);
  assert.equal(result.coldataBinding.designFormula, '~ condition');
  assert.deepEqual(result.coldataBinding.designTerms, ['condition']);
});

test('D3② desktop 校验链 fail-closed：缺失 covariate 列时不放行 READY', () => {
  const result = planScientificTask({
    taskSpec: multiFactorSpec({
      design: { groups: ['condition'], covariates: ['tumor_stage'], contrast: { ref: 'Control', treat: 'Treatment' } },
    }),
    evidence: MULTI_FACTOR_EVIDENCE,
    plugins: PLUGINS,
    plannerRules: PLANNER_RULES,
  });
  assert.notEqual(result.status, STATUS.READY);
});
