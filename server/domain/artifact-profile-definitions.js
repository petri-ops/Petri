'use strict';

/**
 * Scientific Data / Artifact Profile Registry — SDC-0 canonical definitions.
 *
 * Machine-readable vocabulary for typed scientific data edges: the canonical
 * profile definitions only. Validation, extension application and compatibility
 * logic live in `artifact-profiles.js`.
 */

const { ARTIFACT_PROFILE_SCHEMA_VERSION } = require('../../libs/libcore/schema-versions');

const ARTIFACT_PROFILE_REGISTRY_VERSION = 1;

const DEFAULT_PROVENANCE = Object.freeze({
  requiresParentJob: true,
  requiresInputHash: true,
  requiresScriptHash: true,
  requiresParamsHash: true,
});

const DEFAULT_LIFECYCLE = Object.freeze({
  status: 'active',
  deprecatedBy: null,
  deprecationReason: null,
});

const DEFAULT_COMPATIBILITY_POLICY = Object.freeze({
  exactVersion: 'compatible',
  newerVersion: 'migration_required',
  olderVersion: 'blocked',
  differentFamily: 'blocked',
  unknownVersion: 'blocked',
  identityDrift: 'breaking',
});

function column(name, type, nullable, extra = {}) {
  return { name, type, nullable, ...extra };
}

function rule(ruleId, description, severity = 'error') {
  return { rule: ruleId, description, severity };
}

function defineProfile(definition) {
  return {
    registryContractVersion: ARTIFACT_PROFILE_REGISTRY_VERSION,
    version: 'v1',
    schemaVersion: ARTIFACT_PROFILE_SCHEMA_VERSION,
    lifecycle: { ...DEFAULT_LIFECYCLE },
    compatibilityPolicy: { ...DEFAULT_COMPATIBILITY_POLICY },
    provenance: { ...DEFAULT_PROVENANCE },
    requiredColumns: [],
    optionalColumns: [],
    knownColumnAliases: {},
    identifierNamespaces: [],
    producers: [],
    directProducers: [],
    consumers: [],
    validationRules: [],
    ...definition,
  };
}

