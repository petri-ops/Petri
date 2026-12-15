'use strict';

/** Provider 默认端点/模型常量单源（adapter 层；agent 与 responses/deepseek 共享）。 */
const DEEPSEEK_DEFAULT_BASE_URL = 'https://api.deepseek.com';
const OPENAI_COMPATIBLE_DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const ANTHROPIC_DEFAULT_BASE_URL = 'https://api.anthropic.com/v1';
const DEEPSEEK_DEFAULT_MODEL = 'deepseek-chat';
const RESPONSES_DEFAULT_MODEL = 'deepseek-flash';

module.exports = {
  DEEPSEEK_DEFAULT_BASE_URL,
  OPENAI_COMPATIBLE_DEFAULT_BASE_URL,
  ANTHROPIC_DEFAULT_BASE_URL,
  DEEPSEEK_DEFAULT_MODEL,
  RESPONSES_DEFAULT_MODEL,
};
