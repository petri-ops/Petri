import { describe, expect, it, vi } from 'vitest';
import { readStorage, writeStorage, removeStorage } from './safeStorage';

describe('W9-11 safeStorage', () => {
  it('读写删原样代理 localStorage（key 不变）', () => {
    const store = new Map<string, string>();
    const mock = {
      getItem: vi.fn((k: string) => store.get(k) ?? null),
      setItem: vi.fn((k: string, v: string) => { store.set(k, v); }),
      removeItem: vi.fn((k: string) => { store.delete(k); }),
    };
    vi.stubGlobal('localStorage', mock);
    expect(writeStorage('a', 'b')).toBe(true);
    expect(readStorage('a')).toBe('b');
    expect(mock.getItem).toHaveBeenCalledWith('a');
    expect(removeStorage('a')).toBe(true);
    expect(readStorage('a')).toBeNull();
  });

  it('存储不可用时静默回落（零行为变化）', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
      removeItem: () => { throw new Error('denied'); },
    });
    expect(readStorage('x')).toBeNull();
    expect(writeStorage('x', 'y')).toBe(false);
    expect(removeStorage('x')).toBe(false);
  });
});
