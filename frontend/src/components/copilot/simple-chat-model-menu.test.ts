import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// W9-10 — simple-chat.css 拆为 @import 桶 + 三个区域文件；拼接读取保持原契约口径
const CSS_DIR = path.resolve(process.cwd(), 'src/components/copilot');
const css = ['simple-chat.css', 'simple-chat-shell.css', 'simple-chat-messages.css', 'simple-chat-tools.css']
  .map((f) => fs.readFileSync(path.join(CSS_DIR, f), 'utf8')).join('\n');

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 's'))?.[1] ?? '';
}

describe('SimpleChat model menu layout', () => {
  it('allows the upward menu to escape the composer boundary', () => {
    expect(rule('.sc-composer')).toContain('overflow: visible');
    expect(rule('.sc-composer')).toContain('position: relative');
    expect(rule('.sc-model-menu')).toContain('bottom: calc(100% + 8px)');
  });

  it('keeps the menu usable in narrow and short windows', () => {
    expect(rule('.sc-model-menu')).toContain('width: min(320px, calc(100vw - 32px))');
    expect(rule('.sc-model-menu')).toContain('max-height: min(420px, calc(100vh - 168px))');
    expect(rule('.sc-model-menu')).toContain('overflow-y: auto');
  });
});
