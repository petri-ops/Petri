import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// W9-10 — simple-chat.css 拆为 @import 桶 + 三个区域文件；拼接读取保持原契约口径
const CSS_DIR = path.resolve(process.cwd(), 'src/components/copilot');
const css = ['simple-chat.css', 'simple-chat-shell.css', 'simple-chat-messages.css', 'simple-chat-tools.css']
  .map((f) => fs.readFileSync(path.join(CSS_DIR, f), 'utf8')).join('\n');

function declarationsStartingAt(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`${escaped}[^{}]*\\{([^}]*)\\}`, 's'))?.[1] ?? '';
}

describe('SimpleChat Markdown visual contract', () => {
  it('lets the outer language block own the frame instead of framing pre twice', () => {
    const declarations = declarationsStartingAt('.cp-md .cp-code-pre');
    expect(declarations).toContain('border: 0');
    expect(declarations).toContain('border-radius: 0');
    expect(declarations).toContain('background: transparent');
  });

  it('uses only top and bottom separators for plain text fences', () => {
    const baseSelector = '.cp-md .cp-code-pre';
    const plainSelector = '.cp-md .cp-code-block-plain .cp-code-pre';
    const declarations = declarationsStartingAt(plainSelector);
    expect(declarations).toContain('border: 0');
    expect(declarations).toContain('border-top: 1px');
    expect(declarations).toContain('border-bottom: 1px');
    expect(declarations).toContain('border-radius: 0');
    expect(css.indexOf(plainSelector)).toBeGreaterThan(css.indexOf(baseSelector));
  });

  it('clears inherited table cell frames before adding row separators', () => {
    const declarations = declarationsStartingAt('.cp-md .cp-table th,');
    expect(declarations).toContain('border: 0');
    expect(declarations).toContain('border-bottom: 0.5px');
  });
});
