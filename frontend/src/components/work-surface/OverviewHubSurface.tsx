import React, { useState } from 'react';
import type { OrchestrationTask } from '@/components/workspace-panels/OrchestrationGraph';
import { WorkbenchOverviewSurface } from '@/components/work-surface/WorkbenchOverviewSurface';
import { CommandCenterJobsWall } from '@/pages/window/CommandCenterJobsWall';
import { WorkflowRunsPanel } from '@/components/work-surface/WorkflowRunsPanel';
import styles from './MergedSurfaceShell.module.css';

type OverviewView = 'overview' | 'jobs';

/**
 * UI-838 — 合并「目标总览」与「指挥中心」（含工作流）为单一「总览」工作面。
 * 不改动 WorkbenchOverviewSurface 只读契约与 /overview 全局入口。
 */
export function OverviewHubSurface({
  tasks,
  rootTaskId,
  conversationId,
  projectId,
  active = true,
  initialView = 'overview',
}: {
  tasks: OrchestrationTask[];
  rootTaskId: string | null;
  conversationId: string | null;
  projectId: string | null;
  active?: boolean;
  initialView?: OverviewView;
}): React.ReactElement {
  const [view, setView] = useState<OverviewView>(initialView);

  return (
    <div className={styles.shell} data-testid="overview-hub-surface">
      <div className={styles.headerBar}>
        <div
          className={styles.segmented}
          role="tablist"
          aria-label="总览视图"
          data-testid="overview-hub-tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === 'overview'}
            className={`${styles.segmentTab} ${view === 'overview' ? styles.segmentTabActive : ''}`}
            data-testid="overview-tab-goals"
            onClick={() => setView('overview')}
          >
            目标总览
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'jobs'}
            className={`${styles.segmentTab} ${view === 'jobs' ? styles.segmentTabActive : ''}`}
            data-testid="overview-tab-jobs"
            onClick={() => setView('jobs')}
          >
            指挥中心
          </button>
        </div>
      </div>
      {view === 'overview' ? (
        <div className={styles.bodyFlush}>
          <WorkbenchOverviewSurface
            tasks={tasks}
            rootTaskId={rootTaskId}
            conversationId={conversationId}
            projectId={projectId}
            active={active}
          />
        </div>
      ) : (
        <div className={styles.body}>
          {projectId ? (
            <CommandCenterJobsWall
              projectId={projectId}
              emptyText="本项目暂无作业——运行一个分析后，瓦片会出现在这里。"
              active={active}
            />
          ) : null}
          <WorkflowRunsPanel enabled={active} />
        </div>
      )}
    </div>
  );
}
