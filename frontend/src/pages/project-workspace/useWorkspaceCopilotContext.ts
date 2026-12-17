import { useSetCopilotContext } from '@/lib/copilotContextProvider';
import type { Project, ToolJob, Dataset } from '@/lib/project-types';
import type { HarnessIndexSummary } from '@/lib/harness-client';
import { toCopilotHarnessSummary } from './copilotHarnessSummary';

/**
 * HOST-REFACTOR-F2 — copilot 上下文投影簇（原 ProjectWorkspace 内联，纯搬运零行为变化）。
 */
export function useWorkspaceCopilotContext({
  project,
  projectId,
  datasets,
  jobs,
  copilotHarnessIndex,
  activeJobHarnessIndex,
  activeJobId,
}: {
  project: Project | null;
  projectId: string | undefined;
  datasets: Dataset[];
  jobs: ToolJob[];
  copilotHarnessIndex: HarnessIndexSummary | null;
  activeJobHarnessIndex: HarnessIndexSummary | null;
  activeJobId: string | null;
}): void {
  useSetCopilotContext(
    project
      ? {
          page: 'desktop-project',
          pageTitle: project.name,
          projectId,
          projectName: project.name,
          projectModality: project.modality,
          projectDatasets: datasets.map((d) => ({
            id: d.id,
            name: d.name,
            type: d.nCells != null ? 'expression' : undefined,
            rows: d.nCells,
          })),
          projectJobs: jobs.map((j) => ({
            id: j.id,
            toolId: j.tool_id,
            status: j.status,
            name: j.name,
            createdAt: j.created_at,
          })),
          projectHarnessSummary: toCopilotHarnessSummary(copilotHarnessIndex),
          activeJobHarnessSummary: toCopilotHarnessSummary(activeJobHarnessIndex),
          activeJobId: activeJobId ?? undefined,
        }
      : {}
  );
}
