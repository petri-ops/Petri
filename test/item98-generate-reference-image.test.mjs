/**
 * item98 Wave 0B HK-01 — resolveReferenceImage 跨工作区路径修复。
 *
 * 红测先行：item83 第二轮起 generate.image 产物落项目工作区（URL 为
 * /api/workspaces/<pid>/file?path=...），旧 resolveReferenceImage 只认 data/http/file
 * 前缀，内部工作区 URL 被原样透传给 Ark（远端不可达），裸 sha 只扫 dataDir 旧目录，
 * 工作区里明明有产物却 fail-closed。
 */
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// generate-tools 顶层 require 触达 DB 模块——自举临时库（同 item84 口径）。
{
  const Database = require_(path.join(ROOT, 'core', 'petri-server', 'node_modules', 'better-sqlite3'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'item98-ref-db-'));
  const boot = new Database(path.join(dir, 'petri.db'));
  const migrations = path.join(ROOT, 'src', 'migrations');
  for (const f of fs.readdirSync(migrations).filter((f) => f.endsWith('.sql')).sort()) {
    boot.exec(fs.readFileSync(path.join(migrations, f), 'utf8'));
  }
  boot.close();
  process.env.PETRI_DB_PATH = path.join(dir, 'petri.db');
  process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
}

const { resolveReferenceImage } = require_(path.join(ROOT, 'core/petri-server/agent-tools/generate-tools.js'));

function fixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'item98-ref-'));
  const dataDir = path.join(tmp, 'data');
  const wsA = path.join(tmp, 'ws-a');
  const wsB = path.join(tmp, 'ws-b');
  const imageDir = path.join(wsA, 'generated', 'image');
  fs.mkdirSync(imageDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'generated', 'generate-image'), { recursive: true });
  fs.mkdirSync(path.join(wsB, 'generated', 'image'), { recursive: true });
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const sha = crypto.createHash('sha256').update(png).digest('hex');
  fs.writeFileSync(path.join(imageDir, `${sha}.png`), png);
  return {
    tmp, dataDir, wsA, wsB, sha,
    roots: { proj_a: wsA, proj_b: wsB },
    cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }),
  };
}

test('HK-98-ref-1：工作区 URL 形式的 referenceImage 解析为本地 data URL（旧实现原样透传内部 URL）', async () => {
  const f = fixture();
  try {
    const url = `/api/workspaces/proj_a/file?path=${encodeURIComponent(`generated/image/${f.sha}.png`)}`;
    const resolved = await resolveReferenceImage(
      { referenceImage: url },
      { dataDir: f.dataDir, workspaceRootByProject: f.roots, projectId: 'proj_a' },
    );
    assert.match(resolved, /^data:image\/png;base64,/, '内部工作区 URL 必须解析为 data URL，不能透传给云 provider');
  } finally {
    f.cleanup();
  }
});

test('HK-98-ref-2：裸 sha 的 referenceArtifactId 命中工作区产物（旧实现只扫 dataDir 旧目录）', async () => {
  const f = fixture();
  try {
    const resolved = await resolveReferenceImage(
      { referenceArtifactId: f.sha },
      { dataDir: f.dataDir, workspaceRootByProject: f.roots, projectId: 'proj_a' },
    );
    assert.match(resolved, /^data:image\/png;base64,/);
  } finally {
    f.cleanup();
  }
});

test('HK-98-ref-3：跨工作区 URL 不借错项目的根目录，路径越界 fail-closed', async () => {
  const f = fixture();
  try {
    const url = `/api/workspaces/proj_b/file?path=${encodeURIComponent(`generated/image/${f.sha}.png`)}`;
    await assert.rejects(
      () => resolveReferenceImage(
        { referenceImage: url },
        { dataDir: f.dataDir, workspaceRootByProject: f.roots, projectId: 'proj_a' },
      ),
      /reference_artifact_unresolved/,
    );
    await assert.rejects(
      () => resolveReferenceImage(
        { referenceImage: '/api/workspaces/proj_a/file?path=..%2F..%2Fetc%2Fpasswd' },
        { dataDir: f.dataDir, workspaceRootByProject: f.roots, projectId: 'proj_a' },
      ),
      /reference_artifact_unresolved|workspace_path_invalid/,
    );
  } finally {
    f.cleanup();
  }
});

test('HK-98-ref-4：data:/httpurl 透传与裸 sha 解析失败仍 fail-closed（回归）', async () => {
  const f = fixture();
  try {
    const passthrough = 'https://example.test/a.png';
    assert.equal(await resolveReferenceImage({ referenceImage: passthrough }, { dataDir: f.dataDir }), passthrough);
    await assert.rejects(
      () => resolveReferenceImage({ referenceArtifactId: 'f'.repeat(64) }, { dataDir: f.dataDir }),
      /reference_artifact_unresolved/,
    );
  } finally {
    f.cleanup();
  }
});
