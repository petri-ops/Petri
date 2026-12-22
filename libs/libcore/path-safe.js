/**
 * Petri shared backend — Path Safety Helpers
 *
 * Path-traversal guards for joining user-supplied segments under a base
 * directory. Extracted from petri-server/helpers/tools-assets.js so platform,
 * petri-server can share the same guard without importing from
 * petri-server by name.
 */

const fs = require('fs');
const path = require('path');

/**
 * Join user-supplied segments under baseDir and verify the resolved path
 * stays inside baseDir. Returns null if it escapes (e.g. '../').
 * Callers must treat null as 400 bad_path.
 */
function safeJoinUnder(baseDir, ...segments) {
  const base = path.resolve(baseDir);
  const target = path.resolve(base, ...segments);
  if (target !== base && !target.startsWith(base + path.sep)) return null;
  return target;
}

/**
 * Verify targetPath (or its nearest existing ancestor, for not-yet-created files)
 * resolves via realpath inside realpath(root). Prevents symlinked parent dir
 * escapes even when the target leaf does not exist yet (P0-1).
 */
function isRealpathWithin(root, targetPath) {
  try {
    const realRoot = fs.realpathSync(root);
    let cursor = path.resolve(targetPath);
    for (;;) {
      try {
        const realCursor = fs.realpathSync(cursor);
        if (realCursor === realRoot || realCursor.startsWith(realRoot + path.sep)) {
          return { ok: true, realRoot, realAncestor: realCursor };
        }
        return { ok: false, reason: 'symlink escape detected: realpath outside root' };
      } catch (err) {
        if (err && err.code === 'ENOENT') {
          const parent = path.dirname(cursor);
          if (parent === cursor) return { ok: false, reason: 'no existing ancestor' };
          cursor = parent;
          continue;
        }
        return { ok: false, reason: err && err.message ? err.message : 'realpath_failed' };
      }
    }
  } catch (err) {
    return { ok: false, reason: err && err.message ? err.message : 'root_realpath_failed' };
  }
}

module.exports = {
  safeJoinUnder,
  isRealpathWithin,
};
