import { describe, expect, it } from 'vitest';
import { cleanTextForSpeech, extractSpeakableSentences } from './speechSentenceQueue';

describe('speechSentenceQueue（第 2A 步：口语化清洗与按句切分）', () => {
  it('跳过代码块、表格、URL 与长本地路径，保留链接可读文案', () => {
    const md = [
      '先看结论。',
      '```ts\nconst x = 1;\n```',
      '| 列1 | 列2 |',
      '| --- | --- |',
      '详情见 [配置文档](https://example.com/a/b) 以及 /Users/demo/project/src/main.ts。',
    ].join('\n');
    const cleaned = cleanTextForSpeech(md);
    expect(cleaned).toContain('先看结论');
    expect(cleaned).toContain('配置文档');
    expect(cleaned).not.toContain('const x = 1');
    expect(cleaned).not.toContain('列1');
    expect(cleaned).not.toContain('https://');
    expect(cleaned).not.toContain('/Users/demo');
  });

  it('流式遇到未闭合代码围栏时暂停于围栏前，闭合后跳过代码继续念', () => {
    const partial = '第一步已完成。接下来看示例：```js\nconsole.log(1);';
    const r1 = extractSpeakableSentences(partial, 0, false);
    expect(r1.sentences).toEqual(['第一步已完成。']);
    // 含未闭合围栏的片段不能推进过 ```
    expect(r1.nextOffset).toBeLessThanOrEqual(partial.indexOf('```'));

    const done = `${partial}\n\`\`\`\n全部搞定了。`;
    const r2 = extractSpeakableSentences(done, r1.nextOffset, true);
    expect(r2.sentences.join('')).toContain('接下来看示例');
    expect(r2.sentences.join('')).toContain('全部搞定了');
    expect(r2.sentences.join('')).not.toContain('console.log');
  });

  it('按句产出不重复，isFinal 时刷出末尾无标点残句', () => {
    const s1 = extractSpeakableSentences('你好！我在听', 0, false);
    expect(s1.sentences).toEqual(['你好！']);
    const s2 = extractSpeakableSentences('你好！我在听', s1.nextOffset, true);
    expect(s2.sentences).toEqual(['我在听']);
    const s3 = extractSpeakableSentences('你好！我在听', s2.nextOffset, true);
    expect(s3.sentences).toEqual([]);
  });

  it('UI-807：earlyFirstClause=true 时首句达到 >=10 字在逗号处提前切出，默认模式保持整句切分', () => {
    const partial = '目前三个服务都已经正常启动，后面你可以继续测试语音效果';
    const def = extractSpeakableSentences(partial, 0, false);
    expect(def.sentences).toEqual([]);

    const early = extractSpeakableSentences(partial, 0, false, { earlyFirstClause: true });
    expect(early.sentences).toEqual(['目前三个服务都已经正常启动，']);

    // 后续分句关闭 earlyFirstClause，等完整句尾再出声
    const next = extractSpeakableSentences(partial, early.nextOffset, false, { earlyFirstClause: false });
    expect(next.sentences).toEqual([]);
  });
});
