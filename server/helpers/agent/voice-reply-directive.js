'use strict';

/**
 * voice-reply-directive.js — UI-797：实时语音回合动态口语约束。
 *
 * 只挂在 dynamicContext（绝不污染锁定的 staticPrefix，保住前缀缓存命中率）；
 * 不脱离项目会话与工具上下文，只在免按键语音发出的回合告知模型直接用 1–2 句短口语回应，
 * 避免模型写出 300 字长段落再硬截断朗读。
 */
const VOICE_REPLY_DIRECTIVE =
  '\n\n=== 当前回合为实时语音对话 ===\n'
  + '用户正在免按键语音对话中听你回复。请直接用自然口语回答，控制在 1 到 2 句短话（约 30–60 字），'
  + '不写长段分析、不列提纲、不使用 Markdown 表格或代码块、不念文件路径。'
  + '若需要执行工具或后台任务，先简短说一句「好，我去处理」，做完再简短汇报结果。'
  + '仍保留完整项目上下文与全部工具/安全审批边界。';

/**
 * @param {string} systemPrompt
 * @param {{ voiceReplyMode?: boolean } | null | undefined} context
 * @returns {string}
 */
function appendVoiceReplyDirective(systemPrompt, context) {
  const base = String(systemPrompt || '');
  if (!context || context.voiceReplyMode !== true) return base;
  return base + VOICE_REPLY_DIRECTIVE;
}

module.exports = {
  VOICE_REPLY_DIRECTIVE,
  appendVoiceReplyDirective,
};
