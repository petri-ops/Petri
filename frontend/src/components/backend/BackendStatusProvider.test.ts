/**
 * UI-406 — BackendStatusProvider 非桌面分支的真相映射契约。
 *
 * 历史缺陷：DEV 分支把 health 探测结果当作 rRuntime、pyRuntime 写死 false——
 * 手机投影里 127.0.0.1 探针恒不通，工作台假弹「R 与 Python 运行时均未安装」
 * （实机抓真：本机 R/Python 实际已装，/api/runtime/status 权威返回 installed=true）。
 * 修复后 DEV 分支消费 /api/runtime/status（BLOCK-86 权威探测），本测试锚定
 * mapRuntimeStatusPayload 的诚实语义：只有 `installed` 布尔值才回答缺失，
 * 载荷不可达 = null（未知）→ 消费端 `=== false` 严格判定不弹横幅。
 */
import { describe, expect, it } from 'vitest';
import { mapRuntimeStatusPayload, sameStatus, type RuntimeStatusPayload } from './BackendStatusProvider';
import type { EnhancedBackendStatus } from './BackendStatusProvider';

const INSTALLED = { installed: true };
const MISSING = { installed: false };

describe('mapRuntimeStatusPayload', () => {
  it('maps installed runtimes honestly (the projection false-banner regression)', () => {
    const status = mapRuntimeStatusPayload(
      { ok: true, runtime: { r: INSTALLED, python: { installed: true } } },
      true,
    );
    expect(status.rRuntime).toBe(true);
    expect(status.pyRuntime).toBe(true);
    expect(status.isReady).toBe(true);
    expect(status.downReason).toBeNull();
    expect(status.loaded).toBe(true);
  });

  it('maps confirmed-missing runtimes to false (the only shape that may raise the banner)', () => {
    const status = mapRuntimeStatusPayload(
      { ok: true, runtime: { r: MISSING, python: MISSING } },
      true,
    );
    expect(status.rRuntime).toBe(false);
    expect(status.pyRuntime).toBe(false);
  });

  it('keeps mixed states distinct (R installed, Python missing)', () => {
    const status = mapRuntimeStatusPayload(
      { ok: true, runtime: { r: INSTALLED, python: MISSING } },
      true,
    );
    expect(status.rRuntime).toBe(true);
    expect(status.pyRuntime).toBe(false);
  });

  it('returns null (unknown) — not false — when the runtime payload is unreachable', () => {
    const status = mapRuntimeStatusPayload(null, true);
    expect(status.rRuntime).toBeNull();
    expect(status.pyRuntime).toBeNull();
  });

  it('returns null (unknown) when the payload lacks the runtime field', () => {
    const payload = { ok: false } as RuntimeStatusPayload;
    const status = mapRuntimeStatusPayload(payload, false);
    expect(status.rRuntime).toBeNull();
    expect(status.pyRuntime).toBeNull();
    expect(status.isReady).toBe(false);
    expect(status.downReason).toBe('本地分析服务尚未就绪');
  });
});


describe('W9-03 sameStatus（避免空轮询重渲染）', () => {
  const base: EnhancedBackendStatus = {
    rRuntime: false, pyRuntime: null, rServerUp: false, serverUp: false,
    isReady: false, downReason: '', loaded: false,
  };

  it('同内容新对象视为相同（loaded 不参与比较）', () => {
    expect(sameStatus(base, { ...base, loaded: true })).toBe(true);
  });

  it('任一状态字段变化都视为不同', () => {
    for (const key of ['rRuntime', 'pyRuntime', 'rServerUp', 'serverUp', 'isReady', 'downReason'] as const) {
      const changed: EnhancedBackendStatus = { ...base };
      if (key === 'pyRuntime') changed.pyRuntime = false;
      else if (key === 'downReason') changed.downReason = 'down';
      else changed[key] = true;
      expect(sameStatus(base, changed)).toBe(false);
    }
  });

  it('null 与 false 严格区分（rRuntime/pyRuntime 语义）', () => {
    expect(sameStatus(
      { ...base, rRuntime: null },
      { ...base, rRuntime: false },
    )).toBe(false);
  });
});
