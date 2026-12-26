/**
 * GlobalVoiceContext — UI-810：顶层壳层常驻全局语音会话与麦克风 Provider。
 *
 * 挂在 AppShell 顶层（TitleBar 与 Routes 外层）：
 * - 单例持有 useComposerVoice + useHandsFreeVoice + VoiceConversationPanel（portal 挂 body）；
 * - 切换项目或进入 /settings 均不卸载、不断麦、不中断当前对话；
 * - 始终走独立 origin='voice-panel' 会话（默认 full，与主聊天 runtime-policy 同源，可切换档位），绝不污染各项目的多个手动会话；
 * - 进入 /settings 时保留上一项目上下文（方便边聊边调语速/音色），回到主页/项目列表/知识库切为全局视角（desktop-home）。
 * 零新依赖。
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useComposerVoice } from '@/components/copilot/SimpleChat/useComposerVoice';
import { useHandsFreeVoice } from '@/components/copilot/SimpleChat/useHandsFreeVoice';
import { VoiceConversationPanel } from '@/components/copilot/SimpleChat/VoiceConversationPanel';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout';

function authHeader(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function parseRouteProjectId(pathname: string): string {
  const match = /^\/project\/([^/]+)(?:\/|$)/.exec(pathname);
  return match && match[1] ? decodeURIComponent(match[1]) : '';
}

interface GlobalVoiceApi {
  listening: boolean;
  speaking: boolean;
  busy: boolean;
  error: string | null;
  supported: boolean;
  toggle: () => void;
  stop: () => void;
}

const GlobalVoiceContext = createContext<GlobalVoiceApi | null>(null);

export function useGlobalVoiceOptional(): GlobalVoiceApi | null {
  return useContext(GlobalVoiceContext);
}

export function GlobalVoiceProvider({ children }: { children: ReactNode }): ReactElement {
  const location = useLocation();
  const routeProjectId = parseRouteProjectId(location.pathname);
  const [focusProjectId, setFocusProjectId] = useState(routeProjectId);
  const [ttsSpeed, setTtsSpeed] = useState(1.05);
  const [endSilenceMs, setEndSilenceMs] = useState(1000);
  const [submitDebounceMs, setSubmitDebounceMs] = useState(400);

  // 渲染期按路由同步：进 /settings 保留原项目上下文（便于边聊边调音色/语速），离开回主页则切回全局视角。
  if (location.pathname !== '/settings' && routeProjectId !== focusProjectId) {
    setFocusProjectId(routeProjectId);
  }

  const refreshTtsSpeed = useCallback((): void => {
    void fetchWithTimeout(`${getPlatformApiPrefix()}/speech/local-tts-config`, {
      timeoutMs: 10_000,
      headers: authHeader(),
    })
      .then((res) => res.json())
      .then((data: { status?: string; config?: { speed?: number } }) => {
        if (data?.status === 'ok' && typeof data.config?.speed === 'number' && Number.isFinite(data.config.speed)) {
          setTtsSpeed(data.config.speed);
        }
      })
      .catch(() => {});
  }, []);

  const handleTtsSpeedChange = useCallback((nextSpeed: number): void => {
    const clamped = Math.round(Math.min(1.5, Math.max(0.7, nextSpeed)) * 100) / 100;
    setTtsSpeed(clamped);
    void fetchWithTimeout(`${getPlatformApiPrefix()}/speech/local-tts-config`, {
      timeoutMs: 10_000,
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...authHeader() },
      body: JSON.stringify({ speed: clamped }),
    }).catch(() => {});
  }, []);

  const voice = useComposerVoice({ projectId: focusProjectId, submitDebounceMs });
  const handsFree = useHandsFreeVoice({ onTranscript: voice.handleHandsFreeTranscript, endSilenceMs });

  const { handleHandsFreeChange, handleClosePanel } = voice;
  const { listening, speaking, busy, error: handsFreeError, supported, toggle: toggleMic, stop: stopMic } = handsFree;

  const toggle = useCallback((): void => {
    if (listening) {
      stopMic();
      handleHandsFreeChange(false);
    } else {
      handleHandsFreeChange(true);
      toggleMic();
    }
  }, [handleHandsFreeChange, listening, stopMic, toggleMic]);

  const stop = useCallback((): void => {
    stopMic();
    handleHandsFreeChange(false);
  }, [handleHandsFreeChange, stopMic]);

  const onClose = useCallback((): void => {
    stopMic();
    handleClosePanel();
  }, [handleClosePanel, stopMic]);

  const api = useMemo<GlobalVoiceApi>(() => ({
    listening,
    speaking,
    busy,
    error: handsFreeError,
    supported,
    toggle,
    stop,
  }), [busy, handsFreeError, listening, speaking, stop, supported, toggle]);

  const scopeLabel = focusProjectId
    ? (voice.accessMode === 'full'
      ? '当前项目 · 完全访问'
      : voice.accessMode === 'workspace-write'
        ? '当前项目 · 可写'
        : '当前项目 · 只读')
    : (voice.accessMode === 'full' ? '全局 · 完全访问' : '全局只读 · 独立语音');

  return (
    <GlobalVoiceContext.Provider value={api}>
      {children}
      <VoiceConversationPanel
        open={voice.enabled}
        placement="global"
        scopeLabel={scopeLabel}
        accessMode={voice.accessMode}
        canToggleWrite={voice.canToggleWrite}
        onToggleAccessMode={voice.toggleAccessMode}
        pendingGuardAck={voice.pendingGuardAck}
        guardAckBusy={voice.guardAckBusy}
        guardAckNotice={voice.guardAckNotice}
        ackedGuardKeys={voice.ackedGuardKeys}
        onGuardAck={voice.handleGuardAck}
        onGuardDismiss={voice.handleGuardDismiss}
        ttsSpeed={ttsSpeed}
        onTtsSpeedChange={handleTtsSpeedChange}
        endSilenceMs={endSilenceMs}
        onEndSilenceMsChange={setEndSilenceMs}
        submitDebounceMs={submitDebounceMs}
        onSubmitDebounceMsChange={setSubmitDebounceMs}
        onOpenQuickSettings={refreshTtsSpeed}
        turns={voice.turns}
        draftText={voice.draftText}
        pendingSend={voice.pendingSend}
        userSpeaking={speaking}
        transcribing={busy}
        streaming={voice.streaming}
        replySpeaking={voice.replySpeaking}
        error={voice.error || handsFreeError}
        onStopPlayback={voice.stopPlayback}
        onSendPending={voice.handleSendPending}
        onCancelPending={voice.handleCancelPending}
        onClearTurns={voice.handleClearTurns}
        onClose={onClose}
      />
    </GlobalVoiceContext.Provider>
  );
}
