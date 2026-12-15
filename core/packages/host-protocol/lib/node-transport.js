'use strict';

/**
 * core/packages/host-protocol/lib/node-transport.js — Node http/https transport。
 * 只做 HTTP/SSE 字节传输；协议信封/鉴权/重连在 client/stream 层。
 */

const http = require('http');
const https = require('https');
const { StringDecoder } = require('string_decoder');
const { createProtocolError } = require('../../kernel-sdk-ts/protocol.js');

const FRAME_SEPARATOR = /\r?\n\r?\n/;

function resolveEndpoint(endpoint = {}) {
  const host = String(endpoint.host || '127.0.0.1');
  const port = Number(endpoint.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw createProtocolError('invalid_protocol_endpoint', 'Kernel protocol client requires a valid TCP port');
  }
  const useTls = endpoint.tls === true || endpoint.transport === 'https' || endpoint.protocol === 'https:';
  return {
    host,
    port,
    useTls,
    servername: endpoint.servername ? String(endpoint.servername) : '',
    ca: endpoint.ca,
    rejectUnauthorized: endpoint.rejectUnauthorized === undefined ? true : Boolean(endpoint.rejectUnauthorized),
  };
}

function createNodeHttpTransport(endpointInput = {}) {
  const endpoint = resolveEndpoint(endpointInput);
  const transport = endpoint.useTls ? https : http;

  function requestOptions(method, pathname, headers = {}) {
    const finalHeaders = { ...headers };
    if (endpoint.useTls && endpoint.servername && !finalHeaders.Host && !finalHeaders.host) {
      finalHeaders.Host = endpoint.servername;
    }
    const options = { host: endpoint.host, port: endpoint.port, path: pathname, method, headers: finalHeaders };
    if (endpoint.useTls) {
      options.rejectUnauthorized = endpoint.rejectUnauthorized;
      if (endpoint.servername) options.servername = endpoint.servername;
      if (endpoint.ca !== undefined) options.ca = endpoint.ca;
    }
    return options;
  }

  function linkAbort(signal, onAbort) {
    if (!signal) return () => {};
    if (signal.aborted) {
      onAbort();
      return () => {};
    }
    signal.addEventListener('abort', onAbort, { once: true });
    return () => signal.removeEventListener('abort', onAbort);
  }

  function requestJson(request = {}) {
    return new Promise((resolve, reject) => {
      const method = request.method || 'GET';
      const headers = { ...(request.headers || {}) };
      let payload = null;
      if (request.body !== undefined && request.body !== null) {
        payload = Buffer.isBuffer(request.body) ? request.body : Buffer.from(String(request.body), 'utf8');
        if (!headers['Content-Length'] && !headers['content-length']) headers['Content-Length'] = payload.length;
      }
      let settled = false;
      let unlinkAbort = () => {};
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        unlinkAbort();
        if (error) reject(error);
        else resolve(value);
      };
      const req = transport.request(requestOptions(method, request.path, headers), (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => finish(null, {
          status: res.statusCode || 0,
          headers: res.headers || {},
          text: Buffer.concat(chunks).toString('utf8'),
        }));
        res.on('error', (error) => finish(createProtocolError('network_error', error && error.message ? error.message : error)));
      });
      const timeoutMs = Number.isFinite(Number(request.timeoutMs)) ? Number(request.timeoutMs) : 60000;
      req.setTimeout(timeoutMs, () => {
        req.destroy();
        finish(createProtocolError('request_timeout', `Kernel protocol request timed out after ${timeoutMs}ms`));
      });
      req.on('error', (error) => {
        if (error && error.code) return finish(error);
        finish(createProtocolError('network_error', error && error.message ? error.message : error));
      });
      unlinkAbort = linkAbort(request.signal, () => {
        const aborted = createProtocolError('aborted', 'Kernel protocol request aborted', { retryable: false });
        req.destroy();
        finish(aborted);
      });
      if (payload) req.write(payload);
      req.end();
    });
  }

  function openSse(request = {}) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let unlinkAbort = () => {};
      let activeRes = null;
      const finishReject = (error) => {
        if (settled) return;
        settled = true;
        unlinkAbort();
        reject(error);
      };
      const req = transport.request(requestOptions(request.method || 'GET', request.path, request.headers || {}), (res) => {
        if (settled) { try { res.destroy(); } catch { /* closed */ } return; }
        settled = true;
        activeRes = res;
        req.setTimeout(0);
        const decoder = new StringDecoder('utf8');
        const rawChunks = [];
        const queue = [];
        let buffer = '';
        let ended = false;
        let streamError = null;
        let wake = null;
        let unlinkStreamAbort = () => {};
        const notify = () => { if (wake) { const fn = wake; wake = null; fn(); } };
        const cleanup = () => {
          unlinkStreamAbort();
          unlinkAbort();
        };
        const pushText = (text) => {
          if (!text) return;
          buffer += text;
          for (;;) {
            const match = FRAME_SEPARATOR.exec(buffer);
            if (!match) break;
            queue.push(buffer.slice(0, match.index));
            buffer = buffer.slice(match.index + match[0].length);
          }
        };
        res.on('data', (chunk) => { rawChunks.push(chunk); pushText(decoder.write(chunk)); notify(); });
        res.on('end', () => {
          const tail = decoder.end();
          if (tail) pushText(tail);
          if (buffer.trim()) queue.push(buffer);
          ended = true;
          cleanup();
          notify();
        });
        res.on('error', (error) => {
          streamError = error && error.code ? error : createProtocolError('event_stream_error', error && error.message ? error.message : error);
          ended = true;
          cleanup();
          notify();
        });
        res.on('close', () => {
          if (!ended) {
            streamError = createProtocolError('event_stream_error', 'event stream closed', { retryable: true });
            ended = true;
            cleanup();
            notify();
          }
        });
        unlinkStreamAbort = linkAbort(request.signal, () => {
          const aborted = createProtocolError('aborted', 'Kernel protocol event stream aborted', { retryable: false });
          streamError = aborted;
          ended = true;
          try { res.destroy(aborted); } catch { /* closed */ }
          try { req.destroy(aborted); } catch { /* closed */ }
          notify();
        });
        async function* frames() {
          for (;;) {
            if (queue.length) { yield queue.shift(); continue; }
            if (streamError) throw streamError;
            if (ended) return;
            await new Promise((resolveWake) => { wake = resolveWake; });
          }
        }
        const readText = () => new Promise((resolveText, rejectText) => {
          if (ended) {
            if (streamError && !rawChunks.length) rejectText(streamError);
            else resolveText(Buffer.concat(rawChunks).toString('utf8'));
            return;
          }
          const checkEnded = () => {
            if (!ended) return;
            if (streamError && !rawChunks.length) rejectText(streamError);
            else resolveText(Buffer.concat(rawChunks).toString('utf8'));
          };
          res.once('end', checkEnded);
          res.once('error', checkEnded);
          res.once('close', checkEnded);
        });
        const connection = {
          status: res.statusCode || 0,
          headers: res.headers || {},
          frames: frames(),
          readText,
          close() {
            if (ended) return;
            ended = true;
            cleanup();
            try { res.destroy(); } catch { /* closed */ }
            try { req.destroy(); } catch { /* closed */ }
            notify();
          },
        };
        unlinkAbort();
        resolve(connection);
      });
      const timeoutMs = Number.isFinite(Number(request.timeoutMs)) ? Number(request.timeoutMs) : 60000;
      req.setTimeout(timeoutMs, () => {
        const timeoutError = createProtocolError('event_stream_timeout', 'Kernel protocol event stream timed out');
        if (activeRes) { try { activeRes.destroy(timeoutError); } catch { /* closed */ } }
        req.destroy(timeoutError);
        finishReject(timeoutError);
      });
      req.on('error', (error) => {
        if (settled) return;
        if (error && error.code === 'event_stream_timeout') return finishReject(error);
        if (error && error.code === 'aborted') return finishReject(error);
        finishReject(createProtocolError('event_stream_error', error && error.message ? error.message : error));
      });
      unlinkAbort = linkAbort(request.signal, () => {
        const aborted = createProtocolError('aborted', 'Kernel protocol event stream aborted', { retryable: false });
        if (activeRes) { try { activeRes.destroy(aborted); } catch { /* closed */ } }
        req.destroy(aborted);
        finishReject(aborted);
      });
      req.end();
    });
  }

  return { requestJson, openSse };
}

module.exports = { createNodeHttpTransport, resolveEndpoint };
