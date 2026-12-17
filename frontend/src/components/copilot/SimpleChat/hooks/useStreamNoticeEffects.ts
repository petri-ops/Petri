// 流式结束相关副作用：失焦任务完成桌面通知 + steer 状态 4s 消退。
// 自 SimpleChat.tsx 原样平移（调用点原位保持 hook 顺序，零行为变化）。
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';

export function useStreamNoticeEffects({
  streaming,
  steerNotice,
  setSteerNotice,
}: {
  streaming: boolean;
  steerNotice: string | null;
  setSteerNotice: Dispatch<SetStateAction<string | null>>;
}): void {
  // BLOCK-178 P2 — 失焦任务完成桌面通知（实验特性开关 petri:notify-on-done，默认开）。
  // 仅 streaming true→false 边沿 + 窗口失焦时触发；通知点击回窗。
  const prevStreamingRef = useRef(false);
  useEffect(() => {
    const was = prevStreamingRef.current;
    prevStreamingRef.current = streaming;
    if (!was || streaming) return;
    try {
      if (typeof document !== 'undefined' && !document.hidden) return;
      if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
      if (window.localStorage.getItem('petri:notify-on-done') === '0') return;
      const notification = new Notification('Petri · 任务完成', { body: '当前任务已收尾——点击回到窗口查看结果' });
      notification.onclick = () => {
        try { window.focus(); notification.close(); } catch { /* 聚焦失败忽略 */ }
      };
    } catch { /* 通知面失败不阻塞主流程 */ }
  }, [streaming]);

  // BLOCK-171 CP-4 — steer 状态持续可见：state 移到 hook 后声明（effect 依赖
  // 可读 streaming）。流式期间不自动消退；run 结束 4s 后消退。
  useEffect(() => {
    if (!steerNotice) return undefined;
    if (streaming) return undefined;
    const t = window.setTimeout(() => setSteerNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [steerNotice, streaming, setSteerNotice]);
}
