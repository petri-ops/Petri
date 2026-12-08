/**
 * safeStorage — W9-11 统一 localStorage 读写封装（零行为变化）。
 *
 * key 原样使用，不改前缀/不迁移（品牌前缀迁移由 brand.ts 单独负责）。
 * 所有访问都吞掉异常并返回 null/false——与既有裸 try/catch 语义逐字一致，
 * 隐私模式/存储禁用时回落默认值，不抛到调用方。
 */
export function readStorage(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try { return localStorage.getItem(key); } catch { return null; }
}

export function writeStorage(key: string, value: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

export function removeStorage(key: string): boolean {
  if (typeof localStorage === 'undefined') return false;
  try { localStorage.removeItem(key); return true; } catch { return false; }
}
