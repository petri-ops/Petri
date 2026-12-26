/**
 * GlobalVoiceButton — UI-810：顶栏右区全局常驻语音对话开关（紧挨通知铃铛）。
 *
 * 在主页、所有项目页与设置页全部常驻；无 GlobalVoiceProvider（如单测）时返回 null 保持零侵入。
 */
import type { ReactElement } from 'react';
import { Icon } from '@/components/icons/Icon';
import { useGlobalVoiceOptional } from '@/components/desktop/GlobalVoiceContext';
import styles from '../TitleBar.module.css';
import voiceStyles from './GlobalVoiceButton.module.css';

export function GlobalVoiceButton(): ReactElement | null {
  const voice = useGlobalVoiceOptional();
  if (!voice || !voice.supported) return null;

  const state = voice.speaking ? 'speaking' : voice.busy ? 'busy' : voice.listening ? 'listening' : 'idle';
  const title = voice.error
    ? `全局语音失败：${voice.error}`
    : voice.listening
      ? (voice.speaking ? '全局语音监听中（检测到说话）· 点击关闭' : '全局语音监听中 · 点击关闭')
      : '全局语音对话（切项目或进设置不中断）';

  const cls = [
    styles.iconBtn,
    voice.listening ? voiceStyles.listening : '',
    voice.speaking ? voiceStyles.speaking : '',
  ].filter(Boolean).join(' ');

  return (
    <button
      type="button"
      className={cls}
      onClick={voice.toggle}
      title={title}
      aria-label="全局语音对话"
      aria-pressed={voice.listening}
      data-testid="global-voice-toggle"
      data-state={state}
    >
      <Icon name="audio-lines" size={15} />
    </button>
  );
}
