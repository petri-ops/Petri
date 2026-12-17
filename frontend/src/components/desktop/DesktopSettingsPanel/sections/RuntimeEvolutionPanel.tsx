// ============================================================
// SELF-EVOLVE-RUNTIME S5 — 控制面面板：当前运行时槽 / 候选切换 /
// 切换进度事件 / 回滚 / 最近自进化记录与审计证据。
// 只读状态 + 显式操作；样式复用全局 petri-settings-* 类。
// ============================================================

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { getBridge } from '@/lib/desktopBridge';

interface HotswapSlot {
  version: string;
  verified?: boolean;
  digest?: string;
}

interface HotswapStatus {
  ok: boolean;
  current?: { version?: string; previous?: string | null } | null;
  activeSlot?: { version: string; digest: string } | null;
  slots?: HotswapSlot[];
  switching?: boolean;
  lastSwitch?: { version?: string; previous?: string | null; at?: string; mode?: string } | null;
  lastError?: { code?: string; at?: string } | null;
  dualPort?: {
    activePort?: number;
    switching?: boolean;
    lastSwitch?: {
      version?: string;
      fromPort?: number;
      toPort?: number;
      oldDrained?: boolean;
      oldDrainTimedOut?: boolean;
      at?: string;
    } | null;
    lastError?: { code?: string; at?: string } | null;
  } | null;
}

interface EvolveRecord {
  version?: string;
  ok?: boolean;
  code?: string | null;
  at?: string;
  evidencePath?: string | null;
  rolledBack?: boolean;
}

interface EvolveStatus {
  ok: boolean;
  running?: boolean;
  lastRun?: EvolveRecord | null;
  history?: EvolveRecord[];
  evidenceDir?: string;
}

interface HotswapEvent {
  type?: string;
  version?: string;
  at?: string;
  code?: string;
  fromPort?: number;
  toPort?: number;
  pointerUnchanged?: boolean;
  evidencePath?: string;
}

function eventLabel(evt: HotswapEvent): string {
  const type = evt.type || 'event';
  const ver = evt.version ? ` v${evt.version}` : '';
  const extra =
    evt.code ? `（${evt.code}）` : evt.fromPort && evt.toPort ? `（:${evt.fromPort} → :${evt.toPort}）` : '';
  return `${type}${ver}${extra}`;
}

