'use strict';

const { stableStringify: canonicalStringify } = require('../../vendor/kernel/lib/canonical-json.js');
/**
 * Scientific Data / Artifact Profile Registry — SDC-0.
 *
 * This module is the canonical, machine-readable vocabulary for typed
 * scientific data edges. It describes semantics and validation contracts; it
 * does not inspect user files, infer scientific meaning, run adapters, or
 * create a second Job/Artifact truth system.
 */

const crypto = require('crypto');
const { loadArtifactProfileActors } = require('./pack-artifact-profile-actors');
const { loadDataModelExtensions } = require('./pack-data-model-extensions');

const {
  ARTIFACT_PROFILE_REGISTRY_VERSION,
  defineProfile,
  ARTIFACT_PROFILES,
} = require('./artifact-profile-definitions');

const PROFILE_KINDS = Object.freeze(['data', 'artifact', 'display']);
const PROFILE_LIFECYCLE_STATUSES = Object.freeze(['active', 'deprecated']);
const PROFILE_COMPATIBILITY_STATUSES = Object.freeze([
  'compatible',
  'migration_required',
  'blocked',
]);
const PROFILE_CHANGE_CLASSES = Object.freeze(['compatible', 'migration', 'breaking']);
const PROFILE_ID_RE = /^(petri\.[a-z0-9]+(?:-[a-z0-9]+)*)\.v([1-9]\d*)$/;

/** 仅取自有可枚举键（外部输入键名不触发原型链读取）。 */
function ownValue(obj, key) {
  return Object.entries(obj && typeof obj === 'object' ? obj : {}).find(([k]) => k === key)?.[1];
}

