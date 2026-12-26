import { describe, expect, it } from 'vitest';
import { classifyVoiceUtterance } from './voiceIntentRouter';

describe('voiceIntentRouter（UI-794：免按键语音本地意图路由）', () => {
  it('纯语气词与噪声碎片直接忽略，不污染输入框', () => {
    expect(classifyVoiceUtterance('嗯')).toEqual({ kind: 'ignore' });
    expect(classifyVoiceUtterance('  啊，哦… ')).toEqual({ kind: 'ignore' });
    expect(classifyVoiceUtterance('he.Yeah.Yeah.')).toEqual({ kind: 'ignore' });
    expect(classifyVoiceUtterance('   ')).toEqual({ kind: 'ignore' });
  });

  it('本地控制词（停播/清空/发送草稿）即时命中且不烧 LLM Token', () => {
    expect(classifyVoiceUtterance('别说了')).toEqual({ kind: 'stop_playback' });
    expect(classifyVoiceUtterance('停一下。')).toEqual({ kind: 'stop_playback' });
    expect(classifyVoiceUtterance('清空输入框')).toEqual({ kind: 'clear_draft' });
    expect(classifyVoiceUtterance('清空会话')).toEqual({ kind: 'clear_session' });
    expect(classifyVoiceUtterance('重新开始。')).toEqual({ kind: 'clear_session' });
    expect(classifyVoiceUtterance('新开对话')).toEqual({ kind: 'clear_session' });
    expect(classifyVoiceUtterance('发送', '帮我看一下日志')).toEqual({
      kind: 'send_draft',
      text: '帮我看一下日志',
    });
    expect(classifyVoiceUtterance('发送', '')).toEqual({ kind: 'ignore' });
  });

  it('半句停顿（逗号/连接词/短碎片）暂存输入框，合并等待下半句', () => {
    expect(classifyVoiceUtterance('我觉得这个界面不错，')).toEqual({
      kind: 'buffer',
      text: '我觉得这个界面不错，',
    });
    expect(classifyVoiceUtterance('但是')).toEqual({
      kind: 'buffer',
      text: '但是',
    });
    expect(classifyVoiceUtterance('今天天气', '')).toEqual({
      kind: 'buffer',
      text: '今天天气',
    });
  });

  it('完整提问、明确指令或完整陈述句合并草稿后直接提交', () => {
    expect(classifyVoiceUtterance('现在后端运行正常吗？')).toEqual({
      kind: 'submit',
      text: '现在后端运行正常吗？',
    });
    expect(classifyVoiceUtterance('帮我检查一下语音下载超时')).toEqual({
      kind: 'submit',
      text: '帮我检查一下语音下载超时',
    });
    expect(classifyVoiceUtterance('它没有把我录的话发出去。', '我刚才测试了，')).toEqual({
      kind: 'submit',
      text: '我刚才测试了，它没有把我录的话发出去。',
    });
    expect(classifyVoiceUtterance('重启一下开发服务')).toEqual({
      kind: 'submit',
      text: '重启一下开发服务',
    });
  });
});
