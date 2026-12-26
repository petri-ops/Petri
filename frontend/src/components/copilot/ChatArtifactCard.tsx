import React from 'react';
import { Icon } from '@/components/icons/Icon';
import { ImagePreviewModal } from './SimpleChat/ImagePreviewModal';
import { formatToolDuration } from './toolActivity';
import styles from './ChatArtifact.module.css';
import { HtmlViewer } from '@/components/viewers/HtmlViewer';
// BLOCK-511 S4.2 — 3D 场景改走懒加载（同 Model3DSurface:46 的 lazy 包装），首屏不静态引入 three
const Model3DScene = React.lazy(() =>
  import('@/components/work-surface/Model3DScene').then((m) => ({ default: m.Model3DScene }))
);
import { getApiPrefix } from '@/lib/env';
import { getToken } from '@/lib/authClient';
import { workspaceFileUrlFor } from '@/lib/previewFileUtils';
import { dispatchPetriEvent, petriEvents } from '@/lib/events';
import {
  copyGeneratedImage,
  downloadGeneratedArtifact,
  openGeneratedArtifact,
  showGeneratedArtifactFolder,
} from '@/lib/generatedArtifactActions';

/**
 * ChatArtifactCard — BLOCK-322 产品洞察（用户 2026-10-30）：聊天时间线是一等交互面。
 *
 * 通用产物展示层——任何工具结果有 artifacts 的都在聊天内渲染为交互卡：
 *   - .glb/.gltf → 内嵌可旋转 3D 预览（Model3DScene 复用）
 *   - .png/.jpg  → 内嵌渲染图（可点击放大）
 *   - 其他       → 下载链接 + 文件图标
 * 数据源：/api/tools/status/:jobId → result.artifacts（含 url/path/sha256）。
 * 不是 3D 专用补丁——是所有产出工具的通用展示能力。
 */

export interface ChatArtifact {
  name: string;
  filename?: string;
  durationMs?: number;
  path?: string;
  url?: string;
  sha256?: string;
  /** item 83 — 生成产物描述符元信息（落盘真值，展示不替代） */
  mime?: string;
  source?: {
    provider?: string;
    model?: string;
    taskId?: string;
    prompt?: string;
    seed?: number | null;
    mode?: string;
    status?: string;
  };
}

interface ChatArtifactCardProps {
  toolJobId: string;
  /** 惰性：仅在展开时才拉取 /tools/status */
  expanded: boolean;
  projectId?: string | null;
  /** UI-713 — 聊天主链默认轻量摘要；详情点击后才展开产物明细。 */
  lightweight?: boolean;
  /** item 83 — 工具活动耗时（来自 toolActivity.durationMs），缺值不展示 */
  durationMs?: number | null;
  /** item 83 补：generate.* 活动无 toolJobId，直接传 resultData 归一化的产物 */
  artifacts?: ChatArtifact[] | null;
  onMediaSize?: (kind: 'image' | 'video', width: number, height: number) => void;
}

/** item 83 补：agent 工具 generate.* 的 resultData 是 artifact 描述符（单/数组），
 *  没有 tool_job，故不能直接走 /tools/status；在此归一化为卡片产物（只接受控读面 URL）。 */
export function generatedArtifactsFromResult(resultData: unknown): ChatArtifact[] | null {
  if (!resultData || typeof resultData !== 'object') return null;
  const items = Array.isArray(resultData) ? resultData : [resultData];
  const artifacts: ChatArtifact[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const d = raw as Record<string, unknown>;
    // item83 第二轮：产物主路径是当前项目工作区读面；/api/generated/ 仅留历史兼容。
    if (typeof d.path !== 'string' || typeof d.url !== 'string'
        || !(d.url.startsWith('/api/generated/') || d.url.startsWith('/api/workspaces/'))) continue;
    artifacts.push({
      name: d.path.split(/[\\/]/).pop() || 'artifact',
      path: d.path,
      url: d.url,
      sha256: typeof d.sha256 === 'string' ? d.sha256 : undefined,
      mime: typeof d.mime === 'string' ? d.mime : undefined,
      source: d.source && typeof d.source === 'object' ? d.source : undefined,
    });
  }
  return artifacts.length ? artifacts : null;
}