function sha256(value) {
  return crypto.createHash('sha256').update(
    typeof value === 'string' ? value : canonicalStringify(value)
  ).digest('hex');
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

// BLOCK-235 — canonical profiles are immutable core truth. Installed packs may
// add new profiles (artifact types/fields) through `dataModelExtensions`; an
// extension can never replace a canonical id and is validated by the same SDC-0
// definition rules before it enters the registry.
const ARTIFACT_PROFILE_EXTENSION_WARNINGS = [];
const EXTENSION_PROFILE_IDS = [];

function applyDataModelExtensions({ profiles = ARTIFACT_PROFILES, extensions = [], warnings = [] } = {}) {
  const added = [];
  for (const entry of extensions) {
    const definition = entry && typeof entry === 'object' ? entry.definition : null;
    const profileId = definition && typeof definition.profileId === 'string'
      ? definition.profileId.trim()
      : '';
    if (!profileId) {
      warnings.push({ packId: entry?.packId || null, code: 'artifact_profile_extension_id_invalid' });
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(profiles, profileId)) {
      warnings.push({
        packId: entry.packId || null,
        code: 'artifact_profile_extension_override_rejected',
        profileId,
      });
      continue;
    }
    const profile = defineProfile(definition);
    const validation = validateProfileDefinition(profile);
    if (!validation.valid) {
      warnings.push({
        packId: entry.packId || null,
        code: 'artifact_profile_extension_invalid',
        profileId,
        errors: validation.errors,
      });
      continue;
    }
    Reflect.set(profiles, profileId, profile);
    added.push(profileId);
  }
  return { added, warnings };
}

try {
  const { profiles: extensionProfiles, warnings } = loadDataModelExtensions();
  ARTIFACT_PROFILE_EXTENSION_WARNINGS.push(...warnings);
  const applied = applyDataModelExtensions({
    extensions: extensionProfiles,
    warnings: ARTIFACT_PROFILE_EXTENSION_WARNINGS,
  });
  EXTENSION_PROFILE_IDS.push(...applied.added);
} catch {
  /* pack extensions unavailable → canonical registry only */
}

// BLOCK-234 — producer/consumer lists are domain data owned by installed packs.
// Profiles keep empty lists when no pack is installed (schema engine still works).
try {
  const { actors } = loadArtifactProfileActors();
  for (const [profileId, actorSet] of Object.entries(actors)) {
    const profile = ownValue(ARTIFACT_PROFILES, profileId);
    if (!profile) continue;
    for (const field of ['producers', 'directProducers', 'consumers']) {
      const actors = ownValue(actorSet, field);
      if (Array.isArray(actors)) Reflect.set(profile, field, actors.slice());
    }
  }
} catch {
  /* pack actors unavailable → keep empty lists */
}

deepFreeze(ARTIFACT_PROFILES);

function parseProfileIdentity(profileId) {
  const match = PROFILE_ID_RE.exec(String(profileId || '').trim());
  if (!match) return null;
  return {
    profileId: match[0],
    familyId: match[1],
    version: `v${match[2]}`,
    majorVersion: Number(match[2]),
  };
}

function validateColumns(columns, path, errors) {
  if (!Array.isArray(columns)) {
    errors.push(`${path}_must_be_array`);
    return;
  }
  const names = new Set();
  for (const [index, entry] of columns.entries()) {
    if (!entry || typeof entry !== 'object') {
      errors.push(`${path}_${index}_invalid`);
      continue;
    }
    if (typeof entry.name !== 'string' || !entry.name.trim()) errors.push(`${path}_${index}_name_required`);
    if (typeof entry.type !== 'string' || !entry.type.trim()) errors.push(`${path}_${index}_type_required`);
    if (typeof entry.nullable !== 'boolean') errors.push(`${path}_${index}_nullable_required`);
    if (names.has(entry.name)) errors.push(`${path}_${index}_duplicate_name`);
    names.add(entry.name);
  }
}

function validateProfileDefinition(profile) {
  const errors = [];
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    return { valid: false, errors: ['profile_definition_required'] };
  }

  const identity = parseProfileIdentity(profile.profileId);
  if (!identity) errors.push('profile_id_invalid');
  if (identity && profile.familyId !== identity.familyId) errors.push('profile_family_mismatch');
  if (identity && profile.version !== identity.version) errors.push('profile_version_mismatch');
  if (identity && Number(profile.schemaVersion) !== identity.majorVersion) errors.push('profile_schema_version_mismatch');
  if (profile.registryContractVersion !== ARTIFACT_PROFILE_REGISTRY_VERSION) errors.push('registry_contract_version_mismatch');
  if (!PROFILE_KINDS.includes(profile.profileKind)) errors.push('profile_kind_invalid');
  for (const field of ['description', 'scientificMeaning', 'granularity', 'orientation']) {
    const fieldValue = ownValue(profile, field);
    if (typeof fieldValue !== 'string' || !fieldValue.trim()) errors.push(`${field}_required`);
  }

  validateColumns(profile.requiredColumns, 'required_columns', errors);
  validateColumns(profile.optionalColumns, 'optional_columns', errors);
  const allColumnNames = new Set([
    ...(profile.requiredColumns || []).map((entry) => entry?.name),
    ...(profile.optionalColumns || []).map((entry) => entry?.name),
  ]);
  for (const [alias, target] of Object.entries(profile.knownColumnAliases || {})) {
    if (!alias || !allColumnNames.has(target)) errors.push(`column_alias_invalid:${alias}`);
  }

  if (!Array.isArray(profile.identifierNamespaces) || profile.identifierNamespaces.length === 0) {
    errors.push('identifier_namespaces_required');
  }
  if (!Array.isArray(profile.validationRules) || profile.validationRules.length === 0) {
    errors.push('validation_rules_required');
  } else {
    const ruleIds = new Set();
    for (const entry of profile.validationRules) {
      if (!entry?.rule || !entry?.description || !['error', 'warning'].includes(entry?.severity)) {
        errors.push('validation_rule_invalid');
      }
      if (ruleIds.has(entry?.rule)) errors.push(`validation_rule_duplicate:${entry?.rule}`);
      ruleIds.add(entry?.rule);
    }
  }

  if (!profile.lifecycle || !PROFILE_LIFECYCLE_STATUSES.includes(profile.lifecycle.status)) {
    errors.push('profile_lifecycle_invalid');
  }
  if (profile.lifecycle?.status === 'deprecated' && !parseProfileIdentity(profile.lifecycle.deprecatedBy)) {
    errors.push('deprecated_profile_replacement_required');
  }
  if (!profile.compatibilityPolicy || profile.compatibilityPolicy.unknownVersion !== 'blocked') {
    errors.push('compatibility_policy_fail_closed_required');
  }
  for (const key of ['requiresParentJob', 'requiresInputHash', 'requiresScriptHash', 'requiresParamsHash']) {
    if (typeof ownValue(profile.provenance, key) !== 'boolean') errors.push(`provenance_${key}_required`);
  }
  for (const field of ['producers', 'directProducers', 'consumers']) {
    if (!Array.isArray(ownValue(profile, field))) errors.push(`${field}_must_be_array`);
  }

  return { valid: errors.length === 0, errors };
}

function registryValues(profiles) {
  if (Array.isArray(profiles)) return profiles;
  if (profiles && typeof profiles === 'object') return Object.values(profiles);
  return [];
}

