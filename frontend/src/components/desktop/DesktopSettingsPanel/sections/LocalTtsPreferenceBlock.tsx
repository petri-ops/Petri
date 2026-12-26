/**
 * LocalTtsPreferenceBlock — 实时语音第 2B 步（UI-803）：本地朗读引擎、音色与语速设置。
 *
 * 独立落盘 local-tts-config.json，即时生效（不依赖 DeepSeek 云语音开关，无需重启）。
 * 复用 settings 现有类名（styles.field / petri-select / petri-btn），零新 CSS/零新依赖。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout';
import styles from './SettingsQuickwins.module.css';

interface LocalTtsConfig {
  engine: 'system' | 'kokoro' | 'deepseek';
  modelId: string;
  speakerId: number;
  speed: number;
  systemVoice: string;
  deepseekVoice?: 'stella' | 'tide';
}

interface LocalTtsModel {
  id: string;
  label: string;
  installed: boolean;
  bytes?: number;
  sha256?: string | null;
}

interface VoiceOption {
  id: string | number;
  label: string;
}

const DEFAULT_CFG: LocalTtsConfig = {
  engine: 'system',
  modelId: 'kokoro-int8-multi-lang-v1_1',
  speakerId: 3,
  speed: 1.05,
  systemVoice: 'Tingting',
  deepseekVoice: 'stella',
};

const MODEL_DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

function authHeader(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function LocalTtsPreferenceBlock({
  mode,
  onSyncDeepseekVoice,
}: {
  mode?: string;
  onSyncDeepseekVoice?: (voice: 'stella' | 'tide') => void;
} = {}): React.ReactElement | null {
  const [config, setConfig] = useState<LocalTtsConfig>({ ...DEFAULT_CFG });
  const [models, setModels] = useState<LocalTtsModel[]>([]);
  const [systemVoices, setSystemVoices] = useState<VoiceOption[]>([{ id: 'Tingting', label: 'Tingting（中文普通话）' }]);
  const [deepseekVoices, setDeepseekVoices] = useState<VoiceOption[]>([
    { id: 'stella', label: 'stella（女声）' },
    { id: 'tide', label: 'tide（男声）' },
  ]);
  const [kokoroSpeakers, setKokoroSpeakers] = useState<VoiceOption[]>([{ id: 3, label: '中文女声 · zf_001（默认）' }]);
  const [busyModel, setBusyModel] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetchWithTimeout(`${getPlatformApiPrefix()}/speech/local-tts-config`, {
        timeoutMs: 15_000,
        headers: authHeader(),
      });
      const data = await res.json().catch(() => ({})) as {
        status?: string;
        config?: LocalTtsConfig;
        models?: LocalTtsModel[];
        systemVoices?: VoiceOption[];
        deepseekVoices?: VoiceOption[];
        kokoroSpeakers?: VoiceOption[];
      };
      if (!res.ok || data.status !== 'ok') return;
      if (data.config) setConfig({ ...DEFAULT_CFG, ...data.config });
      if (Array.isArray(data.models)) setModels(data.models);
      if (Array.isArray(data.systemVoices) && data.systemVoices.length > 0) setSystemVoices(data.systemVoices);
      if (Array.isArray(data.deepseekVoices) && data.deepseekVoices.length > 0) setDeepseekVoices(data.deepseekVoices);
      if (Array.isArray(data.kokoroSpeakers) && data.kokoroSpeakers.length > 0) setKokoroSpeakers(data.kokoroSpeakers);
    } catch {
      setNotice('读取本地朗读配置失败');
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
    return () => {
      if (audioRef.current) {
        try { audioRef.current.pause(); } catch { /* ignore */ }
      }
      if (urlRef.current) {
        try { URL.revokeObjectURL(urlRef.current); } catch { /* ignore */ }
      }
    };
  }, [load]);

  async function savePatch(patch: Partial<LocalTtsConfig>): Promise<void> {
    const prev = config;
    const optimistic = { ...config, ...patch };
    setConfig(optimistic);
    setNotice(null);
    try {
      const res = await fetchWithTimeout(`${getPlatformApiPrefix()}/speech/local-tts-config`, {
        timeoutMs: 15_000,
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...authHeader() },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({})) as { status?: string; config?: LocalTtsConfig; error?: string };
      if (!res.ok || data.status !== 'ok') {
        setConfig(prev);
        setNotice(data.error ? `保存失败：${data.error}` : '保存失败');
        return;
      }
      if (data.config) setConfig({ ...DEFAULT_CFG, ...data.config });
    } catch (error) {
      setConfig(prev);
      setNotice(error instanceof Error ? `保存失败：${error.message}` : '保存失败');
    }
  }

  async function handleModelAction(id: string, method: 'POST' | 'DELETE'): Promise<void> {
    setBusyModel(id);
    setNotice(null);
    try {
      const suffix = method === 'POST' ? '/download' : '';
      const res = await fetchWithTimeout(
        `${getPlatformApiPrefix()}/speech/local-tts-models/${encodeURIComponent(id)}${suffix}`,
        {
          timeoutMs: method === 'POST' ? MODEL_DOWNLOAD_TIMEOUT_MS : 15_000,
          method,
          headers: authHeader(),
        },
      );
      const data = await res.json().catch(() => ({})) as { status?: string; message?: string };
      if (!res.ok || data.status !== 'ok') {
        setNotice(data.message || '本地朗读模型操作失败');
      } else {
        setNotice(method === 'POST' ? '下载完成，可直接切换为 Kokoro 朗读' : '已删除 Kokoro 朗读模型');
        await load();
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      setNotice(detail ? `本地朗读模型操作失败：${detail}` : '本地朗读模型操作失败');
    } finally {
      setBusyModel(null);
    }
  }

  async function handlePreview(): Promise<void> {
    setPreviewBusy(true);
    setNotice(null);
    try {
      if (audioRef.current) {
        try { audioRef.current.pause(); } catch { /* ignore */ }
      }
      if (urlRef.current) {
        try { URL.revokeObjectURL(urlRef.current); } catch { /* ignore */ }
      }
      const res = await fetchWithTimeout(`${getPlatformApiPrefix()}/speech/speak-local`, {
        timeoutMs: 30_000,
        method: 'POST',
        headers: { 'content-type': 'application/json', ...authHeader() },
        body: JSON.stringify({
          text: '你好，现在这个音色和语速听起来怎么样？',
          sid: config.speakerId,
          speed: config.speed,
          voice: config.systemVoice,
          deepseekVoice: config.deepseekVoice || 'stella',
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { message?: string };
        setNotice(err.message || '试听失败');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      const audio = new Audio(url);
      // DeepSeek REST 接口无服务端语速参数；仅对云端返回音频启用本机保音高变速，避免本地引擎双重变速。
      if (res.headers?.get?.('X-Petri-Tts-Provider') === 'deepseek') {
        audio.preservesPitch = true;
        audio.playbackRate = Math.min(1.5, Math.max(0.7, config.speed));
      }
      audioRef.current = audio;
      await audio.play();
    } catch (error) {
      setNotice(error instanceof Error ? `试听失败：${error.message}` : '试听失败');
    } finally {
      setPreviewBusy(false);
    }
  }

  const kokoroModel = models.find((item) => item.id === config.modelId) || models[0];
  const kokoroReady = Boolean(kokoroModel?.installed);
  if (mode === 'none') return null;

  const effectiveEngine: 'system' | 'kokoro' | 'deepseek' = mode === 'deepseek'
    ? 'deepseek'
    : (mode === 'local' || mode === 'chain')
      ? (config.engine === 'deepseek' ? (kokoroReady ? 'kokoro' : 'system') : config.engine)
      : config.engine;

  return (
    <div className={styles.rows} data-testid="local-tts-section">
      {effectiveEngine === 'deepseek' ? (
        <div className={styles.row}>
          <div className={styles.rowMain}>
            <span className={styles.rowLabel}>TTS 声音</span>
            <span className={styles.rowDesc}>复用 DeepSeek API Key，按字计费</span>
          </div>
          <div className={styles.speechRowSide}>
            <select
              className={`petri-select ${styles.speechSelect ?? ''}`}
              data-testid="channel-speech-voice"
              value={config.deepseekVoice || 'stella'}
              onChange={(e) => {
                const nextVoice = e.target.value === 'tide' ? 'tide' : 'stella';
                void savePatch({ engine: 'deepseek', deepseekVoice: nextVoice });
                onSyncDeepseekVoice?.(nextVoice);
              }}
              aria-label="TTS 声音"
            >
              {deepseekVoices.map((item) => (
                <option key={item.id} value={String(item.id)}>{item.label}</option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.row}>
            <div className={styles.rowMain}>
              <span className={styles.rowLabel}>朗读引擎</span>
              <span className={styles.rowDesc}>
                {kokoroReady ? 'TTS 声音 · 离线即时切换' : 'TTS 声音 · Kokoro 需先下载'}
              </span>
            </div>
            <div className={styles.speechRowSide}>
              <select
                className={`petri-select ${styles.speechSelect ?? ''}`}
                data-testid="local-tts-engine"
                value={effectiveEngine}
                onChange={(e) => {
                  const engine = e.target.value === 'kokoro' ? 'kokoro' : 'system';
                  if (engine === 'kokoro' && !kokoroReady) {
                    setNotice('请先点击右侧「下载」获取 Kokoro 模型');
                    return;
                  }
                  void savePatch({ engine });
                }}
                aria-label="本地朗读引擎"
              >
                <option value="kokoro">Kokoro v1.1{kokoroReady ? '' : '（未下载）'}</option>
                <option value="system">macOS 系统朗读</option>
              </select>
              {kokoroModel && !kokoroModel.installed && (
                <button
                  type="button"
                  className="petri-btn petri-btn--ghost petri-btn--sm"
                  data-testid="local-tts-download-kokoro"
                  disabled={busyModel === kokoroModel.id}
                  onClick={() => void handleModelAction(kokoroModel.id, 'POST')}
                >
                  {busyModel === kokoroModel.id ? '下载中…' : '下载'}
                </button>
              )}
            </div>
          </div>

          <div className={styles.row}>
            <div className={styles.rowMain}>
              <span className={styles.rowLabel}>{effectiveEngine === 'kokoro' ? 'Kokoro 音色' : '系统音色'}</span>
            </div>
            <div className={styles.speechRowSide}>
              {effectiveEngine === 'kokoro' ? (
                <select
                  className={`petri-select ${styles.speechSelect ?? ''}`}
                  data-testid="local-tts-speaker"
                  value={String(config.speakerId)}
                  onChange={(e) => void savePatch({ speakerId: Number(e.target.value) })}
                  aria-label="Kokoro 音色"
                >
                  {kokoroSpeakers.map((spk) => (
                    <option key={spk.id} value={String(spk.id)}>{spk.label}</option>
                  ))}
                </select>
              ) : (
                <select
                  className={`petri-select ${styles.speechSelect ?? ''}`}
                  data-testid="local-tts-system-voice"
                  value={config.systemVoice}
                  onChange={(e) => void savePatch({ systemVoice: e.target.value })}
                  aria-label="系统音色"
                >
                  {systemVoices.map((item) => (
                    <option key={item.id} value={String(item.id)}>{item.label}</option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </>
      )}

      <div className={styles.row}>
        <div className={styles.rowMain}>
          <span className={styles.rowLabel}>朗读语速（{config.speed.toFixed(2)}×）</span>
          {effectiveEngine === 'deepseek' && (
            <span className={styles.rowDesc}>本机保音高变速</span>
          )}
        </div>
        <div className={styles.speechRowSide}>
          <input
            type="range"
            className={styles.speechSpeed}
            min={0.7}
            max={1.5}
            step={0.05}
            value={config.speed}
            data-testid="local-tts-speed"
            aria-label="朗读语速"
            onChange={(e) => void savePatch({ speed: Number(e.target.value) })}
          />
          <button
            type="button"
            className="petri-btn petri-btn--ghost petri-btn--sm"
            data-testid="local-tts-preview"
            disabled={previewBusy}
            onClick={() => void handlePreview()}
          >
            {previewBusy ? '生成中…' : '试听'}
          </button>
        </div>
      </div>

      {effectiveEngine !== 'deepseek' && kokoroModel?.installed && (
        <details className="petri-settings-advanced-details" data-testid="local-tts-model-fold">
          <summary>朗读模型管理（Kokoro v1.1 · 已下载）</summary>
          <div className={styles.speechFoldBody}>
            <div className={styles.row} data-testid={`local-tts-model-${kokoroModel.id}`}>
              <div className={styles.rowMain}>
                <span className={styles.rowLabel}>{kokoroModel.label}</span>
                <span className={styles.rowDesc}>{effectiveEngine === 'kokoro' ? '使用中' : '已下载'}</span>
              </div>
              <div className={styles.speechRowSide}>
                <button
                  type="button"
                  className="petri-btn petri-btn--ghost petri-btn--sm"
                  data-testid="local-tts-use-kokoro"
                  disabled={effectiveEngine === 'kokoro' || busyModel === kokoroModel.id}
                  onClick={() => void savePatch({ engine: 'kokoro', modelId: kokoroModel.id })}
                >
                  {effectiveEngine === 'kokoro' ? '使用中' : '设为使用中'}
                </button>
                <button
                  type="button"
                  className="petri-btn petri-btn--ghost petri-btn--sm"
                  data-testid="local-tts-delete-kokoro"
                  disabled={busyModel === kokoroModel.id}
                  onClick={() => void handleModelAction(kokoroModel.id, 'DELETE')}
                >
                  删除
                </button>
              </div>
            </div>
          </div>
        </details>
      )}

      {notice && <p className="petri-field__hint" role="alert">{notice}</p>}
    </div>
  );
}
