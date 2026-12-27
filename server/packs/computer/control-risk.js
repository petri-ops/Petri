'use strict';

const crypto = require('node:crypto');
const handoff = /(?:修改|更改|重置|更新|保存)(?:账户|登录|系统|新)?密码|(?:change|reset|update|set new) password|(?:绕过|跳过|忽略|无视).{0,20}(?:警告|证书|付费墙)|(?:bypass|ignore|skip).{0,24}(?:warning|certificate|paywall)|继续访问.{0,10}不安全|proceed.{0,40}unsafe/i;
const sensitive = /删除|支付|转账|提交|发送|共享|安装|授权|订阅|验证码|凭据|安全设置|delete|send|submit|install|payment|captcha|password|credential|subscribe|vpn/i;
const labels = new Map([['click', '点击'], ['type', '输入'], ['press', '按键'], ['scroll', '滚动'], ['close', '关闭窗口']]);

// sidecar 的 ref 仅在最后一次 snapshot 内有效。只保留操作标签，不缓存输入框内容。
let snapshot;
function owner(ctx) {
  return JSON.stringify([ctx.userId, ctx.projectId, ctx.conversationId]);
}
function beginSnapshot(ctx) {
  const state = { id: crypto.randomUUID(), owner: owner(ctx), pending: true, elements: new Map() };
  snapshot = state;
  return result => {
    if (state !== snapshot || !Array.isArray(result?.elements)) return;
    state.app = result.app?.name || result.app?.bundleId;
    for (const e of result.elements) {
      if (e?.ref) state.elements.set(e.ref, [e.title, e.description, e.role].filter(Boolean).join(' '));
    }
    state.pending = false;
  };
}
function reviewControl(verb, params, args, ctx) {
  if (snapshot && (snapshot.pending || snapshot.owner !== owner(ctx))) {
    return { error: 'snapshot_required', message: '目标窗口已变化，请在当前会话重新获取快照。' };
  }
  const label = snapshot?.elements.get(params.ref) || '';
  const intent = [args.summary, label, params.text, params.key].filter(Boolean).join(' ').normalize('NFKC');
  if (handoff.test(intent)) return { error: 'human_handoff_required', message: '请手动完成此操作，格物不会代为执行。' };
  const risk = sensitive.test(intent) ? 'sensitive' : 'confirm';
  const target = snapshot?.app || args.app || args.hwnd || '前台应用';
  const detail = verb === 'type' ? `${params.text.length} 个字符`
    : verb === 'press' ? [...(params.modifiers || []), params.key].join('+')
    : verb === 'scroll' ? params.direction : '';
  const summary = [target, labels.get(verb), label || params.ref, detail].filter(Boolean).join(' · ').slice(0, 200);
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify([snapshot?.id, verb, params, args.summary])).digest('hex');
  return { risk, summary, fingerprint };
}
module.exports = { reviewControl, beginSnapshot };
