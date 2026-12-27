import { useId, useState, useRef, useEffect } from 'react';
// UI-523 — 数字格式单一源（与 composer 计量条共用；K/M/B 阶梯与既有输出逐字一致）
import { formatTokens } from './formatCount';
import styles from './ContextBudgetBar.module.css';

/** UI-622 — 请求载荷的真实构成分类（全部可由后端逐项对账）。 */
interface TokenBreakdown {
  systemPrompt: number;
  /** 知识空间注入（系统提示词的子集，不重复计入 total） */
  knowledge: number;
  toolDefinitions: number;
  messages: number;
  toolResults: number;
  otherSystem: number;
  outputReserve: number;
  total?: number;
}

export interface TokenBudget {
  contextWindow: number;
  messagesTokensUsed: number;
  messagesKept: number;
  messagesDropped: number;
  pct: number;
  trimmed: boolean;
  /** BLOCK-69 — 知识空间自动召回注入块的估算 token（无注入为 0/缺省） */
  knowledgeTokens?: number;
  /** UI-622 — 构成分类（旧后端无此字段时回退汇总视图） */
  breakdown?: TokenBreakdown;
}

interface ContextBudgetButtonProps {
  budget: TokenBudget | null | undefined;
  /** Cached context window from the last active run — used in idle to show a meaningful ring. */
  activeContextWindow?: number;
  /** UI-831 — 把百分比读数并入同一按钮，避免状态栏数字不可点击 */
  showInlinePct?: boolean;
}

type BudgetTone = 'idle' | 'ok' | 'warn' | 'danger';
type BreakdownKey =
  | 'systemPrompt'
  | 'toolDefinitions'
  | 'messages'
  | 'toolResults'
  | 'otherSystem'
  | 'outputReserve';

function resolveTone(active: boolean, pct: number): BudgetTone {
  if (!active) return 'idle';
  if (pct < 60) return 'ok';
  if (pct < 80) return 'warn';
  return 'danger';
}

function ringStrokeToken(tone: BudgetTone): string {
  switch (tone) {
    case 'ok':
      return 'var(--petri-status-online)';
    case 'warn':
      return 'var(--petri-status-loading)';
    case 'danger':
      return 'var(--petri-status-error)';
    default:
      return 'var(--petri-text-muted)';
  }
}

function pctToneClass(tone: BudgetTone): string {
  switch (tone) {
    case 'ok':
      return styles.pctOk;
    case 'warn':
      return styles.pctWarn;
    case 'danger':
      return styles.pctDanger;
    default:
      return styles.pctIdle;
  }
}

function fillToneClass(tone: BudgetTone): string {
  switch (tone) {
    case 'ok':
      return styles.fillOk;
    case 'warn':
      return styles.fillWarn;
    case 'danger':
      return styles.fillDanger;
    default:
      return styles.fillIdle;
  }
}

function droppedToneClass(tone: BudgetTone): string {
  switch (tone) {
    case 'ok':
      return styles.rowDroppedOk;
    case 'warn':
      return styles.rowDroppedWarn;
    case 'danger':
      return styles.rowDroppedDanger;
    default:
      return '';
  }
}

function categoryClassFor(key: BreakdownKey): string {
  switch (key) {
    case 'systemPrompt':
      return styles.catSystemPrompt;
    case 'toolDefinitions':
      return styles.catToolDefinitions;
    case 'messages':
      return styles.catMessages;
    case 'toolResults':
      return styles.catToolResults;
    case 'otherSystem':
      return styles.catOtherSystem;
    case 'outputReserve':
      return styles.catOutputReserve;
  }
}

function breakdownValueFor(breakdown: TokenBreakdown, key: BreakdownKey): number {
  switch (key) {
    case 'systemPrompt':
      return breakdown.systemPrompt ?? 0;
    case 'toolDefinitions':
      return breakdown.toolDefinitions ?? 0;
    case 'messages':
      return breakdown.messages ?? 0;
    case 'toolResults':
      return breakdown.toolResults ?? 0;
    case 'otherSystem':
      return breakdown.otherSystem ?? 0;
    case 'outputReserve':
      return breakdown.outputReserve ?? 0;
  }
}

