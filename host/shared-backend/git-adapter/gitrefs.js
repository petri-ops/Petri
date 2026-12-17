'use strict';

// HOST-REFACTOR-F3 — git-adapter 方法群外迁（原样搬运，零行为变化）。
// 执行边界与上下文由 createGitAdapter 单源注入，不另建 git 执行真相。

function createGitRefs({ run, GitAdapterError, assertSafePathspecs, scope }) {
  return {
    readRefExact(ref) {
      if (typeof ref !== 'string' || ref.trim() === '' || ref.startsWith('-')) {
        throw new GitAdapterError('ref_invalid', 'Invalid git ref.');
      }
      const output = run(['rev-parse', '--verify', '--quiet', ref], {
        allowFailure: true,
        readOnly: true,
      });
      if (output.ok) {
        const oid = output.stdout.trim();
        if (/^[a-f0-9]{40}$/.test(oid)) return oid;
        throw new GitAdapterError('git_ref_read_failed', 'Git returned an invalid ref object id.', output);
      }
      if (output.status === 1) return null;
      throw new GitAdapterError('git_ref_read_failed', 'Git ref state could not be read exactly.', output);
    },

    /**
     * 批量解析多个 ref/commit：一次子进程替代 N 次 revParse。
     *
     * `inspectRevisionIntegrity` 过去按 revision 逐个 revParse，实测约
     * 20ms/revision（每 revision 两次 fork × ~10ms），于是 workspace/status
     * 的开销随项目历史线性增长，约 10 个 revision 就会撞破 250ms 事件循环预算。
     *
     * 用 `cat-file --batch-check` 一次读完 stdin 上的全部对象。返回 Map，
     * 语义与 revParse 对齐：解析不到的键映射为 null。
     */
    resolveManyRefs(refs) {
      const wanted = [...new Set((refs || []).filter(
        (ref) => typeof ref === 'string' && ref.trim() !== '' && !ref.startsWith('-'),
      ))];
      const resolved = new Map(wanted.map((ref) => [ref, null]));
      if (wanted.length === 0) return resolved;
      const output = run(['cat-file', '--batch-check=%(objectname) %(rest)'], {
        allowFailure: true,
        readOnly: true,
        // %(rest) 回显该行 ref 之后的内容，用它把结果对回请求的键，
        // 避免依赖行序或对 peel 后的名字做猜测。
        input: `${wanted.map((ref) => `${ref} ${ref}`).join('\n')}\n`,
      });
      if (!output.ok) return resolved;
      for (const line of output.stdout.split('\n')) {
        if (!line.trim()) continue;
        // 命中: "<sha> <原始键>"；未命中: "<原始键> missing"
        const hit = /^([a-f0-9]{40,64})\s+(.+)$/.exec(line);
        if (hit && resolved.has(hit[2])) resolved.set(hit[2], hit[1]);
      }
      return resolved;
    },

    /**
     * 一次列出某前缀下的全部 ref。
     *
     * 替代「对每个 current revision 各 revParse 一次」的写法。
     */
    listRefs(prefix) {
      if (typeof prefix !== 'string' || prefix.trim() === '' || prefix.startsWith('-')) {
        throw new GitAdapterError('ref_invalid', 'Invalid git ref prefix.');
      }
      const output = run(['for-each-ref', '--format=%(refname) %(objectname)', prefix], {
        allowFailure: true,
        readOnly: true,
      });
      const refs = new Map();
      if (!output.ok) return refs;
      for (const line of output.stdout.split('\n')) {
        const match = /^(\S+)\s+([a-f0-9]{40,64})$/.exec(line.trim());
        if (match) refs.set(match[1], match[2]);
      }
      return refs;
    },

    /** Atomically apply one exact Petri ref compare-and-swap cohort. */
    updateRefsCas({ updates } = {}) {
      if (!Array.isArray(updates) || updates.length === 0) {
        throw new GitAdapterError('ref_transaction_invalid', 'At least one ref update is required.');
      }
      const normalized = updates.map((entry) => ({
        ref: String(entry?.ref || ''),
        expectedOld: String(entry?.expectedOld || ''),
        newOid: String(entry?.newOid || ''),
      }));
      if (new Set(normalized.map((entry) => entry.ref)).size !== normalized.length
          || normalized.some((entry) =>
            !/^refs\/heads\/petri\/[A-Za-z0-9][A-Za-z0-9._\-/]*$/.test(entry.ref)
            || !/^[a-f0-9]{40}$/.test(entry.expectedOld)
            || !/^[a-f0-9]{40}$/.test(entry.newOid)
            || entry.expectedOld === entry.newOid)) {
        throw new GitAdapterError(
          'ref_transaction_invalid',
          'Every ref transaction entry must be one unique exact Petri compare-and-swap.'
        );
      }
      const zero = '0'.repeat(40);
      const commands = ['start'];
      for (const entry of normalized) {
        if (entry.newOid === zero) commands.push(`delete ${entry.ref} ${entry.expectedOld}`);
        else if (entry.expectedOld === zero) commands.push(`create ${entry.ref} ${entry.newOid}`);
        else commands.push(`update ${entry.ref} ${entry.newOid} ${entry.expectedOld}`);
      }
      commands.push('prepare', 'commit');
      const result = run(['update-ref', '--stdin'], {
        allowFailure: true,
        input: `${commands.join('\n')}\n`,
      });
      if (!result.ok) {
        throw new GitAdapterError(
          'git_ref_transaction_conflict',
          'Git refs changed concurrently or could not be committed atomically.',
          result,
        );
      }
      return { updated: normalized.length, updates: normalized };
    },

    /**
     * 以 compare-and-swap 更新一个 Petri refs/heads 引用。
     * 调用方必须给出预期旧值；不存在的 ref 使用 40 个 0。
     */
    updateRefCas({ ref, newCommit, expectedOld } = {}) {
      if (typeof ref !== 'string' || !/^refs\/heads\/petri\/[A-Za-z0-9][A-Za-z0-9._\-/]*$/.test(ref)) {
        throw new GitAdapterError('ref_invalid', 'A refs/heads/petri/* destination is required.');
      }
      if (!/^[a-f0-9]{40}$/.test(String(newCommit || ''))) {
        throw new GitAdapterError('new_commit_invalid', 'newCommit must be a full git object id.');
      }
      if (!/^[a-f0-9]{40}$/.test(String(expectedOld || ''))) {
        throw new GitAdapterError('expected_old_invalid', 'expectedOld must be a full git object id or forty zeroes.');
      }
      const updated = run(['update-ref', ref, newCommit, expectedOld], { allowFailure: true });
      if (!updated.ok) throw new GitAdapterError('git_ref_conflict', 'Git ref changed concurrently.', updated);
      return { ref, commit: newCommit, previous: expectedOld };
    },

    deleteRefCas({ ref, expectedOld } = {}) {
      if (typeof ref !== 'string' || !/^refs\/heads\/petri\/[A-Za-z0-9][A-Za-z0-9._\-/]*$/.test(ref)) {
        throw new GitAdapterError('ref_invalid', 'A refs/heads/petri/* destination is required.');
      }
      if (!/^[a-f0-9]{40}$/.test(String(expectedOld || ''))) {
        throw new GitAdapterError('expected_old_invalid', 'expectedOld must be a full git object id.');
      }
      const deleted = run(['update-ref', '-d', ref, expectedOld], { allowFailure: true });
      if (!deleted.ok) throw new GitAdapterError('git_ref_conflict', 'Git ref changed concurrently.', deleted);
      return { ref, deleted: true, previous: expectedOld };
    },

    /** 读取某个提交中的文件内容，用于版本恢复与前后比较。 */
    showFile({ ref, filePath } = {}) {
      if (typeof ref !== 'string' || ref.trim() === '' || ref.startsWith('-')) {
        throw new GitAdapterError('ref_invalid', 'Invalid git ref.');
      }
      const [safe] = assertSafePathspecs([filePath], scope);
      const output = run(['show', `${ref}:${safe}`], { allowFailure: true, readOnly: true });
      if (!output.ok) return null;
      return output.stdout;
    },

    /** 创建隔离分支。不切换当前 HEAD 的调用方需自行决定。 */
    createBranch({ name, startPoint = 'HEAD' } = {}) {
      if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._\-/]*$/.test(name)) {
        throw new GitAdapterError('branch_name_invalid', 'Invalid branch name.');
      }
      const output = run(['branch', name, startPoint], { allowFailure: true });
      if (!output.ok) throw new GitAdapterError('git_branch_failed', 'Branch creation failed.', output);
      return { branch: name, startPoint };
    },

    /**
     * 从内存文件构造隔离 commit，不 checkout、不改写工作区。
     * 临时 index + Git plumbing 只更新指定 ref，并以 expectedOld 做 CAS。
     */
  };
}

module.exports = { createGitRefs };

