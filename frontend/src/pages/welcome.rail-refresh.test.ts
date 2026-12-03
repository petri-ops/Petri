/**
 * UI-750 / HK-01 — 新建任务页（welcome）创建项目后广播左栏软刷新。
 *
 * 用户实机反馈（2026-12-03，装好的修复版上复现）：「新建任务和项目之后，左侧没有
 * 及时刷新」——welcome 页 createFromFolder / createFromSsh 创建成功后只刷新页面
 * 自身列表（refreshProjects→setProjects），从不 dispatchPetriEvent(softRefresh)，
 * AppRail 的 allProjects 不知道新项目诞生 → 左栏空/滞后，直到重启应用才自愈。
 * home.tsx 两条创建路径与 AppRailContext.createProjectFromPath 均已有同款广播
 * （行内注释「用户反馈『创建项目左栏不更新』」），唯 welcome 两条漏——本测试钉住。
 *
 * 红阶段：welcome.tsx 两处创建流均无广播 → 断言即红。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const welcomeSrc = readFileSync(resolve(here, 'welcome.tsx'), 'utf8');

describe('UI-750 welcome 创建项目后广播左栏软刷新', () => {
  it('createFromFolder / createFromSsh 两条创建流各有 softRefresh 广播（共 ≥2 处）', () => {
    const hits = welcomeSrc.split('dispatchPetriEvent(petriEvents.softRefresh').length - 1;
    expect(hits, 'welcome.tsx 应含 2 处 softRefresh 广播（folder+ssh 创建流）').toBeGreaterThanOrEqual(2);
  });

  it('每处「await refreshProjects(project.id)」之后紧跟广播（创建成功必广播，不漏路径）', () => {
    const marker = 'await refreshProjects(project.id);';
    const first = welcomeSrc.indexOf(marker);
    const second = welcomeSrc.indexOf(marker, first + marker.length);
    expect(first, 'createFromFolder 创建点在场').toBeGreaterThan(-1);
    expect(second, 'createFromSsh 创建点在场').toBeGreaterThan(-1);
    for (const [label, at] of [['folder', first], ['ssh', second]] as const) {
      const after = welcomeSrc.slice(at, at + 400);
      expect(after, `${label} 创建流应在 refreshProjects 后 400 字符内广播 softRefresh`).toContain(
        'dispatchPetriEvent(petriEvents.softRefresh',
      );
    }
  });

  it('广播带失败兜底（事件总线异常不阻塞创建主流程）', () => {
    expect(welcomeSrc).toContain("dispatchPetriEvent(petriEvents.softRefresh, undefined)");
    // 与 home.tsx 同款 try/catch 形态：广播语句必须在 try 块内
    const first = welcomeSrc.indexOf('dispatchPetriEvent(petriEvents.softRefresh');
    const before = welcomeSrc.slice(Math.max(0, first - 120), first);
    expect(before, '广播前应有 try { 开保护').toContain('try {');
  });
});