export function RuntimeEvolutionPanel(): React.ReactElement {
  const bridge = getBridge('hotswap');
  const [status, setStatus] = useState<HotswapStatus | null>(null);
  const [evolve, setEvolve] = useState<EvolveStatus | null>(null);
  const [events, setEvents] = useState<HotswapEvent[]>([]);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    if (!bridge) return;
    try {
      const next = await bridge.status();
      setStatus(next);
      if (typeof bridge.evolveStatus === 'function') {
        const ev = await bridge.evolveStatus();
        setEvolve(ev);
      }
    } catch (e) {
      setMessage(`状态读取失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }, [bridge]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 挂载即拉取主进程状态
    void refresh();
    if (!bridge || typeof bridge.onEvent !== 'function') return undefined;
    return bridge.onEvent((evt: HotswapEvent) => {
      setEvents((prev) => [evt, ...prev].slice(0, 20));
      if (evt && (evt.type === 'switched' || evt.type === 'rolled_back' || evt.type === 'old_drained' || evt.type === 'evolution_finished')) {
        void refresh();
      }
    });
  }, [bridge, refresh]);

  const activeVersion = status?.activeSlot?.version || status?.current?.version || null;
  const candidates = useMemo(
    () => (status?.slots || []).filter((s) => s.version !== activeVersion),
    [status, activeVersion],
  );
  const effectiveSelected = useMemo(() => {
    if (candidates.length === 0) return '';
    return candidates.some((c) => c.version === selected) ? selected : candidates[candidates.length - 1].version;
  }, [candidates, selected]);

  const handleSwitch = useCallback(async () => {
    if (!bridge || !effectiveSelected) return;
    setBusy(true);
    setMessage('');
    try {
      const res = await bridge.switch(effectiveSelected, { mode: 'dual-port', reason: 'settings-ui' });
      setMessage(
        res && res.ok
          ? `已切换到 v${effectiveSelected}`
          : `切换失败：${(res && (res.code || res.error)) || 'unknown'}`,
      );
    } catch (e) {
      setMessage(`切换失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
      await refresh();
    }
  }, [bridge, effectiveSelected, refresh]);

  const handleRollback = useCallback(async () => {
    if (!bridge) return;
    setBusy(true);
    setMessage('');
    try {
      const res = await bridge.rollback({});
      setMessage(res && res.ok ? `已回滚到 v${res.version}` : `回滚失败：${(res && (res.code || res.error)) || 'unknown'}`);
    } catch (e) {
      setMessage(`回滚失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
      await refresh();
    }
  }, [bridge, refresh]);

  if (!bridge) {
    return (
      <section className="petri-settings-section">
        <div className="petri-settings-section__heading">
          <h3>运行时与自进化</h3>
          <p>当前运行时槽、候选切换与自进化记录（仅桌面端可用）。</p>
        </div>
        <div className="petri-settings-content" data-testid="runtime-evolution-unavailable">
          <span className="petri-field__hint">当前环境未暴露运行时控制面。</span>
        </div>
      </section>
    );
  }

  const dual = status?.dualPort || null;
  const history = evolve?.history ? [...evolve.history].reverse() : [];
  const previous = status?.current?.previous || null;

  return (
    <section className="petri-settings-section" data-testid="runtime-evolution-panel">
      <div className="petri-settings-section__heading">
        <h3>运行时与自进化</h3>
        <p>查看当前运行时槽、切换候选、进度事件与最近自进化记录；切换/回滚需显式操作。</p>
      </div>
      <div className="petri-settings-content">
        <div className="petri-field">
          <div className="petri-field__head">
            <span className="petri-field__label">当前运行时槽</span>
          </div>
          <div className="petri-field__main">
            <span className="petri-field__text" data-testid="runtime-active-version">
              {activeVersion ? `v${activeVersion}` : '未激活（使用内置运行时）'}
            </span>
            {dual && typeof dual.activePort === 'number' ? (
              <span className="petri-field__hint" data-testid="runtime-active-port">
                活动端口 :{dual.activePort}
              </span>
            ) : null}
            {status?.switching || dual?.switching ? (
              <span className="petri-field__hint" data-testid="runtime-switching">
                切换进行中…
              </span>
            ) : null}
          </div>
          <p className="petri-field__hint">
            {status?.lastSwitch
              ? `最近切换：v${status.lastSwitch.version || '?'}（${status.lastSwitch.mode || 'idle'}，${status.lastSwitch.at || ''}）`
              : '尚无切换记录'}
            {status?.lastError ? ` · 最近错误：${status.lastError.code || 'unknown'}` : ''}
          </p>
        </div>

        <div className="petri-field">
          <div className="petri-field__head">
            <span className="petri-field__label">候选槽与操作</span>
          </div>
          <div className="petri-field__main">
            <select
              className="petri-input petri-input--sm"
              aria-label="候选运行时槽"
              data-testid="runtime-candidate-select"
              value={effectiveSelected}
              onChange={(e) => setSelected(e.target.value)}
              disabled={busy || candidates.length === 0}
            >
              {candidates.length === 0 ? <option value="">无可用候选</option> : null}
              {candidates.map((s) => (
                <option key={s.version} value={s.version}>
                  v{s.version}
                  {s.verified === false ? '（未验证）' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="petri-btn petri-btn--primary petri-btn--sm"
              data-testid="runtime-switch-button"
              disabled={busy || !effectiveSelected || candidates.length === 0}
              onClick={() => void handleSwitch()}
            >
              双端口切换
            </button>
            <button
              type="button"
              className="petri-btn petri-btn--sm"
              data-testid="runtime-rollback-button"
              disabled={busy || !previous}
              onClick={() => void handleRollback()}
            >
              回滚{previous ? `到 v${previous}` : ''}
            </button>
          </div>
          {message ? (
            <p className="petri-field__hint" data-testid="runtime-action-message">
              {message}
            </p>
          ) : null}
        </div>

        <div className="petri-field">
          <div className="petri-field__head">
            <span className="petri-field__label">切换进度事件</span>
          </div>
          <div className="petri-field__main">
            {events.length === 0 ? (
              <span className="petri-field__hint" data-testid="runtime-events-empty">
                暂无事件
              </span>
            ) : (
              <ul data-testid="runtime-events-list">
                {events.map((evt, idx) => (
                  <li key={`${evt.at || ''}-${evt.type || ''}-${idx}`}>
                    {eventLabel(evt)}
                    {evt.pointerUnchanged ? '（指针未变）' : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="petri-field">
          <div className="petri-field__head">
            <span className="petri-field__label">最近自进化记录</span>
          </div>
          <div className="petri-field__main">
            {history.length === 0 ? (
              <span className="petri-field__hint" data-testid="runtime-evolve-empty">
                暂无自进化记录
              </span>
            ) : (
              <ul data-testid="runtime-evolve-list">
                {history.map((rec, idx) => (
                  <li key={`${rec.at || ''}-${rec.version || ''}-${idx}`}>
                    v{rec.version || '?'} · {rec.ok ? '成功' : `失败${rec.code ? `（${rec.code}）` : ''}`}
                    {rec.rolledBack ? ' · 已自动回滚' : ''}
                    {rec.evidencePath ? ` · 证据 ${rec.evidencePath}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {evolve?.evidenceDir ? (
            <p className="petri-field__hint" data-testid="runtime-evolve-dir">
              证据目录：{evolve.evidenceDir}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
