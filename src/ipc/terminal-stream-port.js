'use strict';

/**
 * terminal-stream-port.js — 高频终端输出流 Electron MessagePort 直连微合并通道（M3-PERF-ISOLATION）。
 * - 握手经 terminal:attach-stream-port → webContents.postMessage(terminal:stream-port, meta, [port2])；
 * - 8ms / 32 KiB 微合并（相邻同 sessionId 片段拼接为单帧，大幅降低结构化克隆次数）；
 * - >64 KiB 载荷自动分片，每片带 seq 与 ackRequested 做轻量流控；
 * - exit 事件前支持 flushSession(sessionId)，保证末批 stdout 先于退出提示到达；
 * - 未附着端口时 sendData/sendDataByScope 返回 false，由调用方透明降级至既有 terminal:data。
 */

const CHANNELS = require('./channels');

const DEFAULT_FLUSH_INTERVAL_MS = 8;
const DEFAULT_IMMEDIATE_BYTES = 32_768;
const DEFAULT_MAX_CHUNK_BYTES = 65_536;
const DEFAULT_ACK_EVERY_FRAMES = 32;

function defaultCreateChannel() {
  const { MessageChannelMain } = require('electron');
  return new MessageChannelMain();
}

function isWebContentsAlive(wc) {
  if (!wc) return false;
  if (typeof wc.isDestroyed === 'function' && wc.isDestroyed()) return false;
  return typeof wc.postMessage === 'function';
}

/**
 * @param {{
 *   createChannel?: () => { port1: any, port2: any },
 *   flushIntervalMs?: number,
 *   immediateBytes?: number,
 *   maxChunkBytes?: number,
 *   ackEveryFrames?: number,
 * }} [options]
 */
