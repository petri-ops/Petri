/**
 * Shim — canonical implementation now lives in shared-backend/logger.js.
 * Kept so existing `require('./logger')` consumers inside petri-server keep
 * working during the Phase 4 migration.
 */
module.exports = require('../packages/kernel-adapters/lib/logger.js');
