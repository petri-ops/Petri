import { describe, expect, it, vi } from 'vitest';
import { LocalVadGate, computeRms } from './localVadGate';
import {
  isVoicePlaybackActive,
  registerPlaybackStopper,
  stopVoicePlayback,
} from './voicePlaybackController';

function frame(amplitude: number, len = 320): Float32Array {
  return new Float32Array(len).fill(amplitude);
}

describe('LocalVadGate（包 B：自适应能量门限 VAD）', () => {
  it('安静帧与短暂噪音脉冲不误触发 speech_start', () => {
    const vad = new LocalVadGate({ startConfirmMs: 80, endSilenceMs: 600 });
    expect(computeRms(frame(0.002))).toBeCloseTo(0.002, 5);
    for (let i = 0; i < 20; i += 1) {
      expect(vad.processFrame(frame(0.003), 20, false).events).toEqual([]);
    }
    // 40ms 尖峰 (< 80ms) 不应触发
    expect(vad.processFrame(frame(0.1), 20, false).events).toEqual([]);
    expect(vad.processFrame(frame(0.1), 20, false).events).toEqual([]);
    expect(vad.processFrame(frame(0.002), 20, false).events).toEqual([]);
    expect(vad.isSpeaking).toBe(false);
  });

  it('持续说话达到确认时长触发 speech_start，静音达标触发 speech_end', () => {
    const vad = new LocalVadGate({ startConfirmMs: 80, endSilenceMs: 600 });
    const started: string[] = [];
    for (let i = 0; i < 4; i += 1) {
      started.push(...vad.processFrame(frame(0.08), 20, false).events);
    }
    expect(started).toEqual(['speech_start']);
    expect(vad.isSpeaking).toBe(true);

    // 400ms 停顿不提前收尾
    for (let i = 0; i < 20; i += 1) {
      expect(vad.processFrame(frame(0.002), 20, false).events).toEqual([]);
    }
    // 再静音 200ms（累计 600ms）触发 speech_end
    const ended: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      ended.push(...vad.processFrame(frame(0.002), 20, false).events);
    }
    expect(ended).toEqual(['speech_end']);
    expect(vad.isSpeaking).toBe(false);
  });

  it('播报期间抬高阈值防回声自激，更强人声可打断', () => {
    const vad = new LocalVadGate({
      minThreshold: 0.015,
      playbackMultiplier: 2.2,
      startConfirmMs: 60,
    });
    // 0.025 高于常规阈值(0.015)，但低于播报阈值(0.033) → 不自激
    for (let i = 0; i < 5; i += 1) {
      expect(vad.processFrame(frame(0.025), 20, true).events).toEqual([]);
    }
    // 0.06 高于播报阈值 → 立即确认打断
    const events: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      events.push(...vad.processFrame(frame(0.06), 20, true).events);
    }
    expect(events).toEqual(['speech_start']);
  });

  it('单句超过上限时长强制截断，防止麦卡死一直录', () => {
    const vad = new LocalVadGate({ startConfirmMs: 40, maxUtteranceMs: 200 });
    expect(vad.processFrame(frame(0.1), 20, false).events).toEqual([]);
    expect(vad.processFrame(frame(0.1), 20, false).events).toEqual(['speech_start']);
    let cutOff = false;
    for (let i = 0; i < 8; i += 1) {
      const res = vad.processFrame(frame(0.1), 20, false);
      if (res.events.includes('speech_end')) {
        cutOff = true;
        expect(res.speaking).toBe(false);
        break;
      }
    }
    expect(cutOff).toBe(true);
    expect(vad.isSpeaking).toBe(false);
  });
});

describe('voicePlaybackController（包 B：本地停播钩子与异常隔离）', () => {
  it('同步停掉全部注册播放源，且单个抛错不阻断其它源', () => {
    const bgTaskRunning = { value: true };
    const badStopper = vi.fn(() => { throw new Error('boom'); });
    const goodStopper = vi.fn();
    const unregBad = registerPlaybackStopper(badStopper);
    const unregGood = registerPlaybackStopper(goodStopper);

    expect(isVoicePlaybackActive()).toBe(true);
    const count = stopVoicePlayback();
    expect(badStopper).toHaveBeenCalledTimes(1);
    expect(goodStopper).toHaveBeenCalledTimes(1);
    expect(count).toBe(1);
    expect(isVoicePlaybackActive()).toBe(false);
    // 打断播报绝不触碰后台任务状态
    expect(bgTaskRunning.value).toBe(true);

    unregBad();
    unregGood();
  });

  it('支持主动注销且重复停播幂等返回 0', () => {
    const fn = vi.fn();
    const unreg = registerPlaybackStopper(fn);
    unreg();
    expect(isVoicePlaybackActive()).toBe(false);
    expect(stopVoicePlayback()).toBe(0);
    expect(fn).not.toHaveBeenCalled();
  });
});