const ARTIFACT_PROFILES = {
  'petri.counts-matrix.v1': defineProfile({
    profileId: 'petri.counts-matrix.v1',
    familyId: 'petri.counts-matrix',
    profileKind: 'data',
    description: 'Canonical raw integer count matrix',
    scientificMeaning: 'Untransformed non-negative integer feature counts measured for biological samples',
    granularity: 'feature_by_sample',
    orientation: 'rows_features_columns_samples',
    requiredColumns: [
      column('gene', 'string', false, { role: 'feature_identifier' }),
    ],
    optionalColumns: [],
    knownColumnAliases: {
      gene_id: 'gene',
      gene_name: 'gene',
      Gene: 'gene',
    },
    identifierNamespaces: ['symbol', 'ensembl', 'entrez', 'custom_declared'],
    validationRules: [
      rule('feature_ids_unique', 'feature identifier values must be unique'),
      rule('sample_columns_present', 'at least one sample value column is required'),
      rule('counts_non_negative_integer', 'all measured values must be finite non-negative integers'),
      rule('sample_names_unique', 'sample column names must be unique'),
    ],
  }),

  'petri.sample-metadata.v1': defineProfile({
    profileId: 'petri.sample-metadata.v1',
    familyId: 'petri.sample-metadata',
    profileKind: 'data',
    description: 'Canonical sample metadata and scientific design table',
    scientificMeaning: 'One row per biological sample with explicit sample identity and experimental condition',
    granularity: 'sample',
    orientation: 'rows_samples_columns_attributes',
    requiredColumns: [
      column('sample', 'string', false, { role: 'sample_identifier' }),
      column('condition', 'string', false, { role: 'experimental_condition' }),
    ],
    optionalColumns: [
      column('batch', 'string', true, { role: 'batch_factor' }),
      column('pair_id', 'string', true, { role: 'pairing_identifier' }),
      column('subject_id', 'string', true, { role: 'biological_subject_identifier' }),
    ],
    knownColumnAliases: {
      sample_id: 'sample',
      Sample: 'sample',
      group: 'condition',
      Group: 'condition',
      status: 'condition',
      treatment: 'condition',
    },
    identifierNamespaces: ['sample_name', 'project_sample_id'],
    validationRules: [
      rule('sample_ids_unique', 'sample identifiers must be unique'),
      rule('condition_not_missing', 'condition must be present for every admitted sample'),
      rule('condition_levels_explicit', 'reference and treatment levels require an explicit scientific decision'),
      rule('sample_overlap_required', 'sample identifiers must overlap the bound measurement matrix'),
    ],
  }),

  'petri.expression-matrix.v1': defineProfile({
    profileId: 'petri.expression-matrix.v1',
    familyId: 'petri.expression-matrix',
    profileKind: 'data',
    description: 'Canonical normalized expression matrix',
    scientificMeaning: 'Finite continuous abundance values with an explicitly declared normalization and scale',
    granularity: 'feature_by_sample',
    orientation: 'rows_features_columns_samples',
    requiredColumns: [
      column('gene', 'string', false, { role: 'feature_identifier' }),
    ],
    optionalColumns: [],
    knownColumnAliases: {
      gene_id: 'gene',
      gene_name: 'gene',
      Gene: 'gene',
    },
    identifierNamespaces: ['symbol', 'ensembl', 'entrez', 'custom_declared'],
    validationRules: [
      rule('feature_ids_unique', 'feature identifier values must be unique'),
      rule('sample_columns_present', 'at least one sample value column is required'),
      rule('expression_values_finite', 'all admitted expression values must be finite'),
      rule('normalization_declared', 'normalization method and scale must be declared'),
      rule('not_raw_counts', 'raw integer counts cannot be relabelled as normalized expression'),
    ],
  }),

  'petri.deg.v1': defineProfile({
    profileId: 'petri.deg.v1',
    familyId: 'petri.deg',
    profileKind: 'artifact',
    description: 'Canonical differential expression gene table',
    scientificMeaning: 'Per-gene effect size and multiplicity-controlled statistical evidence for one explicit contrast',
    granularity: 'gene_by_contrast',
    orientation: 'rows_genes_columns_statistics',
    requiredColumns: [
      column('gene', 'string', false, { description: 'Gene identifier (symbol/ensembl/entrez)' }),
      column('log2FoldChange', 'number', false, { description: 'Effect size (log2 fold change)' }),
      column('pvalue', 'number', false, { description: 'Raw p-value', minimum: 0, maximum: 1 }),
      column('padj', 'number', false, { description: 'Adjusted p-value', minimum: 0, maximum: 1 }),
      column('source_method', 'string', false, { description: 'Statistical method' }),
    ],
    optionalColumns: [
      column('direction', 'enum', true, { values: ['up', 'down', 'neutral'] }),
      column('significant', 'boolean', true),
      column('contrast', 'string', true, { description: 'Human-readable comparison label' }),
      column('gene_id_type', 'string', true),
    ],
    knownColumnAliases: {
      log2FC: 'log2FoldChange',
      logFC: 'log2FoldChange',
      avg_log2FC: 'log2FoldChange',
      'log2.Ratio': 'log2FoldChange',
      padj: 'padj',
      p_adj: 'padj',
      'adj.P.Val': 'padj',
      'P.Value': 'pvalue',
      p_val: 'pvalue',
      gene_name: 'gene',
      gene_symbol: 'gene',
      Gene: 'gene',
    },
    identifierNamespaces: ['symbol', 'ensembl', 'entrez', 'custom_declared'],
    validationRules: [
      rule('no_duplicate_genes', 'gene column must not contain duplicate entries'),
      rule('padj_not_all_na', 'padj cannot be entirely missing'),
      rule('log2fc_finite', 'log2FoldChange values must be finite'),
      rule('pvalue_range', 'pvalue must be in [0, 1]'),
      rule('padj_range', 'padj must be in [0, 1]'),
      rule('contrast_explicit', 'the scientific contrast must be explicit in provenance'),
    ],
  }),

  'petri.gene-list.v1': defineProfile({
    profileId: 'petri.gene-list.v1',
    familyId: 'petri.gene-list',
    profileKind: 'artifact',
    description: 'Canonical gene set or ranked gene list',
    scientificMeaning: 'A declared set or deterministic ranking of gene identifiers derived from a scientific artifact',
    granularity: 'gene',
    orientation: 'rows_genes_columns_annotations',
    requiredColumns: [
      column('gene', 'string', false, { role: 'gene_identifier' }),
    ],
    optionalColumns: [
      column('score', 'number', true, { role: 'ranking_score' }),
      column('rank', 'integer', true),
      column('direction', 'enum', true, { values: ['up', 'down', 'neutral'] }),
      column('gene_id_type', 'string', true),
    ],
    knownColumnAliases: {
      gene_id: 'gene',
      gene_symbol: 'gene',
      SYMBOL: 'gene',
      log2FoldChange: 'score',
      log2FC: 'score',
    },
    identifierNamespaces: ['symbol', 'ensembl', 'entrez', 'custom_declared'],
    validationRules: [
      rule('gene_ids_not_missing', 'gene identifiers cannot be missing'),
      rule('gene_ids_unique', 'gene identifiers must be unique after deterministic deduplication'),
      rule('identifier_namespace_declared', 'gene identifier namespace must be declared'),
      rule('rank_scores_finite', 'ranking scores, when present, must be finite'),
    ],
  }),

  'petri.enrichment-table.v1': defineProfile({
    profileId: 'petri.enrichment-table.v1',
    familyId: 'petri.enrichment-table',
    profileKind: 'artifact',
    description: 'Canonical functional enrichment result table',
    scientificMeaning: 'Per-term enrichment statistics tied to a declared gene universe, database and analysis method',
    granularity: 'enriched_term',
    orientation: 'rows_terms_columns_statistics',
    requiredColumns: [
      column('term_id', 'string', false, { role: 'term_identifier' }),
      column('description', 'string', false),
      column('pvalue', 'number', false, { minimum: 0, maximum: 1 }),
      column('p_adjust', 'number', false, { minimum: 0, maximum: 1 }),
      column('gene_ids', 'string', false),
    ],
    optionalColumns: [
      column('gene_ratio', 'string', true),
      column('background_ratio', 'string', true),
      column('count', 'integer', true),
      column('direction', 'enum', true, { values: ['up', 'down', 'all', 'not_applicable'] }),
      column('database', 'string', true),
    ],
    knownColumnAliases: {
      ID: 'term_id',
      Description: 'description',
      pvalue: 'pvalue',
      p_adjust: 'p_adjust',
      pvalue_adjust: 'p_adjust',
      p_adjusted: 'p_adjust',
      'p.adjust': 'p_adjust',
      geneID: 'gene_ids',
      GeneRatio: 'gene_ratio',
      BgRatio: 'background_ratio',
      Count: 'count',
    },
    identifierNamespaces: ['go', 'kegg', 'reactome', 'msigdb', 'custom_declared'],
    validationRules: [
      rule('term_ids_not_missing', 'term identifiers cannot be missing'),
      rule('term_ids_unique', 'term identifiers must be unique within database and direction'),
      rule('pvalue_range', 'pvalue must be in [0, 1]'),
      rule('p_adjust_range', 'adjusted p-value must be in [0, 1]'),
      rule('database_declared', 'source database and version must be declared in provenance'),
      rule('empty_result_is_valid', 'a verified empty enrichment result is scientifically valid'),
    ],
  }),
};

module.exports = {
  ARTIFACT_PROFILE_REGISTRY_VERSION,
  defineProfile,
  ARTIFACT_PROFILES,
};
