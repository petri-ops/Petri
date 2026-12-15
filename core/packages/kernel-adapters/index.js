'use strict';

module.exports = {
  get providers() { return require('./providers/index.js'); },
  get lib() { return { logger: require('./lib/logger.js'), aiUsageHelper: require('./lib/ai-usage-helper.js') }; },
  get storage() { return require('./storage/file-storage.js'); },
  get loopPersistence() { return require('./loop/run-persistence.js'); },
  get policyStore() { return require('./stores/policy-observation-store.js'); },
  get toolRouter() { return require('./routing/tool-router.js'); },
};