const RING_SIZE = 18;
const RING_STROKE = 2;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const BREAKDOWN_ROWS: ReadonlyArray<{ key: BreakdownKey; label: string }> = [
  { key: 'systemPrompt', label: '系统提示词' },
  { key: 'toolDefinitions', label: '工具定义' },
  { key: 'messages', label: '对话消息' },
  { key: 'toolResults', label: '工具结果' },
  { key: 'otherSystem', label: '其他系统内容' },
  { key: 'outputReserve', label: '输出预留' },
];

/** SVG ring — `pct` is 0–100, `stroke` is a semantic CSS custom property. */
function Ring({ pct, stroke }: { pct: number; stroke: string }) {
  const dashoffset = CIRCUMFERENCE * (1 - pct / 100);
  return (
    <svg width={RING_SIZE} height={RING_SIZE} className={styles.ringSvg} aria-hidden="true">
      <circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        stroke="var(--petri-border)"
        strokeWidth={RING_STROKE}
      />
      <circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        stroke={stroke}
        strokeWidth={RING_STROKE}
        strokeLinecap="round"
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={dashoffset}
        transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
        className={styles.ringProgress}
      />
    </svg>
  );
}

export function ContextBudgetButton({ budget, activeContextWindow, showInlinePct = false }: ContextBudgetButtonProps) {
  const [open, setOpen] = useState(false);
  const [lastBudget, setLastBudget] = useState<TokenBudget | null>(null);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLDivElement>(null);

  // 缓存最近一次 budget，待机时显示（渲染期派生调整，避免 effect 内同步 setState）
  if (budget && budget !== lastBudget) {
    setLastBudget(budget);
  }

  useEffect(() => {
    if (!open) return undefined;
    panel.current?.focus({ preventScroll: true });
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const displayBudget = budget ?? lastBudget;
  const hasData = Boolean(displayBudget);
  const isIdle = !budget;

  const pct = displayBudget?.pct ?? 0;
  const tone = resolveTone(hasData, pct);
  const contextWindow = displayBudget?.contextWindow ?? activeContextWindow ?? 0;
  const breakdown = displayBudget?.breakdown;
  const knowledgeTokens = breakdown?.knowledge ?? displayBudget?.knowledgeTokens ?? 0;
  const usedTokens = breakdown?.total ?? displayBudget?.messagesTokensUsed ?? 0;
  const freeTokens = contextWindow > 0 ? Math.max(0, contextWindow - usedTokens) : null;
  const denominator = contextWindow > 0 ? contextWindow : usedTokens;
  const pctOf = (value: number): number => (denominator > 0 ? Math.min(100, (value / denominator) * 100) : 0);

  return (
    <div
      ref={ref}
      className={styles.root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        className={`sc-context-budget-btn ${styles.trigger}${showInlinePct ? ` ${styles.triggerWithPct}` : ''}`}
        onClick={() => setOpen((v) => !v)}
        title="上下文用量（点击查看详情）"
        aria-label="上下文用量"
        ref={trigger}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Ring pct={hasData ? pct : 0} stroke={ringStrokeToken(tone)} />
        {showInlinePct && (
          <span className={styles.triggerPct} data-testid="context-budget-pct">
            {hasData ? pct : 0}%
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          ref={panel}
          tabIndex={-1}
          className={styles.popover}
          role="dialog"
          aria-label="上下文用量"
          aria-describedby={panelId + '-usage'}
        >
          <div className={styles.header}>
            <span className={styles.title}>上下文用量</span>
            <span id={panelId + '-usage'} className={`${styles.pctReadout} ${pctToneClass(tone)}`}>
              {hasData ? `${pct}%` : '待机'}
              {isIdle && lastBudget && <span className={styles.idleTag}> · 上次</span>}
            </span>
          </div>

          <div className={styles.meterTrack}>
            <div
              className={`${styles.meterFill} ${fillToneClass(tone)}`}
              style={{ width: hasData ? `${Math.min(pct, 100)}%` : '0%' }}
            />
          </div>

          <div className={styles.rows}>
            <div className={styles.row}>
              <span>已用 / 窗口</span>
              <span className={styles.rowMono}>
                {hasData ? `${formatTokens(usedTokens)} / ${contextWindow > 0 ? formatTokens(contextWindow) : '—'}` : '—'}
                {freeTokens !== null ? ` · 剩余 ${formatTokens(freeTokens)}` : ''}
              </span>
            </div>
            {!breakdown && (
              <div className={styles.row}>
                <span>消息 tokens</span>
                <span className={styles.rowMono}>
                  {hasData && displayBudget ? formatTokens(displayBudget.messagesTokensUsed) : '—'}
                </span>
              </div>
            )}
            {!breakdown && knowledgeTokens > 0 && (
              <div className={`${styles.row} ${styles.rowKnowledge}`}>
                <span>知识空间</span>
                <span className={styles.rowMono}>{formatTokens(knowledgeTokens)}</span>
              </div>
            )}
            {hasData && displayBudget ? (
              <>
                <div className={styles.row}>
                  <span>保留消息</span>
                  <span className={styles.rowMono}>{displayBudget.messagesKept} 条</span>
                </div>
                {displayBudget.messagesDropped > 0 && (
                  <div className={`${styles.row} ${droppedToneClass(tone)}`}>
                    <span>已压缩</span>
                    <span className={styles.rowMono}>{displayBudget.messagesDropped} 条</span>
                  </div>
                )}
              </>
            ) : (
              <div className={styles.row}>
                <span>状态</span>
                <span className={styles.rowMono}>待机</span>
              </div>
            )}
          </div>

          {breakdown && (
            <div className={styles.sectionDivider}>
              <div className={styles.sectionTitle}>构成（估算）</div>
              <div className={styles.stackTrack}>
                {BREAKDOWN_ROWS.map(({ key, label }) => {
                  const value = breakdownValueFor(breakdown, key);
                  const width = pctOf(value);
                  return value > 0 ? (
                    <div
                      key={key}
                      title={`${label} ${formatTokens(value)}`}
                      className={`${styles.stackSegment} ${categoryClassFor(key)}`}
                      style={{ width: `${width}%` }}
                    />
                  ) : null;
                })}
                {freeTokens !== null && freeTokens > 0 && (
                  <div
                    title={`剩余 ${formatTokens(freeTokens)}`}
                    className={styles.stackFree}
                    style={{ width: `${pctOf(freeTokens)}%` }}
                  />
                )}
              </div>
              <div className={styles.breakdownList}>
                {BREAKDOWN_ROWS.map(({ key, label }) => {
                  const value = breakdownValueFor(breakdown, key);
                  return (
                    <div key={key} className={styles.breakdownItem}>
                      <div className={styles.breakdownMain}>
                        <span className={`${styles.legendDot} ${categoryClassFor(key)}`} />
                        <span className={styles.breakdownLabel}>{label}</span>
                        <span className={styles.breakdownValue}>{formatTokens(value)}</span>
                        {contextWindow > 0 && (
                          <span className={styles.breakdownPct}>{pctOf(value).toFixed(1)}%</span>
                        )}
                      </div>
                      {key === 'systemPrompt' && knowledgeTokens > 0 && (
                        <div className={styles.knowledgeSub}>
                          其中知识空间 {formatTokens(knowledgeTokens)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {freeTokens !== null && (
                <div className={styles.freeRow}>
                  <span>剩余可用</span>
                  <span className={styles.rowMono}>{formatTokens(freeTokens)}</span>
                </div>
              )}
            </div>
          )}

          {contextWindow === 0 && (
            <div className={styles.hint}>模型上下文窗口未知，可在模型菜单点齿轮配置</div>
          )}
        </div>
      )}
    </div>
  );
}
