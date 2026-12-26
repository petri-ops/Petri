/**
 * voiceIntentRouter.ts — UI-794：免按键语音本地零 Token 意图路由器（零依赖）。
 *
 * 将 SenseVoice 转写文本分派为 6 类动作，避免「机械说完即发送」也避免「傻等用户按回车」：
 *  - ignore：纯语气词/噪声碎片 → 丢弃，不污染输入框也不烧 Token；
 *  - stop_playback：本地停播指令 → 立即停播，不发模型、不误杀后台任务；
 *  - clear_draft：清空草稿指令 → 清空输入框；
 *  - send_draft：确认发送指令（仅草稿非空） → 提交当前草稿；
 *  - buffer：未说完的半句（末尾逗号/连接词/短碎片）→ 暂存输入框等用户继续说；
 *  - submit：完整提问或明确指令/完整句 → 合并已有草稿直接提交对话（保留全部审批安全门）。
 *
 * 诚实边界：基于确定性本地规则（零延迟、零云调用），不冒充任意口语的完全语义理解。
 */

export type VoiceIntentAction =
  | { kind: 'ignore' }
  | { kind: 'stop_playback' }
  | { kind: 'clear_draft' }
  | { kind: 'clear_session' }
  | { kind: 'send_draft'; text: string }
  | { kind: 'buffer'; text: string }
  | { kind: 'submit'; text: string };

const NOISE_ONLY_RE = /^[\s.,。，、！？!?;；:：~…\-—嗯啊哦呃唔额哼呀哇哈嘿哎噢]+$/u;
const ENGLISH_HALLUCINATION_RE = /^(?:[\s.,!?'"-]*(?:he|yeah|uh|um|ah|oh|hmm|huh|okay|ok|the|a|i|you))+[\s.,!?'"-]*$/iu;
const STOP_PLAYBACK_RE = /^(停|停一下|先停一下|别说了|闭嘴|暂停播报|停止播报)[。！!，,\s]*$/u;
const CLEAR_DRAFT_RE = /^(清空|清空输入框|清掉|重写|算了重写|删掉草稿)[。！!，,\s]*$/u;
const CLEAR_SESSION_RE = /^(清空会话|清空对话|清空记录|清除记录|清除会话|清除对话|重新开始|新开对话|开启新对话|换个新对话|重置会话|重置对话)[。！!，,\s]*$/u;
const SEND_DRAFT_RE = /^(发送|发出去|就这个|发吧|提交)[。！!，,\s]*$/u;

const TRAILING_CONNECTOR_RE = /(?:[，、,;；:：…]|\.{2,}|但是|不过|而且|然后|就是|因为|所以|如果|假如|虽然|比如|例如|我觉得|我想问|我想|还有|那个|这个|意思是|也就是说)\s*$/u;

const QUESTION_RE = /[？?]|(?:吗|呢|么|吧)[。！!？?\s]*$|怎么|为何|为什么|什么|多少|哪[里儿个]|是不是|能不能|可不可以|有没有|是否|进度|搞定了吗|好了吗/u;

const IMPERATIVE_RE = /^(?:帮我|请你|请|麻烦|给我|你帮我|去|先|再|顺便|立刻|马上)?\s*(?:看[看下]|查[查下]|检查|排查|分析|解释|总结|对比|修复|修一下|改[改下]|写[写下]|新建|创建|删除|去掉|加[加上]|补[补上]|优化|重构|测试|运行|跑|启动|重启|关闭|打开|下载|安装|提交|推送|继续|开始|停[掉止]任务|取消任务)/u;

function stripTrailingPunctuation(text: string): string {
  return text.replace(/[\s。，、！？!?;；:：….,]+$/gu, '').trim();
}

function mergeDraft(existingDraft: string, utterance: string): string {
  const prev = existingDraft.trim();
  const next = utterance.trim();
  if (!prev) return next;
  if (!next) return prev;
  return `${prev}${next}`;
}

export function classifyVoiceUtterance(rawText: string, existingDraft = ''): VoiceIntentAction {
  const text = String(rawText || '').trim();
  const draft = String(existingDraft || '').trim();
  if (!text) return { kind: 'ignore' };

  const compact = stripTrailingPunctuation(text);
  if (!compact || NOISE_ONLY_RE.test(text) || ENGLISH_HALLUCINATION_RE.test(text)) {
    return { kind: 'ignore' };
  }

  if (STOP_PLAYBACK_RE.test(text)) {
    return { kind: 'stop_playback' };
  }

  if (CLEAR_DRAFT_RE.test(text)) {
    return { kind: 'clear_draft' };
  }

  if (CLEAR_SESSION_RE.test(text)) {
    return { kind: 'clear_session' };
  }

  if (SEND_DRAFT_RE.test(text)) {
    if (draft) return { kind: 'send_draft', text: draft };
    return { kind: 'ignore' };
  }

  // 半句/思考停顿优先暂存，不抢发。
  if (TRAILING_CONNECTOR_RE.test(text)) {
    return { kind: 'buffer', text: mergeDraft(draft, text) };
  }

  const combined = mergeDraft(draft, text);
  if (QUESTION_RE.test(text) || IMPERATIVE_RE.test(compact)) {
    return { kind: 'submit', text: combined };
  }

  // 完整陈述句（有明确句末标点且长度足够）直接提交以形成连贯交互。
  if (/[。！!]\s*$/u.test(text) && compact.length >= 6) {
    return { kind: 'submit', text: combined };
  }

  // 其余短碎片先留在输入框等下一句补充。
  return { kind: 'buffer', text: combined };
}