function createTerminalStreamHub(options = {}) {
  const createChannel = typeof options.createChannel === 'function' ? options.createChannel : defaultCreateChannel;
  const flushIntervalMs = Number.isFinite(options.flushIntervalMs) ? options.flushIntervalMs : DEFAULT_FLUSH_INTERVAL_MS;
  const immediateBytes = Number.isFinite(options.immediateBytes) ? options.immediateBytes : DEFAULT_IMMEDIATE_BYTES;
  const maxChunkBytes = Number.isFinite(options.maxChunkBytes) && options.maxChunkBytes > 0
    ? options.maxChunkBytes
    : DEFAULT_MAX_CHUNK_BYTES;
  const ackEveryFrames = Number.isFinite(options.ackEveryFrames) && options.ackEveryFrames > 0
    ? options.ackEveryFrames
    : DEFAULT_ACK_EVERY_FRAMES;

  /** @type {Map<number, { key: number, port: any, scope: string, queue: Array<{ sessionId: string, data: string }>, queuedBytes: number, timer: NodeJS.Timeout | null, seq: number, lastAckSeq: number, framesSinceAck: number }>} */
  const byWcId = new Map();
  /** @type {Map<string, number>} */
  const scopeToWcId = new Map();
  let nextSyntheticId = 1;
  let nextPortId = 1;
  /** @type {WeakMap<object, number>} */
  const wcIds = new WeakMap();

  const stats = {
    portMessagesSent: 0,
    coalescedFrames: 0,
    chunkedFrames: 0,
    acksReceived: 0,
    ipcFallbacks: 0,
  };

  function resolveWcId(wc) {
    if (typeof wc.id === 'number') return wc.id;
    let id = wcIds.get(wc);
    if (!id) {
      id = -nextSyntheticId++;
      wcIds.set(wc, id);
    }
    return id;
  }

  function flushRecord(rec) {
    if (rec.timer) {
      clearTimeout(rec.timer);
      rec.timer = null;
    }
    if (rec.queue.length === 0) return;
    const frames = rec.queue.splice(0, rec.queue.length);
    rec.queuedBytes = 0;
    const seq = ++rec.seq;
    rec.framesSinceAck += frames.length;
    const ackRequested = rec.framesSinceAck >= ackEveryFrames;
    if (ackRequested) rec.framesSinceAck = 0;
    try {
      rec.port.postMessage({ type: 'batch', seq, frames, ackRequested });
      stats.portMessagesSent += 1;
    } catch {
      // 端口在关闭途中投递失败，清理记录以免后续反复报错
      detachById(rec.key);
    }
  }

  function detachById(key) {
    const rec = byWcId.get(key);
    if (!rec) return;
    byWcId.delete(key);
    if (scopeToWcId.get(rec.scope) === key) {
      scopeToWcId.delete(rec.scope);
    }
    if (rec.timer) {
      clearTimeout(rec.timer);
      rec.timer = null;
    }
    rec.queue.length = 0;
    rec.queuedBytes = 0;
    try {
      rec.port.close();
    } catch {
      // 端口已关闭时忽略
    }
  }

  function enqueueRecord(rec, sessionId, data) {
    const text = String(data || '');
    if (!text) return true;

    if (text.length > maxChunkBytes) {
      flushRecord(rec);
      for (let offset = 0; offset < text.length; offset += maxChunkBytes) {
        const slice = text.slice(offset, offset + maxChunkBytes);
        const seq = ++rec.seq;
        rec.framesSinceAck = 0;
        try {
          rec.port.postMessage({ type: 'data', seq, sessionId, data: slice, ackRequested: true });
          stats.portMessagesSent += 1;
          stats.chunkedFrames += 1;
        } catch {
          detachById(rec.key);
          return false;
        }
      }
      return true;
    }

    const tail = rec.queue[rec.queue.length - 1];
    if (tail && tail.sessionId === sessionId) {
      tail.data += text;
      stats.coalescedFrames += 1;
    } else {
      rec.queue.push({ sessionId, data: text });
    }
    rec.queuedBytes += text.length;

    if (rec.queuedBytes >= immediateBytes) {
      flushRecord(rec);
      return true;
    }
    if (!rec.timer) {
      rec.timer = setTimeout(() => {
        rec.timer = null;
        flushRecord(rec);
      }, flushIntervalMs);
      if (typeof rec.timer.unref === 'function') rec.timer.unref();
    }
    return true;
  }

  /**
   * 为可信渲染器 webContents 建立专用终端输出 MessagePort。
   * @param {any} webContents
   * @param {{ scope?: string }} [meta]
   */
  function attach(webContents, meta = {}) {
    if (!isWebContentsAlive(webContents)) {
      return { ok: false, error: 'invalid_sender' };
    }
    const key = resolveWcId(webContents);
    const scope = typeof meta.scope === 'string' && meta.scope.trim()
      ? meta.scope.trim().slice(0, 96)
      : 'main';

    detachById(key);
    const { port1, port2 } = createChannel();
    const portId = `term-port-${nextPortId++}`;
    const rec = {
      key,
      port: port1,
      scope,
      queue: [],
      queuedBytes: 0,
      timer: null,
      seq: 0,
      lastAckSeq: 0,
      framesSinceAck: 0,
    };

    const onAck = (raw) => {
      const msg = raw && typeof raw === 'object' && 'data' in raw ? raw.data : raw;
      if (msg && msg.type === 'ack' && typeof msg.seq === 'number' && msg.seq > rec.lastAckSeq) {
        rec.lastAckSeq = msg.seq;
        stats.acksReceived += 1;
      }
    };
    if (typeof port1.on === 'function') {
      port1.on('message', onAck);
      port1.on('close', () => {
        if (byWcId.get(key) === rec) detachById(key);
      });
    } else if ('onmessage' in port1) {
      port1.onmessage = onAck;
    }
    if (typeof port1.start === 'function') port1.start();

    byWcId.set(key, rec);
    scopeToWcId.set(scope, key);

    if (typeof webContents.once === 'function') {
      webContents.once('destroyed', () => {
        if (byWcId.get(key) === rec) detachById(key);
      });
    }

    try {
      webContents.postMessage(
        CHANNELS.terminal.streamPort,
        { portId, scope, maxChunkBytes },
        [port2],
      );
    } catch (err) {
      detachById(key);
      try {
        port2.close();
      } catch {
        // 清理失败端口
      }
      return { ok: false, error: err && err.message ? err.message : 'port_transfer_failed' };
    }

    return { ok: true, portId, scope, maxChunkBytes };
  }

  function sendData(webContents, payload) {
    if (!webContents) {
      stats.ipcFallbacks += 1;
      return false;
    }
    const key = resolveWcId(webContents);
    const rec = byWcId.get(key);
    if (!rec) {
      stats.ipcFallbacks += 1;
      return false;
    }
    return enqueueRecord(rec, String(payload.sessionId || 'default'), payload.data);
  }

  function sendDataByScope(scope, payload) {
    const key = scopeToWcId.get(scope);
    const rec = key !== undefined ? byWcId.get(key) : null;
    if (!rec) {
      stats.ipcFallbacks += 1;
      return false;
    }
    return enqueueRecord(rec, String(payload.sessionId || 'default'), payload.data);
  }

  function flushSession(sessionId) {
    const target = String(sessionId || '');
    for (const rec of byWcId.values()) {
      if (rec.queue.some((f) => f.sessionId === target)) {
        flushRecord(rec);
      }
    }
  }

  function closeAll() {
    for (const key of [...byWcId.keys()]) {
      const rec = byWcId.get(key);
      if (rec) flushRecord(rec);
      detachById(key);
    }
  }

  function getStats() {
    return {
      attachedPorts: byWcId.size,
      ...stats,
    };
  }

  return {
    attach,
    sendData,
    sendDataByScope,
    flushSession,
    closeAll,
    getStats,
  };
}

module.exports = { createTerminalStreamHub };