function validateProfileRegistry(profiles = ARTIFACT_PROFILES) {
  const errors = [];
  const entries = registryValues(profiles);
  const identities = new Set();
  for (const profile of entries) {
    const result = validateProfileDefinition(profile);
    for (const error of result.errors) errors.push(`${profile?.profileId || 'unknown'}:${error}`);
    const identityKey = `${profile?.familyId || ''}:${profile?.schemaVersion || ''}`;
    if (identities.has(identityKey)) errors.push(`${profile?.profileId || 'unknown'}:duplicate_family_version`);
    identities.add(identityKey);
  }
  if (!Array.isArray(profiles) && profiles && typeof profiles === 'object') {
    for (const [key, profile] of Object.entries(profiles)) {
      if (key !== profile?.profileId) errors.push(`${key}:registry_key_profile_id_mismatch`);
    }
  }
  const registryDigest = sha256(entries
    .slice()
    .sort((a, b) => String(a.profileId).localeCompare(String(b.profileId))));
  return {
    valid: errors.length === 0,
    errors,
    registryVersion: ARTIFACT_PROFILE_REGISTRY_VERSION,
    profileCount: entries.length,
    registryDigest,
  };
}

function getProfile(profileId) {
  return ownValue(ARTIFACT_PROFILES, profileId) || null;
}

function listProfiles() {
  return Object.keys(ARTIFACT_PROFILES).sort();
}

function isRegisteredProfile(profileId) {
  return Object.prototype.hasOwnProperty.call(ARTIFACT_PROFILES, profileId);
}

function getProfileIdentity(profileId) {
  const profile = getProfile(profileId);
  const identity = parseProfileIdentity(profileId);
  if (!profile || !identity) return null;
  return Object.freeze({
    ...identity,
    lifecycleStatus: profile.lifecycle.status,
    registryContractVersion: profile.registryContractVersion,
    contractDigest: sha256(profile),
  });
}

function sameColumnContract(left, right) {
  return canonicalStringify(left) === canonicalStringify(right);
}

function arrayContainsContracts(nextEntries, previousEntries, key) {
  const nextByKey = new Map(nextEntries.map((entry) => [ownValue(entry, key), entry]));
  return previousEntries.every((entry) => sameColumnContract(nextByKey.get(ownValue(entry, key)), entry));
}

function classifyProfileChange(previousProfile, nextProfile) {
  const previousValidation = validateProfileDefinition(previousProfile);
  const nextValidation = validateProfileDefinition(nextProfile);
  const base = {
    fromProfileId: previousProfile?.profileId || null,
    toProfileId: nextProfile?.profileId || null,
  };
  if (!previousValidation.valid || !nextValidation.valid) {
    return { ...base, changeClass: 'breaking', reason: 'profile_contract_invalid' };
  }

  const previousIdentity = parseProfileIdentity(previousProfile.profileId);
  const nextIdentity = parseProfileIdentity(nextProfile.profileId);
  if (previousProfile.profileId === nextProfile.profileId) {
    if (sha256(previousProfile) === sha256(nextProfile)) {
      return { ...base, changeClass: 'compatible', reason: 'contract_unchanged' };
    }
    return { ...base, changeClass: 'breaking', reason: 'profile_identity_reused_with_contract_drift' };
  }
  if (
    previousIdentity.familyId !== nextIdentity.familyId
    || nextIdentity.majorVersion <= previousIdentity.majorVersion
  ) {
    return { ...base, changeClass: 'breaking', reason: 'profile_identity_or_version_incompatible' };
  }

  for (const field of ['profileKind', 'scientificMeaning', 'granularity', 'orientation']) {
    if (ownValue(previousProfile, field) !== ownValue(nextProfile, field)) {
      return { ...base, changeClass: 'breaking', reason: `scientific_contract_changed:${field}` };
    }
  }
  if (!sameColumnContract(previousProfile.identifierNamespaces, nextProfile.identifierNamespaces)) {
    return { ...base, changeClass: 'breaking', reason: 'identifier_namespace_contract_changed' };
  }
  if (!sameColumnContract(previousProfile.requiredColumns, nextProfile.requiredColumns)) {
    return { ...base, changeClass: 'migration', reason: 'required_schema_changed' };
  }
  if (!arrayContainsContracts(nextProfile.optionalColumns, previousProfile.optionalColumns, 'name')) {
    return { ...base, changeClass: 'migration', reason: 'existing_optional_schema_changed' };
  }
  if (!arrayContainsContracts(nextProfile.validationRules, previousProfile.validationRules, 'rule')) {
    return { ...base, changeClass: 'migration', reason: 'validation_contract_changed' };
  }
  for (const [alias, target] of Object.entries(previousProfile.knownColumnAliases)) {
    if (ownValue(nextProfile.knownColumnAliases, alias) !== target) {
      return { ...base, changeClass: 'migration', reason: 'column_alias_removed_or_changed' };
    }
  }
  return { ...base, changeClass: 'compatible', reason: 'additive_contract_change' };
}

