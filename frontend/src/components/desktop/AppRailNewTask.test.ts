/**
 * 试用反馈迭代① HK-01（owner msg_771e9c3e974b）：「新建任务」不得静默塞进
 * allProjects[0]，应进带项目上下文的任务创建页（welcome：选/新建项目 + 输入发送才建会话）。
 * 纯函数锚点：resolveNewTaskNavigation —— 多项目无当前项目也去 welcome，零静默建会话。
 */
import { describe, expect, it } from 'vitest';
import { resolveNewTaskNavigation } from './AppRail';

describe('新建任务语义修正（试用反馈①）', () => {
  it('多项目且无当前项目 → 去 welcome 任务创建页，不静默选 allProjects[0]', () => {
    const r = resolveNewTaskNavigation({ currentProjectId: '', allProjects: [{ id: 'p1' }, { id: 'p2' }] });
    expect(r.target).toBe('/');
    expect(r.silentProjectId).toBeNull();
  });
  // item 99 / Wave 0C（UI-338）：welcome.tsx 以 ?project=<id> 预选项目，但
  // resolveNewTaskNavigation 旧实现恒返回 '/' 丢弃该上下文——修正后带 ?project=，
  // 仍进 welcome 显式定上下文、不静默建会话。
  it('有当前项目 → 去 welcome 并带 ?project= 预选上下文，不静默建会话', () => {
    const r = resolveNewTaskNavigation({ currentProjectId: 'p1', allProjects: [{ id: 'p1' }] });
    expect(r.target).toBe('/?project=p1');
    expect(r.silentProjectId).toBeNull();
  });

  it('HK-0C-NT-1：project id 经 URL 编码（特殊字符不破坏查询串）', () => {
    const r = resolveNewTaskNavigation({ currentProjectId: 'p 1/2', allProjects: [{ id: 'p 1/2' }] });
    expect(r.target).toBe('/?project=p%201%2F2');
    expect(r.silentProjectId).toBeNull();
  });
  it('HK-0C-NT-2：无当前项目时不带 project 参数（零项目诚实引导）', () => {
    const r = resolveNewTaskNavigation({ currentProjectId: '', allProjects: [{ id: 'p1' }] });
    expect(r.target).toBe('/');
    expect(r.silentProjectId).toBeNull();
  });
  it('零项目 → 去 welcome 走诚实引导（无项目可承载时新建项目）', () => {
    const r = resolveNewTaskNavigation({ currentProjectId: '', allProjects: [] });
    expect(r.target).toBe('/');
    expect(r.silentProjectId).toBeNull();
  });
});
