'use strict';

/**
 * boot/event-loop-monitor.js — 事件循环阻塞监控（HOST-REMAINING-REFACTOR H2 从 server-main.js 抽出）。
 *
 * 行为与原文一致：1s tick 采样 lag → perfProbe.observeBlock(lag)；lag > 2000ms 告警；
 * timer unref 不保活进程。支持注入 now/setIntervalFn/requireProbe/perfProbe 以便特征化测试。
 */

function startEventLoopMonitor({
  logger,
  tickMs = 1000,
  blockThresholdMs = 2000,
  now = () => Date.now(),
  setIntervalFn = setInterval,
  requireProbe = () => require('../helpers/devtools/perf-probe'),
  perfProbe: injectedProbe = null,
} = {}) {
  const perfProbe = injectedProbe || requireProbe();
  perfProbe.enableProbe();
  let last = now();
  const t = setIntervalFn(() => {
    const current = now();
    const lag = current - last - tickMs;
    if (lag > 0) perfProbe.observeBlock(lag);
    if (lag > blockThresholdMs) {
      logger.warn(
        `[event-loop] ⚠ blocked ~${lag}ms (recovered at ${new Date(current).toISOString()})`
      );
    }
    last = current;
  }, tickMs);
  if (t && t.unref) t.unref();
  return t;
}

module.exports = { startEventLoopMonitor };
