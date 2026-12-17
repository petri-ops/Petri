// BLOCK-225 — D4 Auto 解析预览：纯 helper，自 SimpleChat.tsx 原样平移。
// 不持有状态，仅组合 auto-model 的两个纯函数；预览文案与原逐行一致。
import { describeAutoDecision, resolveAutoPreset, type AutoModelInput } from '@/lib/auto-model';

export function buildAutoPreview(input: AutoModelInput): string {
  return describeAutoDecision(resolveAutoPreset(input));
}
