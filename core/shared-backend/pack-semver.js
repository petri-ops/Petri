'use strict';

/**
 * shared-backend/pack-semver.js — UPG-P2-01 领域包 semver 纯协议工具（无依赖）。
 * 独立成模块以避免 pack-registry ↔ pack-sdk 循环依赖。
 */

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

function parseSemver(value) {
  const match = SEMVER_RE.exec(String(value || '').trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
    build: match[5] || null,
  };
}

function compareParsed(a, b) {
  if (a.major !== b.major) return a.major > b.major ? 1 : -1;
  if (a.minor !== b.minor) return a.minor > b.minor ? 1 : -1;
  if (a.patch !== b.patch) return a.patch > b.patch ? 1 : -1;
  const aPre = a.prerelease;
  const bPre = b.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;
  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const av = aPre.at(i);
    const bv = bPre.at(i);
    if (av === undefined) return -1;
    if (bv === undefined) return 1;
    const an = /^\d+$/.test(av) ? Number(av) : null;
    const bn = /^\d+$/.test(bv) ? Number(bv) : null;
    if (an !== null && bn !== null) {
      if (an !== bn) return an > bn ? 1 : -1;
    } else if (an !== null) {
      return -1;
    } else if (bn !== null) {
      return 1;
    } else if (av !== bv) {
      return av > bv ? 1 : -1;
    }
  }
  return 0;
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  return compareParsed(pa, pb);
}

function satisfiesRange(version, range) {
  const v = parseSemver(version);
  if (!v) return false;
  const clauses = String(range || '').split(/\s+/).map((c) => c.trim()).filter(Boolean);
  if (clauses.length === 0) return false;
  if (clauses.length === 1 && clauses[0] === '*') return true;
  for (const clause of clauses) {
    const m = /^(>=|<=|>|<|=|\^)?\s*(.+)$/.exec(clause);
    if (!m) return false;
    const op = m[1] || '=';
    const target = parseSemver(m[2]);
    if (!target) return false;
    const cmp = compareParsed(v, target);
    if (op === '=' && cmp !== 0) return false;
    if (op === '>' && cmp <= 0) return false;
    if (op === '>=' && cmp < 0) return false;
    if (op === '<' && cmp >= 0) return false;
    if (op === '<=' && cmp > 0) return false;
    if (op === '^') {
      if (cmp < 0) return false;
      if (target.major > 0 && v.major !== target.major) return false;
      if (target.major === 0 && target.minor > 0 && (v.major !== 0 || v.minor !== target.minor)) return false;
      if (target.major === 0 && target.minor === 0 && (v.major !== 0 || v.minor !== 0 || v.patch !== target.patch)) return false;
    }
  }
  return true;
}

module.exports = { SEMVER_RE, parseSemver, compareSemver, satisfiesRange };
