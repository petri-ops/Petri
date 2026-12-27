import { useCallback, useEffect, useState } from 'react';
import { getPlatformApiPrefix, getToken } from '@/lib/authClient';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout'; // W9-04
import styles from './SettingsQuickwins.module.css';
import { LocalTtsPreferenceBlock } from './LocalTtsPreferenceBlock';

/**
 * ChannelPreferencePanel — item 40「语音」独立分区（v2 视觉稿，主人「过，开工」）。
 *
 * 从 models 的能力渠道折叠块迁出，作为 `?section=speech` 独立页常驻呈现（无外层折叠）。
 * 页内只留四块：语音渠道 / ASR 语言 / 本地模型（SenseVoice + Whisper）/ TTS 声音。
 * 旧检索后端与扫描识别两块 UI 已按主人裁决删除；其 REST 面与后端默认值原样保留
 *（功能零删除、零默认值变更），本页只承载语音设置。
 * Vision/Embedding 角色绑定仍留 models（知识库/记忆硬依赖，不随迁）。
 */
interface SpeechEffective {
  enabled: boolean;
  provider: string;
  provider_chain?: string[];
  local_model?: { modelId: string; language: string };
  ttsVoice: string;
  ttsFormat: string;
  filterMarkdown: boolean;
  timeoutMs: number;
}

interface LocalAsrModel {
  id: string;
  label: string;
  installed: boolean;
  language: string;
  sha256?: string | null;
}

// BLOCK-519 阶段二 — whisper 并列模型（与 SenseVoice 同形，二选一下载）
interface WhisperAsrModel {
  id: string;
  label: string;
  installed: boolean;
  language: string;
  bytes?: number;
  sha256?: string | null;
}

const LOCAL_MODEL_ID = 'sensevoice-small-int8-2024-07-17';
const MODEL_DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const LOCAL_LANGUAGES = [
  { value: 'auto', label: '自动检测（SenseVoice 原生多语）' },
  { value: 'zh', label: '中文' },
  { value: 'en', label: '英语' },
  { value: 'ja', label: '日语' },
  { value: 'ko', label: '韩语' },
  { value: 'yue', label: '粤语' },
];

const EMPTY_SPEECH: SpeechEffective = {
  enabled: false, provider: 'none', provider_chain: ['local', 'deepseek'],
  local_model: { modelId: LOCAL_MODEL_ID, language: 'auto' },
  ttsVoice: 'stella', ttsFormat: 'wav', filterMarkdown: true, timeoutMs: 60000,
};

