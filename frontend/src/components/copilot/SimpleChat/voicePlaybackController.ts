/**
 * voicePlaybackController.ts — 实时语音第 1 步包 B：统一本地停播钩子（零依赖）。
 *
 * 严格隔离打断边界：stopVoicePlayback() 只切断当前前台语音播报（AudioBufferSourceNode /
 * <audio> / 本地 TTS 播放器），**绝不**取消或影响正在运行的后台 Agent / 进程任务。
 * 单个 stopper 抛错不阻断其它 stopper 停播。
 */

export type PlaybackStopper = () => void;

const stoppers = new Set<PlaybackStopper>();

export function registerPlaybackStopper(stopper: PlaybackStopper): () => void {
  stoppers.add(stopper);
  return () => {
    stoppers.delete(stopper);
  };
}

export function isVoicePlaybackActive(): boolean {
  return stoppers.size > 0;
}

export function stopVoicePlayback(): number {
  const snapshot = [...stoppers];
  stoppers.clear();
  let stopped = 0;
  for (const fn of snapshot) {
    try {
      fn();
      stopped += 1;
    } catch {
      // 隔离单个播放源异常，确保其余播报源继续停播。
    }
  }
  return stopped;
}