function generatedApiUrl(artifact: ChatArtifact): string {
  return typeof artifact.url === 'string' && artifact.url.startsWith('/api/')
    ? `${getApiPrefix()}${artifact.url.slice(4)}`
    : '';
}

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp']);
const MODEL_3D_EXTENSIONS = new Set(['.glb', '.gltf']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov']);
const HTML_EXTENSIONS = new Set(['.html', '.htm']);

// item 83 UX：默认缩略上限（320–400 区间）；缩放档位只记本次会话（模块内、有界），不落盘。
const IMAGE_THUMB_MAX_HEIGHT = 360;

const ZOOM_LEVELS = [0.75, 1, 1.5, 2];
const zoomPreferences = new Map<string, number>();
function zoomKeyFor(projectId: string, artifact: ChatArtifact): string {
  return `${projectId}:${artifact.url || artifact.path || artifact.name}`;
}
function zoomIndexFor(key: string): number {
  return zoomPreferences.get(key) ?? 1;
}
function rememberZoom(key: string, index: number): void {
  zoomPreferences.set(key, index);
  if (zoomPreferences.size > 64) {
    const oldest = zoomPreferences.keys().next().value;
    if (oldest !== undefined) zoomPreferences.delete(oldest);
  }
}

function ext(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

export function artifactKind(artifact: ChatArtifact) {
  const extension = ext(artifact.name || artifact.filename || '');
  if (IMAGE_EXTENSIONS.has(extension)) return 'image';
  if (VIDEO_EXTENSIONS.has(extension)) return 'video';
  if (MODEL_3D_EXTENSIONS.has(extension)) return 'model';
  if (HTML_EXTENSIONS.has(extension)) return 'html';
  return 'file';
}

function ArtifactDetails({ artifacts, durationMs }: { artifacts: ChatArtifact[]; durationMs?: number | null }) {
  const first = artifacts[0];
  const kind = artifactKind(first);
  const media = artifacts.length === 1 && (kind === 'image' || kind === 'video');
  const elapsed = formatToolDuration(durationMs ?? undefined);
  if (!media && !elapsed && !artifacts.some(item => item.source)) return null;
  return (
    <details className={styles.meta} data-testid="chat-artifact-meta">
      <summary>
        <Icon name={media ? kind === 'image' ? 'image' : 'play' : 'info'} size={15} />
        {media ? kind === 'image' ? '图片' : '视频' : '产物详情'}
        {elapsed && <span>生成耗时 {elapsed}</span>}
        <Icon name="chevron-right" size={13} />
      </summary>
      {artifacts.map(({ name, source }, index) => (
        <dl key={`${name}:${index}`}>
          <dt>文件</dt><dd>{name}</dd>
          {source?.provider && <><dt>来源</dt><dd>{source.provider}</dd></>}
          {source?.model && <><dt>模型</dt><dd>{source.model}</dd></>}
          {source?.taskId && <><dt>任务</dt><dd>{source.taskId}</dd></>}
        </dl>
      ))}
    </details>
  );
}

interface ChatArtifactPayload {
  ok: boolean;
  artifacts: ChatArtifact[];
  /** 导出 run 目录（工作区相对路径）；用于定位本次导出的 scene.json 快照。 */
  outDir: string;
}

const artifactCache = new Map<string, ChatArtifactPayload>();

async function fetchToolArtifacts(jobId: string): Promise<ChatArtifactPayload> {
  const cached = artifactCache.get(jobId);
  if (cached) return cached;
  const token = getToken();
  const response = await fetch(`${getApiPrefix()}/tools/status/${encodeURIComponent(jobId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(10_000),
  });
  const data: unknown = await response.json().catch(() => ({}));
  const record = data && typeof data === 'object' ? data as Record<string, unknown> : {};
  const result = record.result && typeof record.result === 'object'
    ? record.result as Record<string, unknown>
    : record;
  const payload: ChatArtifactPayload = {
    ok: response.ok === true,
    artifacts: Array.isArray(result.artifacts) ? result.artifacts as ChatArtifact[] : [],
    outDir: typeof result.outDir === 'string' ? result.outDir : '',
  };
  if (payload.ok) artifactCache.set(jobId, payload);
  return payload;
}

function sceneSnapshotPath(outDir: string, artifact: ChatArtifact): string {
  if (outDir) return `${outDir.replace(/\/+$/, '')}/scene.json`;
  const artifactPath = artifact.path || '';
  const slash = artifactPath.lastIndexOf('/');
  return slash >= 0 ? `${artifactPath.slice(0, slash)}/scene.json` : '';
}

export function ChatArtifactCard({ toolJobId, expanded, projectId, lightweight = false, durationMs, artifacts: directArtifacts, onMediaSize }: ChatArtifactCardProps): React.ReactElement | null {
  const [fetched, setArtifacts] = React.useState<ChatArtifact[] | null>(null);
  const artifacts = directArtifacts || fetched;
  const [failedMedia, setFailedMedia] = React.useState(new Set<string>());
  const markFailed = (url: string) => setFailedMedia(prev => new Set(prev).add(url));
  const [error, setError] = React.useState<string | null>(null);
  const [zoomedImage, setZoomedImage] = React.useState<string | null>(null);
  const [show3D, setShow3D] = React.useState(false);
  const [detailOpen, setDetailOpen] = React.useState(false);
  const [outDir, setOutDir] = React.useState('');

  React.useEffect(() => {
    // 直挂产物随当前消息更新，只有 job 需要另取状态。
    if (directArtifacts || !expanded || !toolJobId) return;
    let cancelled = false;
    fetchToolArtifacts(toolJobId).then((result) => {
      if (!cancelled) {
        if (result.ok) {
          setArtifacts(result.artifacts);
          setOutDir(result.outDir);
        } else {
          setError('tool_status_fetch_failed');
        }
      }
    }).catch(() => { if (!cancelled) setError('tool_status_fetch_failed'); });
    return () => { cancelled = true; };
  }, [expanded, toolJobId, directArtifacts]);

  // item 83 补：跨源 media 会被 Chromium 的 URL safety check 拒（见 csp-config.js:44-47），
  // 与 VideoResultViewer 同方案——fetch 字节后建 blob:（渲染进程自建，不回扩网络面）。
  const [videoBlobs, setVideoBlobs] = React.useState<Record<string, string>>({});
  const [activeImageIndex, setActiveImageIndex] = React.useState(0);
  const [, setZoomRevision] = React.useState(0);
  // 父级流式重绘会重建描述符，只有视频地址改变时才重取字节并释放旧 blob。
  const videoSources = JSON.stringify(artifacts?.filter(a => artifactKind(a) === 'video').map(generatedApiUrl) || []);
  React.useEffect(() => {
    if (!expanded || videoSources === '[]') return;
    let cancelled = false;
    const created: string[] = [];
    void (async () => {
      for (const apiUrl of JSON.parse(videoSources) as string[]) {
        if (!apiUrl) continue;
        try {
          const token = getToken();
          const response = await fetch(apiUrl, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
          if (!response.ok) continue;
          const buffer = await response.arrayBuffer();
          if (cancelled || buffer.byteLength > 64 * 1024 * 1024) continue;
          const blobUrl = URL.createObjectURL(
            new Blob([buffer], { type: response.headers.get('content-type') || 'video/mp4' }),
          );
          created.push(blobUrl);
          if (!cancelled) setVideoBlobs((prev) => ({ ...prev, [apiUrl]: blobUrl }));
        } catch { /* 读取失败保留原文件出口，不伪造可播 */ }
      }
    })();
    return () => { cancelled = true; for (const url of created) URL.revokeObjectURL(url); };
  }, [expanded, videoSources]);

  if (!expanded || (!toolJobId && !directArtifacts)) return null;
  if (error) return <div className={styles.notice}>产物信息获取失败</div>;
  if (artifacts === null) return <div className={styles.notice}>加载产物…</div>;
  if (artifacts.length === 0) return null;

  // 后端 artifacts.url 是 API 相对路径（/api/workspaces/…），渲染进程在 dev 下
  // 由 Vite(:3000) 承载，直接当 src 会打到 Vite 的 SPA 兜底；统一经 getApiPrefix
  // 拼成绝对地址（与工作区文件预览同一出口，不另立第二套 URL 规则）。
  const fileUrl = (artifact: ChatArtifact): string => {
    // item 83：generate.* 产物落在 dataDir，受控读面 URL 是唯一可展示地址；
    // 优先于 workspace path 分支，其余产物保持原逻辑（零回归）。
    const generated = generatedApiUrl(artifact);
    if (generated) return generated;
    if (artifact.path && projectId) return workspaceFileUrlFor(projectId, artifact.path);
    const url = artifact.url || '';
    if (!url) return '';
    if (/^(https?:|blob:|data:)/i.test(url)) return url;
    if (url.startsWith('/api/')) return `${getApiPrefix()}${url.slice(4)}`;
    return url;
  };
  const visibleArtifacts = artifacts.filter((artifact) => Boolean(fileUrl(artifact)));
  if (visibleArtifacts.length === 0) return null;

  if (lightweight && !detailOpen) {
    return (
      <div data-testid="chat-artifact-summary" className={styles.summary}>
        <Icon name="layers" size={15} />
        <span>
          {`已生成 ${visibleArtifacts.length} 个产物 · ${visibleArtifacts[0]?.name || '结果'}`}
        </span>
        <button
          type="button"
          data-testid="chat-artifact-open-detail"
          className={styles.action}
          onClick={() => setDetailOpen(true)}
        >
          查看结果详情
        </button>
      </div>
    );
  }

  const model3dArtifacts = visibleArtifacts.filter(a => artifactKind(a) === 'model');
  const imageArtifacts = visibleArtifacts.filter(a => artifactKind(a) === 'image');
  const videoArtifacts = visibleArtifacts.filter(a => artifactKind(a) === 'video');
  const htmlArtifacts = visibleArtifacts.filter(a => artifactKind(a) === 'html');
  const otherArtifacts = visibleArtifacts.filter(a => artifactKind(a) === 'file');

  return (
    <div data-testid="chat-artifact-card" className={styles.card}>
      <ArtifactDetails artifacts={visibleArtifacts} durationMs={durationMs} />
      {lightweight ? (
        <button type="button" data-testid="chat-artifact-close-detail" className={styles.action} onClick={() => setDetailOpen(false)}>
          收起结果详情
        </button>
      ) : null}
      {/* 3D 预览 */}
      {model3dArtifacts.length > 0 && (
        <div>
          <div className={styles.toolbar}>
            <span>3D 预览</span>
            <button type="button" className={styles.action}
              onClick={() => setShow3D((v) => !v)}
            >
              {show3D ? '收起' : '展开 3D 预览'}
            </button>
          </div>
          {show3D && model3dArtifacts.map((artifact) => (
            <div key={artifact.name} data-testid="chat-artifact-3d-preview" className={styles.scene}>
              <Model3DSceneWrapper url={fileUrl(artifact)} />
            </div>
          ))}
          {/* 产物落地动作：查看走结果面（artifact 级），工作台打开走本次导出的 scene.json 快照 */}
          {model3dArtifacts.map((artifact) => {
            const scenePath = sceneSnapshotPath(outDir, artifact);
            const canOpenWorkbench = Boolean(projectId && scenePath);
            return (
              <div
                key={`actions:${artifact.name || artifact.path || artifact.url}`}
                data-testid="chat-artifact-3d-actions"
                className={styles.toolbar}
              >
                <span>{artifact.name}</span>
                <button
                  type="button"
                  className={styles.action}
                  onClick={() => dispatchPetriEvent(petriEvents.projectOpenArtifact, {
                    jobId: toolJobId,
                    artifactName: artifact.name,
                    projectId: projectId || undefined,
                  })}
                >
                  在结果中查看
                </button>
                <button
                  type="button"
                  className={styles.action}
                  disabled={!canOpenWorkbench}
                  title={!projectId
                    ? '需要已打开的项目工作区'
                    : !scenePath
                      ? '找不到本次导出 run 的场景快照（scene.json）'
                      : `在右栏「3D 模型」打开本次导出的场景快照：${scenePath}`}
                  onClick={() => {
                    if (!projectId || !scenePath) return;
                    dispatchPetriEvent(petriEvents.model3dOpen, {
                      projectId,
                      scenePath,
                      jobId: toolJobId,
                      label: artifact.name,
                    });
                  }}
                >
                  在 3D 工作台打开
                </button>
                <a href={fileUrl(artifact)} download={artifact.name} className={styles.action}>
                  下载
                </a>
              </div>
            );
          })}
        </div>
      )}

      {videoArtifacts.map(artifact => {
        const url = fileUrl(artifact);
        const src = videoBlobs[generatedApiUrl(artifact)] || url;
        return (
          <div key={url} className={styles.media}>
            {failedMedia.has(src) ? <div className={styles.unavailable}>视频暂时无法播放</div> : (
              <video data-testid="chat-artifact-video" className={styles.video} controls preload="metadata"
                src={src} aria-label={artifact.name}
                onLoadedMetadata={({ currentTarget: video }) => onMediaSize?.('video', video.videoWidth, video.videoHeight)}
                onError={() => markFailed(src)} />
            )}
            <div className={styles.toolbar}>
              <span className={styles.filename} title={artifact.name}>{artifact.name}</span>
              <a data-testid="chat-artifact-video-download" href={url} download={artifact.name}
                className={styles.action} title={`下载视频 · ${artifact.name}`}>
                <Icon name="download" size={15} />下载视频
              </a>
            </div>
          </div>
        );
      })}

      {htmlArtifacts.map(artifact => (
        <div key={artifact.name} className={styles.media}>
          <HtmlViewer src={fileUrl(artifact)} title={artifact.name} sandbox="allow-scripts" testId="chat-artifact-html" />
          <a data-testid="chat-artifact-html-download" href={fileUrl(artifact)} download={artifact.name} className={styles.action}>
            <Icon name="download" size={15} />下载 HTML · {artifact.name}
          </a>
        </div>
      ))}

      {imageArtifacts.length > 0 && (() => {
        const safeIndex = Math.min(activeImageIndex, imageArtifacts.length - 1);
        const active = imageArtifacts.at(safeIndex)!;
        const url = fileUrl(active);
        const key = zoomKeyFor(projectId || '', active);
        const zoomIndex = zoomIndexFor(key);
        const scale = ZOOM_LEVELS.at(zoomIndex) ?? 1;
        const changeZoom = (delta: number) => {
          rememberZoom(key, Math.max(0, Math.min(ZOOM_LEVELS.length - 1, zoomIndex + delta)));
          setZoomRevision(v => v + 1);
        };
        const unavailable = failedMedia.has(url);
        return (
          <div className={styles.media}>
            {imageArtifacts.length > 1 && (
              <div data-testid="chat-artifact-tabs" className={styles.actions}>
                {imageArtifacts.map((artifact, index) => (
                  <button key={`tab:${artifact.name}`} type="button" data-testid="chat-artifact-tab"
                    aria-pressed={index === safeIndex} className={styles.action} onClick={() => setActiveImageIndex(index)}>
                    {`${index + 1}/${imageArtifacts.length}`}
                  </button>
                ))}
              </div>
            )}
            {unavailable ? <div className={styles.unavailable}>图片暂时无法显示</div> : (
              <div data-testid="chat-artifact-image-frame" className={styles.frame} style={{ display: 'flex', justifyContent: 'center' }}>
                <button className={styles.preview} type="button" onClick={() => setZoomedImage(url)}
                  aria-label={`查看原图 ${active.name}`} title="查看原图">
                  <img data-testid="chat-artifact-image" src={url} alt={active.name} loading="lazy"
                    style={{ maxHeight: Math.round(IMAGE_THUMB_MAX_HEIGHT * scale), transform: `scale(${scale})` }}
                    onLoad={({ currentTarget: img }) => onMediaSize?.('image', img.naturalWidth, img.naturalHeight)}
                    onError={() => markFailed(url)} />
                </button>
              </div>
            )}
            <div className={styles.toolbar}>
              <div className={styles.actions}>
                <button type="button" data-testid="chat-artifact-zoom-out" disabled={unavailable || zoomIndex === 0}
                  aria-label="缩小图片" title="缩小图片" onClick={() => changeZoom(-1)}><Icon name="minus" size={15} /></button>
                <button type="button" data-testid="chat-artifact-zoom-toggle" disabled={unavailable} title="查看原图"
                  onClick={() => setZoomedImage(prev => prev ? null : url)}>
                  <Icon name="expand" size={14} />{zoomedImage ? '还原' : '放大'}
                </button>
                <button type="button" data-testid="chat-artifact-zoom-in" disabled={unavailable || zoomIndex === ZOOM_LEVELS.length - 1}
                  aria-label="放大图片" title="放大图片" onClick={() => changeZoom(1)}><Icon name="plus" size={15} /></button>
              </div>
              <div className={styles.actions}>
                <button type="button" data-testid="chat-artifact-copy-image" title="复制图片" aria-label="复制图片" disabled={unavailable}
                  onClick={() => { void copyGeneratedImage('image', active.name); }}><Icon name="copy" size={15} /></button>
                <button type="button" data-testid="chat-artifact-export" title="另存为" aria-label="另存为"
                  onClick={() => { void downloadGeneratedArtifact(url, active.name); }}><Icon name="download" size={15} /></button>
                <button type="button" data-testid="chat-artifact-open-folder" title="打开所在文件夹" aria-label="打开所在文件夹"
                  disabled={!active.path} onClick={() => { void showGeneratedArtifactFolder(active.path || ''); }}><Icon name="folder" size={15} /></button>
                <button type="button" data-testid="chat-artifact-open-system" title="系统查看器打开" aria-label="系统查看器打开"
                  disabled={!active.path} onClick={() => { void openGeneratedArtifact(active.path || ''); }}><Icon name="arrow-up-right" size={16} /></button>
              </div>
            </div>
            {zoomedImage && (
              <div data-testid="chat-artifact-lightbox">
                <ImagePreviewModal attachment={{ id: url, name: active.name, previewUrl: zoomedImage, type: active.mime || '', size: 0 }}
                  onClose={() => setZoomedImage(null)} />
              </div>
            )}
          </div>
        );
      })()}

      {otherArtifacts.map(artifact => (
        <div key={artifact.name} className={styles.toolbar}>
          <span className={styles.filename} title={artifact.name}>{artifact.name}</span>
          <a href={fileUrl(artifact)} download={artifact.name} className={styles.action}>
            <Icon name="download" size={15} />下载
          </a>
        </div>
      ))}
    </div>
  );
}

function Model3DSceneWrapper({ url }: { url: string }) {
  return (
    <div style={{ height: 220 }}>
      <React.Suspense fallback={<div />}>
        <Model3DScene
          view={null}
          viewAngle="iso"
          modelUrl={url}
          modelFormat="glb"
        />
      </React.Suspense>
    </div>
  );
}