function authHeader(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function ChannelPreferencePanel(): React.ReactElement {
  const [speech, setSpeech] = useState<SpeechEffective>({ ...EMPTY_SPEECH });
  const [localModels, setLocalModels] = useState<LocalAsrModel[]>([]);
  const [whisperModels, setWhisperModels] = useState<WhisperAsrModel[]>([]);
  const [busyModel, setBusyModel] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadModels = useCallback(async () => {
    const [res, wRes] = await Promise.all([
      fetchWithTimeout(`${getPlatformApiPrefix()}/speech/local-models`, { timeoutMs: 15_000, headers: authHeader() }),
      fetchWithTimeout(`${getPlatformApiPrefix()}/speech/whisper-models`, { timeoutMs: 15_000, headers: authHeader() }),
    ]);
    const data = await res.json().catch(() => ({})) as { status?: string; models?: LocalAsrModel[] };
    const wData = await wRes.json().catch(() => ({})) as { status?: string; models?: WhisperAsrModel[] };
    if (res.ok && data.status === 'ok' && Array.isArray(data.models)) setLocalModels(data.models);
    if (wRes.ok && wData.status === 'ok' && Array.isArray(wData.models)) setWhisperModels(wData.models);
  }, []);

  const load = useCallback(async () => {
    try {
      const [speechRes, modelRes, wRes] = await Promise.all([
        fetchWithTimeout(`${getPlatformApiPrefix()}/speech-access`, { timeoutMs: 15_000, headers: authHeader() }),
        fetchWithTimeout(`${getPlatformApiPrefix()}/speech/local-models`, { timeoutMs: 15_000, headers: authHeader() }),
        fetchWithTimeout(`${getPlatformApiPrefix()}/speech/whisper-models`, { timeoutMs: 15_000, headers: authHeader() }),
      ]);
      const speechData = await speechRes.json().catch(() => ({})) as { speechAccess?: { effective?: SpeechEffective } };
      const modelData = await modelRes.json().catch(() => ({})) as { status?: string; models?: LocalAsrModel[] };
      if (speechData.speechAccess?.effective) setSpeech({ ...EMPTY_SPEECH, ...speechData.speechAccess.effective });
      const wData = await wRes.json().catch(() => ({})) as { status?: string; models?: WhisperAsrModel[] };
      if (modelRes.ok && modelData.status === 'ok' && Array.isArray(modelData.models)) setLocalModels(modelData.models);
      if (wRes.ok && wData.status === 'ok' && Array.isArray(wData.models)) setWhisperModels(wData.models);
    } catch {
      setNotice('加载失败');
    }
  }, []);

  // 独立页进页即加载（无外层折叠开关，mount 时拉一次真实配置）
  useEffect(() => { void Promise.resolve().then(() => load()); }, [load]);

  async function put(path: string, body: Record<string, unknown>): Promise<boolean> {
    try {
      const response = await fetchWithTimeout(`${getPlatformApiPrefix()}${path}`, { timeoutMs: 15_000,
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...authHeader() },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({})) as { status?: string; diagnostics?: Array<{ message?: string }> };
      if (!response.ok || data.status !== 'ok') {
        const detail = data.diagnostics?.map((d) => d.message).filter(Boolean).join('；');
        setNotice(`保存失败${detail ? `：${detail}` : ''}`);
        return false;
      }
      setNotice(null);
      return true;
    } catch {
      setNotice('保存失败');
      return false;
    }
  }

  async function handleSpeechVoice(next: string) {
    const prev = speech;
    setSpeech({ ...speech, ttsVoice: next });
    const ok = await put('/speech-access', { ttsVoice: next });
    if (!ok) setSpeech(prev);
  }

  async function handleSpeechProvider(next: string) {
    const prev = speech;
    const enabled = next !== 'none';
    setSpeech({ ...speech, enabled, provider: next });
    const ok = await put('/speech-access', enabled ? { enabled: true, provider: next } : { enabled: false });
    if (!ok) {
      setSpeech(prev);
      return;
    }
    if (next === 'deepseek' || next === 'local' || next === 'chain') {
      void fetchWithTimeout(`${getPlatformApiPrefix()}/speech/local-tts-config`, {
        timeoutMs: 15_000,
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...authHeader() },
        body: JSON.stringify({ engine: next === 'deepseek' ? 'deepseek' : 'kokoro' }),
      }).catch(() => {});
    }
  }

  async function handleLanguage(next: string) {
    const prev = speech;
    const localModel = { modelId: speech.local_model?.modelId || LOCAL_MODEL_ID, language: next };
    setSpeech({ ...speech, local_model: localModel });
    const ok = await put('/speech-access', { local_model: localModel });
    if (!ok) setSpeech(prev);
  }

  async function handleModelUse(id: string) {
    const localModel = { modelId: id, language: speech.local_model?.language || 'auto' };
    const prev = speech;
    setSpeech({ ...speech, local_model: localModel });
    const ok = await put('/speech-access', { local_model: localModel });
    if (!ok) setSpeech(prev);
  }

  // BLOCK-519 阶段二 — whisper 模型下载/删除（独立 REST 面，与 SenseVoice 并存）
  async function handleWhisperAction(id: string, method: 'POST' | 'DELETE') {
    setBusyModel(id);
    setNotice(null);
    try {
      const response = await fetchWithTimeout(`${getPlatformApiPrefix()}/speech/whisper-models/${encodeURIComponent(id)}${method === 'POST' ? '/download' : ''}`, {
        timeoutMs: method === 'POST' ? MODEL_DOWNLOAD_TIMEOUT_MS : 15_000,
        method,
        headers: authHeader(),
      });
      const data = await response.json().catch(() => ({})) as { status?: string; message?: string };
      if (!response.ok || data.status !== 'ok') {
        setNotice(data.message || 'whisper 模型操作失败');
      } else {
        setNotice(method === 'POST' ? '下载完成（以落盘状态为准）' : '已删除 whisper 模型');
        await loadModels();
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      setNotice(detail ? `whisper 模型操作失败：${detail}` : 'whisper 模型操作失败');
    } finally {
      setBusyModel(null);
    }
  }

  async function handleModelAction(id: string, method: 'POST' | 'DELETE') {
    setBusyModel(id);
    setNotice(null);
    try {
      const response = await fetchWithTimeout(`${getPlatformApiPrefix()}/speech/local-models/${encodeURIComponent(id)}${method === 'POST' ? '/download' : ''}`, {
        timeoutMs: method === 'POST' ? MODEL_DOWNLOAD_TIMEOUT_MS : 15_000,
        method,
        headers: authHeader(),
      });
      const data = await response.json().catch(() => ({})) as { status?: string; message?: string };
      if (!response.ok || data.status !== 'ok') {
        setNotice(data.message || '本地模型操作失败');
      } else {
        setNotice(method === 'POST' ? '下载完成（以落盘状态为准）' : '已删除本地模型');
        await loadModels();
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      setNotice(detail ? `本地模型操作失败：${detail}` : '本地模型操作失败');
    } finally {
      setBusyModel(null);
    }
  }

  return (
    <div className={`${styles.section ?? ''} petri-settings-section petri-settings-section--soft`} data-testid="channel-panel">
      <div className="petri-settings-section__heading">
        <h3>语音输入与播报</h3>
      </div>
      <div className="petri-settings-group">
      <div className={styles.rows}>
        <div className={styles.row}>
          <div className={styles.rowMain}>
            <span className={styles.rowLabel}>语音模式</span>
            <span className={styles.rowDesc}>同步用于对话朗读与语音工具</span>
          </div>
          <div className={styles.speechRowSide}>
            <select
              className={`petri-select ${styles.speechSelect ?? ''}`}
              data-testid="channel-speech-provider"
              value={speech.enabled ? speech.provider : 'none'}
              onChange={(e) => void handleSpeechProvider(e.target.value)}
              aria-label="语音渠道"
            >
              <option value="local">本地离线</option>
              <option value="deepseek">云端 DeepSeek</option>
              <option value="chain">本地优先 → 云端回退</option>
              <option value="none">未开启</option>
            </select>
          </div>
        </div>

        <LocalTtsPreferenceBlock
          mode={speech.enabled ? speech.provider : 'none'}
          onSyncDeepseekVoice={(voice) => void handleSpeechVoice(voice)}
        />

        {speech.enabled && speech.provider !== 'deepseek' && (
          <>
            <div className={styles.row}>
              <div className={styles.rowMain}>
                <span className={styles.rowLabel}>ASR 语言</span>
              </div>
              <div className={styles.speechRowSide}>
                <select
                  className={`petri-select ${styles.speechSelect ?? ''}`}
                  data-testid="channel-speech-language"
                  value={speech.local_model?.language || 'auto'}
                  onChange={(e) => void handleLanguage(e.target.value)}
                  aria-label="ASR 语言"
                >
                  {LOCAL_LANGUAGES.map((lang) => (
                    <option key={lang.value} value={lang.value}>{lang.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <details className="petri-settings-advanced-details" data-testid="speech-asr-models-fold">
              <summary>本地模型（SenseVoice · Whisper）</summary>
              <div className={styles.speechFoldBody}>
                <div className={styles.rows} data-testid="channel-local-models">
                  {localModels.length === 0 && <p className="petri-field__hint">暂无可管理的本地模型。</p>}
                  {localModels.map((model) => (
                    <div key={model.id} className={styles.row} data-testid={`local-model-row-${model.id}`}>
                      <div className={styles.rowMain}>
                        <span className={styles.rowLabel}>{model.label}</span>
                        <span className={styles.rowDesc}>{model.installed ? (speech.local_model?.modelId === model.id ? '使用中' : '已下载') : '未下载'}</span>
                      </div>
                      <div className={styles.speechRowSide}>
                        {model.installed ? (
                          <>
                            <button
                              type="button"
                              className="petri-btn petri-btn--ghost petri-btn--sm"
                              data-testid={`local-model-use-${model.id}`}
                              disabled={speech.local_model?.modelId === model.id || busyModel === model.id}
                              onClick={() => void handleModelUse(model.id)}
                            >
                              {speech.local_model?.modelId === model.id ? '使用中' : '设为使用中'}
                            </button>
                            <button
                              type="button"
                              className="petri-btn petri-btn--ghost petri-btn--sm"
                              data-testid={`local-model-delete-${model.id}`}
                              disabled={busyModel === model.id}
                              onClick={() => void handleModelAction(model.id, 'DELETE')}
                            >
                              删除
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="petri-btn petri-btn--ghost petri-btn--sm"
                            data-testid={`local-model-download-${model.id}`}
                            disabled={busyModel === model.id}
                            onClick={() => void handleModelAction(model.id, 'POST')}
                          >
                            {busyModel === model.id ? '下载中…' : '下载'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className={styles.rows} data-testid="channel-whisper-models">
                  {whisperModels.length === 0 && <p className="petri-field__hint">暂无可下载的 Whisper 模型。</p>}
                  {whisperModels.map((model) => (
                    <div key={model.id} className={styles.row} data-testid={`whisper-model-row-${model.id}`}>
                      <div className={styles.rowMain}>
                        <span className={styles.rowLabel}>{model.label}</span>
                        <span className={styles.rowDesc}>{model.installed ? (speech.local_model?.modelId === model.id ? '使用中' : '已下载') : '未下载'}</span>
                      </div>
                      <div className={styles.speechRowSide}>
                        {model.installed ? (
                          <>
                            <button
                              type="button"
                              className="petri-btn petri-btn--ghost petri-btn--sm"
                              data-testid={`whisper-model-use-${model.id}`}
                              disabled={speech.local_model?.modelId === model.id || busyModel === model.id}
                              onClick={() => void handleModelUse(model.id)}
                            >
                              {speech.local_model?.modelId === model.id ? '使用中' : '设为使用中'}
                            </button>
                            <button
                              type="button"
                              className="petri-btn petri-btn--ghost petri-btn--sm"
                              data-testid={`whisper-model-delete-${model.id}`}
                              disabled={busyModel === model.id}
                              onClick={() => void handleWhisperAction(model.id, 'DELETE')}
                            >
                              删除
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="petri-btn petri-btn--ghost petri-btn--sm"
                            data-testid={`whisper-model-download-${model.id}`}
                            disabled={busyModel === model.id}
                            onClick={() => void handleWhisperAction(model.id, 'POST')}
                          >
                            {busyModel === model.id ? '下载中…' : '下载'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="petri-field__hint">
                  与 SenseVoice 同为本地识别引擎，按需二选一下载；未下载前不会标为使用中。
                </p>
              </div>
            </details>
          </>
        )}

        {notice && <p className="petri-field__hint" role="alert">{notice}</p>}
      </div>
      </div>
    </div>
  );
}
