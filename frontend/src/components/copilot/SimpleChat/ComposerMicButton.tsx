/**
 * ComposerMicButton — BLOCK-519 阶段二 + UI-793：composer 麦克风与免按键语音模式入口。
 *
 * 1. 点按录音按钮（mic/square）：点开始、再点停 → 转写文本插入输入框（不自动发送）。
 * 2. 免按键监听按钮（audio-lines，默认关闭）：开启后检测到说话自动停播并转写插入输入框。
 * 两者互斥（开启其一先关闭另一路），避免争抢麦克风；错误统一上报父级顶部提示条。
 */
import React, { useEffect, useRef, type MutableRefObject } from 'react';
import { Icon } from '@/components/icons/Icon';
import { useComposerMic } from './useComposerMic';
import { useHandsFreeVoice } from './useHandsFreeVoice';

interface HandsFreeUiState {
  listening: boolean;
  speaking: boolean;
  busy: boolean;
  error: string | null;
}

export interface ComposerMicButtonProps {
  onTranscript: (text: string) => void;
  onHandsFreeTranscript?: (text: string) => void;
  onHandsFreeChange?: (listening: boolean) => void;
  onHandsFreeStateChange?: (state: HandsFreeUiState) => void;
  handsFreeControlRef?: MutableRefObject<{ stop: () => void } | null>;
  onErrorChange?: (error: string | null) => void;
  hideHandsFree?: boolean;
  disabled?: boolean;
}

export function ComposerMicButton({
  onTranscript,
  onHandsFreeTranscript,
  onHandsFreeChange,
  onHandsFreeStateChange,
  handsFreeControlRef,
  onErrorChange,
  hideHandsFree = false,
  disabled = false,
}: ComposerMicButtonProps): React.ReactElement | null {
  const mic = useComposerMic({ onTranscript, disabled });
  const handsFree = useHandsFreeVoice({ onTranscript: onHandsFreeTranscript || onTranscript, disabled });
  const combinedError = mic.error || handsFree.error || null;
  const onErrorChangeRef = useRef(onErrorChange);
  const onHandsFreeChangeRef = useRef(onHandsFreeChange);
  const onHandsFreeStateChangeRef = useRef(onHandsFreeStateChange);
  useEffect(() => {
    onErrorChangeRef.current = onErrorChange;
  }, [onErrorChange]);
  useEffect(() => {
    onHandsFreeChangeRef.current = onHandsFreeChange;
  }, [onHandsFreeChange]);
  useEffect(() => {
    onHandsFreeStateChangeRef.current = onHandsFreeStateChange;
  }, [onHandsFreeStateChange]);
  useEffect(() => {
    if (!handsFreeControlRef) return;
    handsFreeControlRef.current = { stop: handsFree.stop };
    return () => {
      handsFreeControlRef.current = null;
    };
  }, [handsFree.stop, handsFreeControlRef]);
  useEffect(() => {
    onHandsFreeChangeRef.current?.(handsFree.listening);
  }, [handsFree.listening]);
  useEffect(() => {
    onHandsFreeStateChangeRef.current?.({
      listening: handsFree.listening,
      speaking: handsFree.speaking,
      busy: handsFree.busy,
      error: handsFree.error || null,
    });
  }, [handsFree.busy, handsFree.error, handsFree.listening, handsFree.speaking]);
  useEffect(() => {
    onErrorChangeRef.current?.(combinedError);
  }, [combinedError]);
  useEffect(() => () => {
    onErrorChangeRef.current?.(null);
    onHandsFreeChangeRef.current?.(false);
    onHandsFreeStateChangeRef.current?.({
      listening: false,
      speaking: false,
      busy: false,
      error: null,
    });
  }, []);

  if (!mic.supported && !handsFree.supported) return null;

  const label = mic.recording
    ? '停止录音并转写'
    : mic.busy
      ? '正在转写麦克风音频'
      : disabled
        ? '麦克风输入不可用'
        : '麦克风输入（录音转写插入输入框，不自动发送）';

  const handsFreeLabel = handsFree.listening
    ? handsFree.speaking
      ? '免按键监听中（检测到说话）· 点击关闭'
      : '免按键监听中 · 点击关闭'
    : handsFree.busy
      ? '免按键语音转写中'
      : '开启免按键语音模式（默认关，按意图停播/暂存/直接提交）';

  const handleMicToggle = (): void => {
    if (handsFree.listening) handsFree.stop();
    mic.toggle();
  };

  const handleHandsFreeToggle = (): void => {
    if (mic.recording) mic.stop();
    handsFree.toggle();
  };

  const handsFreeState = handsFree.speaking
    ? 'speaking'
    : handsFree.busy
      ? 'busy'
      : handsFree.listening
        ? 'listening'
        : 'idle';

  return (
    <>
      {!hideHandsFree && handsFree.supported && (
        <button
          type="button"
          className={`sc-knowledge-toggle${handsFree.listening ? ' sc-knowledge-toggle-on sc-handsfree-on' : ''}${handsFree.speaking ? ' sc-handsfree-speaking' : ''}${handsFree.busy ? ' sc-handsfree-busy' : ''}`}
          data-testid="composer-handsfree-toggle"
          onClick={handleHandsFreeToggle}
          disabled={disabled || mic.busy}
          title={handsFree.error ? `免按键语音失败：${handsFree.error}` : handsFreeLabel}
          aria-label="免按键语音模式"
          aria-pressed={handsFree.listening}
          data-speaking={handsFree.speaking ? 'true' : 'false'}
          data-state={handsFreeState}
        >
          <Icon name="audio-lines" size={14} />
        </button>
      )}
      {mic.supported && (
        <button
          type="button"
          className={`sc-knowledge-toggle${mic.recording ? ' sc-knowledge-toggle-on' : ''}`}
          data-testid="composer-mic-toggle"
          onClick={handleMicToggle}
          disabled={disabled || mic.busy}
          title={mic.error ? `麦克风失败：${mic.error}` : label}
          aria-label="麦克风输入"
          aria-pressed={mic.recording}
        >
          <Icon name={mic.recording ? 'square' : 'mic'} size={14} />
        </button>
      )}
      {!onErrorChange && combinedError && (
        <span className="sc-mic-error" role="status" data-testid="composer-mic-error">{combinedError}</span>
      )}
    </>
  );
}
