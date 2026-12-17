// HOST-REFACTOR-F3 — 文本预览取数 effect 子 hook：原 useResultArtifactModel 内联 effect 逐行外迁，零行为变化。
// 仅搬运：effect 体、依赖数组、清理与 set-state-in-effect 标注与拆分前逐行一致，不引入第二份状态真相。
import { useEffect } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { buildPreviewTable } from '@/lib/file-preview/buildPreviewTable';
import { formatPreviewText } from '@/lib/previewFileUtils';
import type { ResultArtifactRecord } from '@/lib/result-manifest';
import type { PreviewAvailability } from './types';

export interface UsePreviewTextFetchOptions {
  selectedArtifact: ResultArtifactRecord | null;
  selectedArtifactUrl: string;
  activeIsPreviewText: boolean;
  selectedArtifactName: string;
  previewAvailabilityKey: string;
  previewRetryVersion: number;
  setPreviewText: Dispatch<SetStateAction<string | null>>;
  setPreviewData: Dispatch<SetStateAction<string[][] | null>>;
  setPreviewLoading: Dispatch<SetStateAction<boolean>>;
  setCsvPreviewPage: Dispatch<SetStateAction<number>>;
  setPreviewAvailability: Dispatch<SetStateAction<PreviewAvailability>>;
}

export function usePreviewTextFetch({
  selectedArtifact,
  selectedArtifactUrl,
  activeIsPreviewText,
  selectedArtifactName,
  previewAvailabilityKey,
  previewRetryVersion,
  setPreviewText,
  setPreviewData,
  setPreviewLoading,
  setCsvPreviewPage,
  setPreviewAvailability,
}: UsePreviewTextFetchOptions): void {
  useEffect(() => {
    let cancelled = false;
    if (!selectedArtifact || !selectedArtifactUrl || !activeIsPreviewText) {
      // HOST-REFACTOR-F3 纯搬运（原 ledger set-state-in-effect）：不可预览时清空预览态。
      setPreviewText(null);
      setPreviewData(null);
      setPreviewLoading(false);
      return () => {
        cancelled = true;
      };
    }
    setPreviewLoading(true);
    setPreviewAvailability({ key: previewAvailabilityKey, status: 'checking', reason: null });
    fetch(selectedArtifactUrl)
      .then((resp) => {
        if (!resp.ok) throw new Error('preview failed');
        return resp.text();
      })
      .then((text) => {
        if (cancelled) return;
        setPreviewAvailability({ key: previewAvailabilityKey, status: 'available', reason: null });
        if (/\.(csv|tsv)$/i.test(selectedArtifactName)) {
          setPreviewData(buildPreviewTable(text, selectedArtifactName));
          setCsvPreviewPage(0);
          setPreviewText(null);
          return;
        }
        if (selectedArtifactName.toLowerCase().endsWith('.json')) {
          try {
            setPreviewText(JSON.stringify(JSON.parse(text), null, 2));
          } catch {
            setPreviewText(formatPreviewText(selectedArtifactName, text).slice(0, 12000));
          }
        } else {
          setPreviewText(formatPreviewText(selectedArtifactName, text).slice(0, 12000));
        }
        setPreviewData(null);
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewText(null);
          setPreviewData(null);
          const reason = '结果记录仍在，但当前产物文件不可读取。';
          setPreviewAvailability({ key: previewAvailabilityKey, status: 'unavailable', reason });
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeIsPreviewText, previewAvailabilityKey, previewRetryVersion, selectedArtifact, selectedArtifactName, selectedArtifactUrl]);
}
