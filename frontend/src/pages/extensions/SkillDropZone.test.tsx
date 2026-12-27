import { describe, expect, it, vi, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SkillDropZone } from './SkillDropZone';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as { petri?: unknown }).petri;
});

describe('SkillDropZone（UI-848 .skill 拖放安装）', () => {
  it('拖放文件后经 preload pathForFile 解析路径并调用 skills.importPath', async () => {
    const importPath = vi.fn(() => Promise.resolve({ ok: true, skillId: 'demo-skill' }));
    const pathForFile = vi.fn(() => '/tmp/demo-skill.skill');
    (window as unknown as { petri: unknown }).petri = {
      files: { pathForFile },
      skills: { importPath },
    };
    const onInstalled = vi.fn();
    const onNotice = vi.fn();

    render(<SkillDropZone onInstalled={onInstalled} onNotice={onNotice} />);
    const zone = screen.getByTestId('skill-drop-zone');

    fireEvent.dragOver(zone);
    expect(zone.getAttribute('data-drag-over')).toBe('true');

    const fakeFile = new File(['abc'], 'demo-skill.skill', { type: 'application/octet-stream' });
    fireEvent.drop(zone, { dataTransfer: { files: [fakeFile] } });

    await waitFor(() => expect(importPath).toHaveBeenCalledWith('/tmp/demo-skill.skill'));
    expect(onInstalled).toHaveBeenCalledWith('demo-skill');
    expect(onNotice).toHaveBeenCalledWith('已导入技能 demo-skill');
    expect(zone.getAttribute('data-drag-over')).toBe('false');
  });

  it('无法获取本地路径时给出明确提示，不调 importPath', async () => {
    const importPath = vi.fn();
    (window as unknown as { petri: unknown }).petri = {
      files: { pathForFile: () => '' },
      skills: { importPath },
    };
    const onNotice = vi.fn();
    render(<SkillDropZone onInstalled={vi.fn()} onNotice={onNotice} />);

    const fakeFile = new File(['abc'], 'unknown.skill');
    fireEvent.drop(screen.getByTestId('skill-drop-zone'), { dataTransfer: { files: [fakeFile] } });

    await waitFor(() => expect(onNotice).toHaveBeenCalled());
    expect(onNotice.mock.calls[0]?.[0]).toContain('未能读取本地文件路径');
    expect(importPath).not.toHaveBeenCalled();
  });
});
