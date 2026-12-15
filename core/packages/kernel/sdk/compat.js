'use strict';

const SDK_NAME = '@petri/kernel-sdk';
const SDK_API_VERSION = 1;
const PROTOCOL_VERSION = 1;
const DESCRIPTION_SCHEMA_VERSION = 1;
const freezeRaw = require('./protocol.v1.freeze.json');
const SDK_VERSION = freezeRaw.sdkVersionAtFreeze;
const PROTOCOL_V1_FREEZE = Object.freeze({ ...freezeRaw });

const COMPATIBILITY_MATRIX = Object.freeze([
  Object.freeze({
    sdkRange: '^1.0.0',
    status: 'current',
    kernelContractVersion: 1,
    stateSchemaVersion: 1,
    protocolVersion: 1,
  }),
]);

const DEPRECATION_POLICY = Object.freeze({
  minMinorReleases: 2,
  minDays: 90,
  requireReplacement: true,
  breakingRequiresMajor: true,
});

function checkKernelCompatibility(input = {}) {
  const contract = input.kernelContractVersion;
  const stateSchema = input.stateSchemaVersion;
  const protocol = input.protocolVersion;
  const reasons = [];
  const supported = COMPATIBILITY_MATRIX[0];
  if (contract !== supported.kernelContractVersion) {
    reasons.push(`unsupported kernelContractVersion: ${String(contract)} (supported ${supported.kernelContractVersion})`);
  }
  if (stateSchema !== supported.stateSchemaVersion) {
    reasons.push(`unsupported stateSchemaVersion: ${String(stateSchema)} (supported ${supported.stateSchemaVersion})`);
  }
  if (protocol !== supported.protocolVersion) {
    reasons.push(`unsupported protocolVersion: ${String(protocol)} (supported ${supported.protocolVersion})`);
  }
  return { compatible: reasons.length === 0, reasons, supported: { ...supported } };
}

function describeSdk() {
  return {
    name: SDK_NAME,
    version: SDK_VERSION,
    apiVersion: SDK_API_VERSION,
    protocolVersion: PROTOCOL_VERSION,
    descriptionSchemaVersion: DESCRIPTION_SCHEMA_VERSION,
    kernelName: '@petri/kernel',
    compatibilityMatrix: COMPATIBILITY_MATRIX.map((entry) => ({ ...entry })),
    deprecationPolicy: { ...DEPRECATION_POLICY },
  };
}

module.exports = {
  SDK_NAME,
  SDK_VERSION,
  SDK_API_VERSION,
  PROTOCOL_VERSION,
  DESCRIPTION_SCHEMA_VERSION,
  PROTOCOL_V1_FREEZE,
  COMPATIBILITY_MATRIX,
  DEPRECATION_POLICY,
  checkKernelCompatibility,
  describeSdk,
};
