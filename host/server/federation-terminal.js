'use strict';

/**
 * BLOCK-85 P4 — 投影终端引擎（node-pty 会话管理器，core 侧）。
 *
 * 手机/协作成员的桌面投影里点终端 → gateway 会话门内走本模块：真 pty
 * （powershell/bash），输出 SSE 流，输入 POST。会话驻留本模块（手机锁屏
 * 断流回来可续看，环形缓冲重放），闲置 TTL 清理。上限 4 会话/实例（与
 * 桌面 terminal.js 同值）。
 */

const os = require('node:os');
// W7-03 — 联邦 PTY 子进程不得继承本地请求令牌等敏感 env
const { childEnv } = require('../shared-backend/core/child-env-sanitizer');

const MAX_SESSIONS = 4;
const RING_BUFFER_BYTES = 256 * 1024;
const IDLE_TTL_MS = 30 * 60_000;

const sessions = new Map(); // id -> { pty, ring, ringLen, subscribers:Set<fn>, exited, exitCode, lastWriteAt, platform }

function shellFor(platform) {
  if (platform === 'win32') {
    return { file: `${process.env.SystemRoot || 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`, args: ['-NoLogo'] };
  }
  return { file: process.env.SHELL || '/bin/bash', args: ['-l'] };
}

function createTerminalEngine() {
  let ptyModule = null;
  try {
    ptyModule = require('node-pty');
  } catch (error) {
    return { available: false, reason: `node-pty unavailable: ${error.message}` };
  }

  function ringWrite(session, text) {
    const bytes = Buffer.from(text, 'utf8');
    if (bytes.length >= RING_BUFFER_BYTES) {
      session.ring = bytes.slice(bytes.length - RING_BUFFER_BYTES);
      session.ringLen = session.ring.length;
      return;
    }
    const next = Buffer.concat([session.ring, bytes]);
    session.ring = next.length > RING_BUFFER_BYTES ? next.slice(next.length - RING_BUFFER_BYTES) : next;
    session.ringLen = session.ring.length;
  }

  function broadcast(session, event, payload) {
    for (const send of session.subscribers) {
      try { send(event, payload); } catch { /* 单订阅者失败不影响其他 */ }
    }
  }

  function sweep() {
    const now = Date.now();
    for (const [id, session] of sessions) {
      if (!session.exited && now - session.lastWriteAt > IDLE_TTL_MS) {
        try { session.pty.kill(); } catch { /* already dead */ }
        session.exited = true;
      }
      if (session.exited && session.subscribers.size === 0 && now - session.lastWriteAt > IDLE_TTL_MS) {
        sessions.delete(id);
      }
    }
  }
  const sweeper = setInterval(sweep, 60_000);
  if (typeof sweeper.unref === 'function') sweeper.unref();

  return {
    available: true,

    /** 列出活跃会话（安全投影）。 */
    list() {
      return [...sessions.entries()].map(([id, s]) => ({
        sessionId: id,
        exited: s.exited,
        subscribers: s.subscribers.size,
        lastWriteAt: s.lastWriteAt,
      }));
    },

    /** 起新 pty 会话。ssh={alias,remotePath} 时挂 ssh -tt 远程会话（桌面壳 terminal.js 同款语义）。返回 { sessionId } 或 { error }。 */
    start({ cwd, ssh } = {}) {
      const live = [...sessions.values()].filter((s) => !s.exited).length;
      if (live >= MAX_SESSIONS) {
        return { error: 'too_many_sessions', message: `终端会话已达上限（${MAX_SESSIONS}），请先关闭空闲会话` };
      }
      const id = `pter_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      const session = {
        pty: null,
        ring: Buffer.alloc(0),
        ringLen: 0,
        subscribers: new Set(),
        exited: false,
        exitCode: null,
        lastWriteAt: Date.now(),
      };
      let ptyProc;
      try {
        if (ssh && ssh.alias && ssh.remotePath) {
          // BLOCK-67/P3 桌面壳同款：Windows 下 ssh.exe 直挂 conpty 会崩
          // conpty_console_list_agent——经 cmd.exe /c 包装（console 归 cmd）。
          const alias = String(ssh.alias).replace(/[^A-Za-z0-9._-]/g, '');
          const remotePath = String(ssh.remotePath).replace(/[^A-Za-z0-9._/@ +-]/g, '');
          // BLOCK-154 终端保活（2026-10-09 用户反馈 SSH 频繁断连又自动恢复）：
          // 三层链路（Win→ECS ProxyJump→frps 隧道→dell sshd）任一环 NAT/防火墙
          // 空闲超时都会静默掐掉无心跳的 ssh -tt 连接；任务通道（ssh-multiplexer.js）
          // 已有同款保活（UI-397），终端通道漏了。CountMax=4（判死窗口 60s）比任务
          // 通道 CountMax=2（30s）多一倍窗口——交互式会话断开恢复代价高，多给容忍。
          const sshArgv = [
            '-o', 'ServerAliveInterval=15',
            '-o', 'ServerAliveCountMax=4',
            '-o', 'ConnectTimeout=10',
            '-tt', alias,
            `cd "${remotePath}" && exec $SHELL -l`,
          ];
          ptyProc = process.platform === 'win32'
            ? ptyModule.spawn('cmd.exe', ['/c', 'ssh', ...sshArgv], {
              name: 'xterm-256color', cols: 100, rows: 28,
              cwd: os.homedir(),
              env: { ...childEnv(), TERM: 'xterm-256color', COLORTERM: 'truecolor' },
            })
            : ptyModule.spawn('ssh', sshArgv, {
              name: 'xterm-256color', cols: 100, rows: 28,
              cwd: os.homedir(),
              env: { ...childEnv(), TERM: 'xterm-256color', COLORTERM: 'truecolor' },
            });
        } else {
          const shell = shellFor(process.platform);
          ptyProc = ptyModule.spawn(shell.file, shell.args, {
            name: 'xterm-256color',
            cols: 80,
            rows: 24,
            cwd: cwd && typeof cwd === 'string' && cwd.trim() ? cwd.trim() : os.homedir(),
            env: { ...childEnv(), TERM: 'xterm-256color' },
          });
        }
      } catch (error) {
        return { error: 'pty_spawn_failed', message: error.message };
      }
      session.pty = ptyProc;
      ptyProc.onData((data) => {
        session.lastWriteAt = Date.now();
        ringWrite(session, data);
        broadcast(session, 'terminal:data', { data });
      });
      ptyProc.onExit(({ exitCode }) => {
        session.exited = true;
        session.exitCode = exitCode;
        session.lastWriteAt = Date.now();
        broadcast(session, 'terminal:exit', { exitCode });
      });
      sessions.set(id, session);
      return { sessionId: id };
    },

    /** 取会话（含环形缓冲文本，供重连重放）。 */
    getSession(id) {
      return sessions.get(id) || null;
    },

    ringText(session) {
      return session.ring.toString('utf8');
    },

    write(session, data) {
      if (session.exited) return { ok: false, error: 'session_exited' };
      session.pty.write(String(data));
      session.lastWriteAt = Date.now();
      return { ok: true };
    },

    resize(session, cols, rows) {
      if (session.exited) return { ok: false };
      const c = Math.min(Math.max(Number(cols) || 80, 2), 500);
      const r = Math.min(Math.max(Number(rows) || 24, 2), 200);
      try { session.pty.resize(c, r); return { ok: true }; } catch { return { ok: false }; }
    },

    kill(session) {
      if (session.exited) return { ok: true };
      try { session.pty.kill(); } catch { /* already dead */ }
      session.exited = true;
      return { ok: true };
    },

    subscribe(session, send) {
      session.subscribers.add(send);
      return () => session.subscribers.delete(send);
    },
  };
}

module.exports = { createTerminalEngine, shellFor };