function resolveProfileCompatibility(sourceProfileId, targetProfileId, options = {}) {
  const source = getProfile(sourceProfileId);
  const target = getProfile(targetProfileId);
  const result = {
    status: 'blocked',
    reason: 'unknown_profile',
    sourceProfileId,
    targetProfileId,
    migrationId: null,
  };
  if (!source || !target) return result;
  if (sourceProfileId === targetProfileId) {
    return { ...result, status: 'compatible', reason: 'exact_profile_match' };
  }
  if (source.familyId !== target.familyId) {
    return { ...result, reason: 'profile_family_mismatch' };
  }

  const sourceIdentity = parseProfileIdentity(sourceProfileId);
  const targetIdentity = parseProfileIdentity(targetProfileId);
  if (targetIdentity.majorVersion <= sourceIdentity.majorVersion) {
    return { ...result, reason: 'profile_downgrade_blocked' };
  }
  const migration = (options.migrations || []).find((entry) => (
    entry?.sourceProfileId === sourceProfileId
    && entry?.targetProfileId === targetProfileId
    && typeof entry?.migrationId === 'string'
    && typeof entry?.scriptRef === 'string'
  ));
  if (!migration) return { ...result, reason: 'migration_missing' };
  return {
    ...result,
    status: 'migration_required',
    reason: 'registered_migration_required',
    migrationId: migration.migrationId,
  };
}

function isProducer(profileId, pluginId) {
  const profile = getProfile(profileId);
  if (!profile) return false;
  return profile.producers.includes(pluginId) || profile.directProducers.includes(pluginId);
}

function isConsumer(profileId, pluginId) {
  const profile = getProfile(profileId);
  return !!profile && profile.consumers.includes(pluginId);
}

function resolveCanonicalColumn(profileId, columnName) {
  const profile = getProfile(profileId);
  if (!profile) return columnName;
  return ownValue(profile.knownColumnAliases, columnName) || columnName;
}

function validateColumnSchema(profileId, columnNames) {
  const profile = getProfile(profileId);
  if (!profile) {
    return { valid: false, errors: [`Unknown profile: ${profileId}`], warnings: [] };
  }
  const errors = [];
  const warnings = [];
  const present = new Set(Array.isArray(columnNames) ? columnNames : []);
  for (const requiredColumn of profile.requiredColumns) {
    if (present.has(requiredColumn.name)) continue;
    const aliases = Object.entries(profile.knownColumnAliases)
      .filter(([, canonicalName]) => canonicalName === requiredColumn.name)
      .map(([alias]) => alias);
    const availableAlias = aliases.find((alias) => present.has(alias));
    if (!availableAlias) errors.push(`Missing required column '${requiredColumn.name}'`);
    else warnings.push(`Column '${availableAlias}' maps to canonical '${requiredColumn.name}'`);
  }
  return { valid: errors.length === 0, errors, warnings };
}

let registryValidation = validateProfileRegistry();
if (!registryValidation.valid && EXTENSION_PROFILE_IDS.length > 0) {
  for (const profileId of EXTENSION_PROFILE_IDS) Reflect.deleteProperty(ARTIFACT_PROFILES, profileId);
  EXTENSION_PROFILE_IDS.length = 0;
  ARTIFACT_PROFILE_EXTENSION_WARNINGS.push({
    code: 'artifact_profile_extension_registry_rejected',
    errors: registryValidation.errors,
  });
  registryValidation = validateProfileRegistry();
}
if (!registryValidation.valid) {
  throw new Error(`artifact_profile_registry_invalid:${registryValidation.errors.join(',')}`);
}
deepFreeze(ARTIFACT_PROFILE_EXTENSION_WARNINGS);

module.exports = {
  ARTIFACT_PROFILE_REGISTRY_VERSION,
  PROFILE_KINDS,
  PROFILE_LIFECYCLE_STATUSES,
  PROFILE_COMPATIBILITY_STATUSES,
  PROFILE_CHANGE_CLASSES,
  ARTIFACT_PROFILES,
  ARTIFACT_PROFILE_EXTENSION_WARNINGS,
  applyDataModelExtensions,
  canonicalStringify,
  sha256,
  parseProfileIdentity,
  validateProfileDefinition,
  validateProfileRegistry,
  getProfile,
  listProfiles,
  isRegisteredProfile,
  getProfileIdentity,
  classifyProfileChange,
  resolveProfileCompatibility,
  isProducer,
  isConsumer,
  resolveCanonicalColumn,
  validateColumnSchema,
};
