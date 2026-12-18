/**
 * Shim — canonical implementation now lives in server/libcore/error-log.js.
 * Kept so existing `require('../helpers/error-log')` / `require('./helpers/error-log')`
 * consumers keep working during the Phase 4 migration.
 */
module.exports = require('../../../../libs/libcore/error-log');
