import { useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { ToolRowBoundary } from '../TimelineBoundaries';
import { McpAppCard } from '../gen-ui/McpAppCard';
import { WorkspaceImageStrip } from '../SimpleChat/WorkspaceImageStrip';
import { isImagePath } from '../SimpleChat/attachmentInline';
import type { ToolActivityItem } from '../toolActivity';
import { QoderRow } from './rows';
import styles from './TimelineRows.module.css';

function groupKind(item: ToolActivityItem, projectId?: string | null) {
  if (item.status !== 'success' || item.mcpApp || item.approval || item.question || item.changeDiff) return null;
  if (item.name === 'workspace_read') return 'files';
  const path = item.actionDetail;
  // 只用已知的工作区相对路径。结果任务 ID、截断路径、远程地址保留原始记录。
  if (item.name === 'read_image' && projectId && path && isImagePath(path)
    && !/^[/\\]|[:\\]|(?:^|\/)\.\.(?:\/|$)|…/.test(path)) return 'images';
  return null;
}

function RecordRow({ item }: { item: ToolActivityItem }) {
  return (
    <ToolRowBoundary resetKey={item.key}>
      <QoderRow activity={item} />
      {item.mcpApp && <McpAppCard app={item.mcpApp} title={`${item.name} · MCP App`} />}
    </ToolRowBoundary>
  );
}

function ReadGroup({ items, imageProject }: { items: ToolActivityItem[]; imageProject?: string }) {
  const [open, setOpen] = useState(Boolean(imageProject));
  const [records, setRecords] = useState(false);
  const label = imageProject ? `已查看 ${items.length} 张图像` : `已读取文件 ${items.length} 次`;
  const hint = records ? '隐藏读图记录' : '显示读图记录';
  return (
    <div className={styles.group}>
      <div className={styles.header}>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name={imageProject ? 'image' : 'book'} size={15} />
          {label}
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={13} />
        </button>
        {imageProject && open && (
          <button type="button" title={hint} aria-label={hint} aria-expanded={records} onClick={() => setRecords(!records)}>
            <Icon name="list-details" size={15} />
          </button>
        )}
      </div>
      {open && (
        <div className={styles.details}>
          {imageProject && (
            <WorkspaceImageStrip projectId={imageProject} images={items.map(item => {
              const path = item.actionDetail!;
              return { path, name: path.split('/').pop() || path };
            })} />
          )}
          {(!imageProject || records) && items.map(item => <RecordRow key={item.key} item={item} />)}
        </div>
      )}
    </div>
  );
}

/** 只归并本轮中连续的成功读取。写入、失败、审批与交互卡始终留在原位。 */
export function TimelineRows({ items, projectId }: { items: ToolActivityItem[]; projectId?: string | null }) {
  const rows = [];
  for (let start = 0; start < items.length;) {
    const first = items.at(start)!;
    const kind = groupKind(first, projectId);
    let end = start + 1;
    while (kind && end < items.length && groupKind(items.at(end)!, projectId) === kind) end++;
    if (kind === 'images' || (kind === 'files' && end - start >= 3)) {
      rows.push(<ReadGroup key={first.key} items={items.slice(start, end)}
        imageProject={kind === 'images' ? projectId! : undefined} />);
    } else {
      for (const item of items.slice(start, end)) rows.push(<RecordRow key={item.key} item={item} />);
    }
    start = end;
  }
  const seen = new Set<string>();
  let added = 0;
  let removed = 0;
  for (const item of items) {
    if (item.status !== 'success' || !item.changeDiff) continue;
    const id = item.callId || item.key;
    if (seen.has(id)) continue;
    seen.add(id);
    added += item.changeDiff.added;
    removed += item.changeDiff.removed;
  }
  return <>
    {added + removed > 0 && (
      <span className={styles.diff} aria-label={`累计改动，新增 ${added} 行，删除 ${removed} 行`} title="本组成功操作累计，非工作树净改动">
        改动 <span className="sc-changes-add">+{added}</span> <span className="sc-changes-del">−{removed}</span>
      </span>
    )}
    {rows}
  </>;
}
