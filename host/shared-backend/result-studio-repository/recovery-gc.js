'use strict';

const {
  rowToChangeSet,
  rowToRevision,
} = require('./rows');

function createRecoveryMethods({ db, api }) {
  return {
    // -------------------------------------------------------------- 恢复 / GC

    /**
     * 启动恢复扫描：找出中断态 ChangeSet。
     *
     * `running` 表示进程在执行中退出；`preview_ready` 表示有未决预览等用户处理。
     * 本函数只报告，不自动改写状态——自动"修复"会掩盖真实中断原因。
     */
    findInterruptedChangeSets(projectId) {
      const rows = db.prepare(`SELECT * FROM scientific_change_sets
          WHERE project_id = ? AND status IN ('running', 'preview_ready', 'draft')
          ORDER BY updated_at DESC`).all(projectId);
      return rows.map(rowToChangeSet).map((cs) => ({
        changeSet: cs,
        recovery: cs.status === 'running'
          ? 'recovery_required_after_restart'
          : cs.status === 'preview_ready'
            ? 'awaiting_user_decision'
            : 'resumable_draft',
      }));
    },

    /**
     * 可达性分析：哪些 Revision 仍被引用，不能清理。
     *
     * 可达 = 当前版本、被已采用 ChangeSet 产生、或作为其他 Revision 的父/输入。
     * 计划 §8：清理必须先做 reachability，不得删除仍被引用的对象。
     */
    analyzeRevisionReachability(projectId) {
      const all = db.prepare('SELECT * FROM artifact_revisions WHERE project_id = ?').all(projectId).map(rowToRevision);
      const adoptedChangeSets = new Set(
        db.prepare("SELECT change_set_id FROM scientific_change_sets WHERE project_id = ? AND status = 'adopted'")
          .all(projectId).map((row) => row.change_set_id)
      );
      const pendingChangeSets = new Set(
        db.prepare("SELECT change_set_id FROM scientific_change_sets WHERE project_id = ? AND status IN ('draft', 'running', 'preview_ready')")
          .all(projectId).map((row) => row.change_set_id)
      );
      const referenced = new Set();
      for (const rev of all) {
        for (const parentId of rev.parentRevisionIds) referenced.add(parentId);
        for (const ref of rev.inputArtifactRefs) {
          if (ref && ref.artifactId) referenced.add(ref.artifactId);
        }
      }
      for (const selection of api.listProjectSelections(projectId)) {
        if (selection.revisionId) referenced.add(selection.revisionId);
      }
      for (const checkpoint of api.listProjectCheckpoints(projectId)) {
        for (const revisionId of checkpoint.currentRevisionIds || []) referenced.add(revisionId);
        const pendingRevisionIds = checkpoint.pendingPreview?.revisionIds;
        if (Array.isArray(pendingRevisionIds)) pendingRevisionIds.forEach((revisionId) => referenced.add(revisionId));
      }
      // "保护原始版本"只对**活跃 family** 成立：family 内存在 current 或
      // 由已采用 ChangeSet 产生的版本，才有"可以回退到的基线"这层含义。
      //
      // 若一个 family 的全部版本都来自未采用/已放弃的 ChangeSet（用户新建了一个
      // 产物族后又放弃），那它的 ordinal 1 是真正的垃圾。无条件保护 ordinal 1
      // 会让这类残留永久占用磁盘，且用户无法通过任何 UI 操作清掉。
      const liveFamilies = new Set(
        all.filter((rev) => rev.isCurrent || adoptedChangeSets.has(rev.changeSetId))
          .map((rev) => rev.artifactFamilyId)
      );

      const reachable = [];
      const unreachable = [];
      for (const rev of all) {
        const reasons = [];
        if (rev.isCurrent) reasons.push('current_revision');
        if (adoptedChangeSets.has(rev.changeSetId)) reasons.push('adopted_change_set');
        if (pendingChangeSets.has(rev.changeSetId)) reasons.push('pending_change_set');
        if (referenced.has(rev.revisionId)) reasons.push('referenced_by_descendant');
        if (rev.revisionOrdinal === 1 && liveFamilies.has(rev.artifactFamilyId)) {
          reasons.push('original_revision_of_live_family');
        }
        if (reasons.length > 0) reachable.push({ revisionId: rev.revisionId, reasons });
        else unreachable.push({ revisionId: rev.revisionId, outputPath: rev.outputPath });
      }
      return {
        projectId,
        total: all.length,
        reachable,
        // 仅为候选清单；本层不删除任何文件或记录。
        gcCandidates: unreachable,
        mode: 'read_only_analysis',
      };
    },
  };
}

module.exports = { createRecoveryMethods };
