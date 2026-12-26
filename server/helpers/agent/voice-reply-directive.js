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
  + '用户正在免按键语音对话中听你回复。请直接先用自然口语总结结论，控制在 1 到 2 句短话（约 25–60 字），'
  + '不铺垫、不念列表、不念 Markdown 表格/代码块/文件路径。'
  + '若确有必要补充细节、清单或步骤，请空一行后单独写一行 --- ，把补充内容放在 --- 之后（屏幕展示全部，语音只朗读 --- 之前的口语总结；--- 之后禁止重复 --- 前已说过的话）。'
  + '简单对话、问候或闲聊直接回复 1 到 2 句自然口语，不要强行加 ---，也不要主动汇报项目进度、提交或工作区状态。'
  + '若需要执行工具或后台检索，绝对不要逐条播报检索过程、文件路径或中间推理草稿；'
  + '直接等拿到结果后再用 1 到 2 句短口语汇报结论，可选参考细节放在 --- 之后。'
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
