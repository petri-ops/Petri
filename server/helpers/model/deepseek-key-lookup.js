'use strict';

/**
 * model/deepseek-key-lookup.js — 默认 DeepSeek key 查找单源
 * （HOST-REFACTOR-BF D：收编 media/model/web 5 份重复 defaultDeepseekKeyLookup）。
 */

function defaultDeepseekKeyLookup() {
  try {
    const { getApiKey } = require('../ai-settings');
    return getApiKey('deepseek') || '';
  } catch {
    return '';
  }
}

module.exports = { defaultDeepseekKeyLookup };
