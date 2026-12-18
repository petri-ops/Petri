'use strict';

// HOST-REFACTOR-F3 — git-adapter 方法群外迁（原样搬运，零行为变化）。
// 执行边界与上下文由 createGitAdapter 单源注入，不另建 git 执行真相。
const fs = require('fs');
const path = require('path');
function createGitQueries({ run, resolvedGitDir, resolvedWorkTree, GitAdapterError, assertSafePathspecs, GIT_ADAPTER_VERSION, assertSafeRef, parsePorcelainZ, scope }) {
  return {

    /** 仓库运行态：锁、中途操作、submodule、linked worktree、HEAD。 */
    repositoryState() {
      const hasIndexLock = fs.existsSync(path.join(resolvedGitDir, 'index.lock'));
      const mergeInProgress = fs.existsSync(path.join(resolvedGitDir, 'MERGE_HEAD'));
      const cherryPickInProgress = fs.existsSync(path.join(resolvedGitDir, 'CHERRY_PICK_HEAD'));
      const revertInProgress = fs.existsSync(path.join(resolvedGitDir, 'REVERT_HEAD'));
      const rebaseInProgress = fs.existsSync(path.join(resolvedGitDir, 'rebase-merge'))
        || fs.existsSync(path.join(resolvedGitDir, 'rebase-apply'));
      const hasSubmodules = fs.existsSync(path.join(resolvedWorkTree, '.gitmodules'));
      // 下面三个字段各需一次 git 子进程，而上面的锁/中途操作/submodule 判断
      // 全是 fs.existsSync。`bindProjectRepository()`（UI-462 后 managed-only）
      // 只读 fs 那几项，因此只读请求过去白付三次 fork。
      //
      // 改为惰性求值：对象形状与字段语义不变，读到才 fork，读一次缓存一次。
      // 写路径（result-changeset-service.js:242 读 headCommit）照常付出代价。
      let headProbe = null;
      const probeHead = () => {
        if (!headProbe) {
          headProbe = {
            ref: run(['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFailure: true, readOnly: true }),
            commit: run(['rev-parse', '--verify', '--quiet', 'HEAD'], { allowFailure: true, readOnly: true }),
          };
        }
        return headProbe;
      };
      let worktreeCount = null;
      const probeWorktrees = () => {
        if (worktreeCount === null) {
          const worktrees = run(['worktree', 'list', '--porcelain'], { allowFailure: true, readOnly: true });
          worktreeCount = worktrees.ok
            ? Math.max(0, worktrees.stdout.split('\n').filter((line) => line.startsWith('worktree ')).length - 1)
            : 0;
        }
        return worktreeCount;
      };
      return {
        gitAdapterVersion: GIT_ADAPTER_VERSION,
        initialized: fs.existsSync(path.join(resolvedGitDir, 'HEAD')),
        // getter：读到才 fork。属性访问语义与原来完全一致，
        // 既有读取方（result-changeset-service.js:242、test/git-adapter.test.mjs:208/:344）无需改动。
        get headRef() {
          const { ref } = probeHead();
          return ref.ok ? ref.stdout.trim() || null : null;
        },
        get headCommit() {
          const { commit } = probeHead();
          return commit.ok ? commit.stdout.trim() || null : null;
        },
        get detached() {
          const { ref, commit } = probeHead();
          return ref.ok ? false : !!(commit.ok && commit.stdout.trim());
        },
        get unborn() {
          const { commit } = probeHead();
          return !(commit.ok && commit.stdout.trim());
        },
        hasIndexLock,
        mergeInProgress,
        cherryPickInProgress,
        revertInProgress,
        rebaseInProgress,
        midOperation: mergeInProgress || cherryPickInProgress || revertInProgress || rebaseInProgress,
        hasSubmodules,
        get linkedWorktreeCount() { return probeWorktrees(); },
      };
    },

    /**
     * 路径受限状态查询。必须提供显式 pathspec。
     *
     * 默认 `untracked='all'`：`normal` 会把完全未跟踪的目录折叠成一个条目
     * （例如新建的 `analysis/scripts/x.R` 只报告 `analysis/`），
     * 会让受管理路径下的用户新文件在冲突检测中漏判。
     */
    status({ paths, untracked = 'all' } = {}) {
      const safe = assertSafePathspecs(paths, scope);
      const mode = ['no', 'normal', 'all'].includes(untracked) ? untracked : 'all';
      const output = run(
        ['status', '--porcelain=v1', '-z', `--untracked-files=${mode}`, '--', ...safe],
        { allowFailure: true, readOnly: true }
      );
      if (!output.ok) throw new GitAdapterError('git_status_failed', 'Scoped git status failed.', output);
      const parsed = parsePorcelainZ(output.stdout);
      return {
        scope: 'paths',
        paths: safe,
        ...parsed,
        dirty: parsed.entries.some((entry) => !entry.untracked),
        hasUntracked: parsed.entries.some((entry) => entry.untracked),
        hasConflict: parsed.entries.some((entry) => entry.conflicted),
      };
    },

    /**
     * 仓库级状态。仅用于绑定既有用户仓库时判断 clean/dirty；
     * 托管模式下工作区可能包含大量科学数据，不应调用。
     */
    repositoryStatus({ untracked = 'normal' } = {}) {
      const mode = ['no', 'normal', 'all'].includes(untracked) ? untracked : 'normal';
      const output = run(
        ['status', '--porcelain=v1', '-z', `--untracked-files=${mode}`],
        { allowFailure: true, readOnly: true }
      );
      if (!output.ok) throw new GitAdapterError('git_status_failed', 'Repository git status failed.', output);
      const parsed = parsePorcelainZ(output.stdout);
      return {
        scope: 'repository',
        ...parsed,
        dirty: parsed.entries.some((entry) => !entry.untracked),
        hasUntracked: parsed.entries.some((entry) => entry.untracked),
        hasConflict: parsed.entries.some((entry) => entry.conflicted),
      };
    },

    /**
     * UI-449（C-16）— 审阅徽章 ±行数权威源：HEAD vs 工作树（含暂存区）shortstat。
     * 行数只对已跟踪文件有意义（未跟踪文件无基线），untrackedFiles 分开计数；
     * 单次调用两次只读 git（diff --shortstat + status porcelain），无第二真相。
     */
    workingTreeShortstat() {
      const stat = run(['diff', 'HEAD', '--no-color', '--shortstat'], { allowFailure: true, readOnly: true });
      let tracked = { files: 0, added: 0, removed: 0 };
      const text = (stat.stdout || '').trim();
      if (stat.ok && text) {
        const m = /(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/.exec(text);
        if (m) tracked = { files: Number(m[1]), added: Number(m[2] ?? 0), removed: Number(m[3] ?? 0) };
      }
      let untrackedFiles = 0;
      try {
        const parsed = parsePorcelainZ(
          run(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { allowFailure: true, readOnly: true }).stdout || ''
        );
        untrackedFiles = parsed.entries.filter((entry) => entry.untracked).length;
      } catch {
        // HOST-REFACTOR-F3 误报豁免：原 git-adapter.js 逐字搬运的 best-effort
        // porcelain 解析；探测命令已 allowFailure，解析失败维持 untrackedFiles=0
        // 的既有语义（不改行为、不掩盖命令失败），故不属新增静默失败。
      }
      return {
        tracked,
        untrackedFiles,
        empty: tracked.files === 0 && untrackedFiles === 0,
      };
    },

    /** 路径受限 diff。`staged` 走 --cached；给定 refs 则比较两个提交。
     * UI-232 — 双 ref（fromRef+toRef）区间是有界的提交间只读比较，允许不带
     * pathspec 整树比较；工作区 diff（无 ref，含 --cached）维持 pathspec 强制
     * （assertSafePathspecs fail-closed 不变）。此前 commitDiffParsed 传空路径
     * 被拒（pathspec_required），真实链路所有提交差异恒为空。 */
    diff({ paths, staged = false, fromRef = null, toRef = null } = {}) {
      const boundedRange = Boolean(fromRef && toRef);
      const safe = boundedRange && (paths === undefined || paths === null)
        ? []
        : assertSafePathspecs(paths, scope);
      const args = ['diff', '--no-color', '--no-ext-diff'];
      if (staged) args.push('--cached');
      if (fromRef) args.push(fromRef);
      if (toRef) args.push(toRef);
      args.push('--', ...safe);
      const output = run(args, { allowFailure: true, readOnly: true });
      if (!output.ok) throw new GitAdapterError('git_diff_failed', 'Scoped git diff failed.', output);
      return { paths: safe, patch: output.stdout };
    },

    /**
     * BLOCK-29 — 提交历史列表（git log）。
     * BLOCK-29.3 — 记录分隔改为 \x01、追加 %b 完整提交说明（body 可含换行，
     * 不能按行切分）；字段 NUL 分隔（sha/shortSha/author/isoDate/subject/message）。
     * UI-234 — 加 --shortstat：每条提交附 stats {files, added, removed}（随 log
     * 一次取回，前端列表行默认可见，无需点开）。stat 行附在记录末尾，从末行提取。
     * limit 上限 200；ref 必须是安全的 ref 表达式（hex sha / 分支名 / HEAD），
     * 不接受空白与以 '-' 开头的值，防参数注入。
     */
    log({ limit = 50, ref = 'HEAD', file = null, skip = 0 } = {}) {
      const maxCount = Math.max(1, Math.min(Number(limit) || 50, 200));
      const refArg = assertSafeRef(ref) ?? 'HEAD';
      const args = [
        'log',
        '--pretty=format:%x01%H%x00%h%x00%an%x00%aI%x00%s%x00%b',
        '--shortstat',
        '--max-count=' + String(maxCount),
      ];
      const skipCount = Math.max(0, Math.floor(Number(skip) || 0));
      if (skipCount > 0) args.push('--skip=' + String(skipCount));
      args.push(refArg);
      if (typeof file === 'string' && file.trim()) {
        const safeFile = assertSafePathspecs([file.trim()], scope);
        args.push('--', ...safeFile);
      }
      const output = run(args, { allowFailure: true, readOnly: true });
      if (!output.ok) throw new GitAdapterError('git_log_failed', 'Scoped git log failed.', output);
      // UI-234 — git --shortstat 行：" N files changed, X insertions(+), Y deletions(-)"
      // （仅插入/仅删除时对应段可缺省；空提交无 stat 行）
      const STAT_LINE_RE = /^ (\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?\s*$/;
      const commits = [];
      for (const record of output.stdout.split('\x01')) {
        if (!record) continue;
        const fields = record.split('\x00');
        if (fields.length < 6 || !/^[0-9a-f]{7,64}$/i.test(fields[0])) continue;
        let message = (fields[5] ?? '').replace(/\n+$/, '');
        let stats = null;
        const msgLines = message.split('\n');
        const m = STAT_LINE_RE.exec(msgLines[msgLines.length - 1] ?? '');
        if (m) {
          stats = { files: Number(m[1]), added: Number(m[2] ?? 0), removed: Number(m[3] ?? 0) };
          msgLines.pop();
          message = msgLines.join('\n').replace(/\n+$/, '');
        }
        commits.push({
          sha: fields[0],
          shortSha: fields[1] || fields[0].slice(0, 7),
          author: fields[2] || '',
          isoDate: fields[3] || '',
          subject: fields[4] || '',
          message,
          stats,
        });
      }
      return { commits, count: commits.length };
    },

    /**
     * BLOCK-29.5 — 逐行归属（只读）。--porcelain 解析；commit 信息按 sha 去重；
     * 行数超 5000 截断（truncated: true）；行 → shortSha 映射，内容由前端全文视图对齐。
     */
    blame({ path: filePath, ref = null } = {}) {
      const safe = assertSafePathspecs([filePath], scope);
      const args = ['blame', '--porcelain'];
      const refArg = assertSafeRef(ref);
      if (refArg) args.push(refArg);
      args.push('--', safe[0]);
      const output = run(args, { allowFailure: true, readOnly: true });
      if (!output.ok) throw new GitAdapterError('git_blame_failed', 'Scoped git blame failed.', output);
      const lines = [];
      const commits = new Map();
      let cur = null;
      for (const raw of output.stdout.split('\n')) {
        if (cur === null) {
          const m = /^([0-9a-f]{40})\s+(\d+)\s+(\d+)(?:\s+(\d+))?$/.exec(raw);
          if (!m) continue;
          cur = { sha: m[1], finalLine: Number(m[3]), author: '', authorTime: '', summary: '' };
          continue;
        }
        if (raw.startsWith('author ')) { cur.author = raw.slice(7); continue; }
        if (raw.startsWith('author-time ')) { cur.authorTime = raw.slice(12); continue; }
        if (raw.startsWith('summary ')) { cur.summary = raw.slice(8); continue; }
        if (raw.startsWith('\t')) {
          // 行引用与 commits 键都用 shortSha，前端单表查找
          const shortSha = cur.sha.slice(0, 7);
          if (!commits.has(shortSha)) {
            const epoch = Number(cur.authorTime);
            commits.set(shortSha, {
              sha: cur.sha,
              shortSha,
              author: cur.author || '',
              isoDate: Number.isFinite(epoch) && epoch > 0 ? new Date(epoch * 1000).toISOString() : '',
              subject: cur.summary || '',
            });
          }
          lines.push({ line: cur.finalLine, sha: shortSha });
          cur = null;
          continue;
        }
        // 其它 header（committer / filename / previous / boundary）忽略
      }
      const maxLines = 5000;
      const truncated = lines.length > maxLines;
      return {
        path: safe[0],
        lines: truncated ? lines.slice(0, maxLines) : lines,
        commits: Object.fromEntries(commits),
        truncated,
      };
    },

    /**
     * BLOCK-29.5 — 本地分支列表（只读）。for-each-ref refs/heads，
     * NUL 分隔（name/shortSha/isoDate/HEAD 标记），供历史分区选择器。
     */
    listBranches() {
      const output = run(
        ['for-each-ref', '--format=%(refname:short)%00%(objectname:short)%00%(committerdate:iso8601-strict)%00%(HEAD)', 'refs/heads'],
        { allowFailure: true, readOnly: true },
      );
      if (!output.ok) throw new GitAdapterError('git_branch_list_failed', 'Scoped git for-each-ref failed.', output);
      const branches = [];
      for (const line of output.stdout.split('\n')) {
        if (!line) continue;
        const fields = line.split('\x00');
        if (fields.length < 4 || !fields[0]) continue;
        branches.push({
          name: fields[0],
          shortSha: fields[1] || '',
          isoDate: fields[2] || '',
          current: fields[3] === '*',
        });
      }
      return { branches, count: branches.length };
    },

    /**
     * BLOCK-29.5 — stash 列表（只读）。git stash list，NUL 分隔（ref/shortSha/isoDate/subject）。
     * 不含 pop/apply/clear 等写操作。
     */
    stashList() {
      const output = run(['stash', 'list', '--date=iso-strict', '--format=%gd%00%h%00%aI%00%gs'], {
        allowFailure: true,
        readOnly: true,
      });
      if (!output.ok) throw new GitAdapterError('git_stash_list_failed', 'Scoped git stash list failed.', output);
      const stashes = [];
      for (const line of output.stdout.split('\n')) {
        if (!line) continue;
        const fields = line.split('\x00');
        if (fields.length < 4 || !fields[0]) continue;
        stashes.push({ ref: fields[0], shortSha: fields[1] || '', isoDate: fields[2] || '', subject: fields[3] || '' });
      }
      return { stashes, count: stashes.length };
    },

    /**
     * BLOCK-29.5 — 标签列表（只读）。for-each-ref refs/tags，按创建时间倒序。
     */
    tagList() {
      const output = run(
        ['for-each-ref', '--sort=-creatordate', '--format=%(refname:short)%00%(objectname:short)%00%(creatordate:iso8601-strict)', 'refs/tags'],
        { allowFailure: true, readOnly: true },
      );
      if (!output.ok) throw new GitAdapterError('git_tag_list_failed', 'Scoped git for-each-ref tags failed.', output);
      const tags = [];
      for (const line of output.stdout.split('\n')) {
        if (!line) continue;
        const fields = line.split('\x00');
        if (fields.length < 3 || !fields[0]) continue;
        tags.push({ name: fields[0], shortSha: fields[1] || '', isoDate: fields[2] || '' });
      }
      return { tags, count: tags.length };
    },

    /** 显式路径暂存。整树写法在 assertSafePathspecs 层已被拒绝。 */
  };
}

module.exports = { createGitQueries };

