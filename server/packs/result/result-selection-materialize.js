'use strict';

/**
 * SelectionContext 物化文件原语（路径安全 + 原子写）。
 * 由 result-selection-tools.js 使用（原文件内联实现外迁，行为不变）。
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { isPathContained } = require('../../domain/project-run-layout');

const SAFE_SELECTION_ID = /^sel_[A-Za-z0-9_-]{1,160}$/;

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function csvCell(value) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function materializationPathError(code, message) {
  throw Object.assign(new Error(message), { code });
}

function ensureSelectionMaterializationDirectory(workspaceRoot, selectionId) {
  if (!SAFE_SELECTION_ID.test(selectionId)) {
    materializationPathError('selection_id_invalid', 'SelectionContext id is not path-safe.');
  }
  let anchor;
  try {
    anchor = fs.realpathSync(path.resolve(workspaceRoot));
  } catch {
    materializationPathError('selection_workspace_unavailable', 'Selection workspace is unavailable.');
  }
  if (!fs.statSync(anchor).isDirectory()) {
    materializationPathError('selection_workspace_unavailable', 'Selection workspace is not a directory.');
  }

  let current = anchor;
  for (const component of ['analysis', 'selections', selectionId]) {
    const candidate = path.join(current, component);
    if (!isPathContained(anchor, candidate) || path.dirname(candidate) !== current) {
      materializationPathError('selection_materialization_path_escape', 'Selection materialization escaped its workspace.');
    }
    let stat;
    try {
      stat = fs.lstatSync(candidate);
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        materializationPathError('selection_materialization_path_unavailable', 'Selection materialization directory is unavailable.');
      }
      try {
        fs.mkdirSync(candidate, { mode: 0o700 });
      } catch (mkdirError) {
        if (mkdirError?.code !== 'EEXIST') {
          materializationPathError('selection_materialization_path_unavailable', 'Selection materialization directory could not be created.');
        }
      }
      stat = fs.lstatSync(candidate);
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      materializationPathError('selection_materialization_path_unsafe', 'Selection materialization directories must be real directories.');
    }
    const canonical = fs.realpathSync(candidate);
    if (!isPathContained(anchor, canonical) || path.dirname(canonical) !== current) {
      materializationPathError('selection_materialization_path_escape', 'Selection materialization directory escaped its workspace.');
    }
    current = canonical;
  }
  const stat = fs.statSync(current);
  return { anchor, directory: current, dev: stat.dev, ino: stat.ino };
}

function atomicWriteSelectionFile(workspaceRoot, selectionId, fileName, content) {
  if (!fileName || path.basename(fileName) !== fileName || fileName.includes('\0')) {
    materializationPathError('selection_materialization_file_invalid', 'Selection materialization filename is invalid.');
  }
  const directory = ensureSelectionMaterializationDirectory(workspaceRoot, selectionId);
  const target = path.join(directory.directory, fileName);
  let existing = null;
  try { existing = fs.lstatSync(target); } catch (error) {
    if (error?.code !== 'ENOENT') {
      materializationPathError('selection_materialization_file_unavailable', 'Selection materialization file is unavailable.');
    }
  }
  if (existing && (existing.isSymbolicLink() || !existing.isFile())) {
    materializationPathError('selection_materialization_path_unsafe', 'Selection materialization target must be a regular file.');
  }

  const temporary = path.join(
    directory.directory,
    `.selection-write-${process.pid}-${crypto.randomBytes(16).toString('hex')}`,
  );
  const noFollow = Number.isInteger(fs.constants.O_NOFOLLOW) ? fs.constants.O_NOFOLLOW : 0;
  let fd = null;
  let temporaryCreated = false;
  try {
    fd = fs.openSync(
      temporary,
      fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | noFollow,
      0o600,
    );
    temporaryCreated = true;
    fs.writeFileSync(fd, content);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;

    const current = ensureSelectionMaterializationDirectory(workspaceRoot, selectionId);
    if (current.directory !== directory.directory
        || current.dev !== directory.dev
        || current.ino !== directory.ino) {
      materializationPathError('selection_materialization_path_changed', 'Selection materialization directory changed during the write.');
    }
    let currentTarget = null;
    try { currentTarget = fs.lstatSync(target); } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    if (currentTarget && (currentTarget.isSymbolicLink() || !currentTarget.isFile())) {
      materializationPathError('selection_materialization_path_unsafe', 'Selection materialization target changed to an unsafe entry.');
    }
    fs.renameSync(temporary, target);
    temporaryCreated = false;
    const written = fs.lstatSync(target);
    const canonical = fs.realpathSync(target);
    if (written.isSymbolicLink() || !written.isFile()
        || !isPathContained(directory.directory, canonical)) {
      materializationPathError('selection_materialization_path_unsafe', 'Selection materialization file failed containment verification.');
    }
    return canonical;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    }
    if (temporaryCreated) {
      try { fs.unlinkSync(temporary); } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    }
  }
}

module.exports = {
  SAFE_SELECTION_ID,
  sha256File,
  csvCell,
  ensureSelectionMaterializationDirectory,
  atomicWriteSelectionFile,
};
