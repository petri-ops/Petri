// ============================================================
// RUNTIME-HOTSWAP P5 — 运行时 feed 安装与自动回滚策略。
//
// feed JSON（GitHub Releases 资产同源）：
//   { schemaVersion:1, kind:'petri-runtime-feed', runtimeVersion, channel,
//     manifestUrl, manifestSha256, artifactUrl, artifactSha256, artifactSize }
// 流程：取 feed → 取 manifest 文本并校验 sha256 钉值 → validateManifest →
//       下载 artifact 校验 sha256/size → 解包（tar.gz）→ stageSlot + markVerified。
// 信任链 v1 = feed 钉 manifest sha256 + manifest 逐文件 sha256（Ed25519 留 v2）。
// 自动回滚策略 = 纯函数 evaluateRollbackPolicy（首启观察窗判定）。
// ============================================================

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const slots = require("./runtime-slots.js");
const { verifyFeedSignature, verifyManifestSignature } = require("./runtime-trust.js");

const FEED_SCHEMA_VERSION = 1;
const FEED_KIND = "petri-runtime-feed";
const SHA256_RE = /^[0-9a-f]{64}$/;

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function validateFeed(feed) {
  const errors = [];
  if (!feed || typeof feed !== "object") return { ok: false, errors: ["feed_not_object"] };
  if (feed.schemaVersion !== FEED_SCHEMA_VERSION) errors.push("feed_schema_unsupported");
  if (feed.kind !== FEED_KIND) errors.push("feed_kind_invalid");
  if (!slots.isValidVersion(feed.runtimeVersion)) errors.push("feed_version_invalid");
  if (typeof feed.manifestUrl !== "string" || !feed.manifestUrl) errors.push("feed_manifest_url_missing");
  if (typeof feed.manifestSha256 !== "string" || !SHA256_RE.test(feed.manifestSha256)) errors.push("feed_manifest_sha_invalid");
  if (typeof feed.artifactUrl !== "string" || !feed.artifactUrl) errors.push("feed_artifact_url_missing");
  if (typeof feed.artifactSha256 !== "string" || !SHA256_RE.test(feed.artifactSha256)) errors.push("feed_artifact_sha_invalid");
  if (!Number.isInteger(feed.artifactSize) || feed.artifactSize <= 0) errors.push("feed_artifact_size_invalid");
  return { ok: errors.length === 0, errors };
}

async function fetchBuffer(url, fetchImpl) {
  const resp = await fetchImpl(url);
  if (!resp.ok) throw new Error(`http_${resp.status}: ${url}`);
  const arrayBuffer = await resp.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * 从 feed 安装一个运行时槽。返回 { ok, version, digest, slotDir } 或 { ok:false, errors }。
 */
async function installFromFeed({ storeRoot, feedUrl, fetchImpl = fetch, tarBin = "tar", trustStore = null } = {}) {
  try {
    const feedBuf = await fetchBuffer(feedUrl, fetchImpl);
    let feed;
    try {
      feed = JSON.parse(feedBuf.toString("utf8"));
    } catch {
      return { ok: false, errors: ["feed_invalid_json"] };
    }
    const feedCheck = validateFeed(feed);
    if (!feedCheck.ok) return { ok: false, errors: feedCheck.errors };
    if (trustStore) {
      const sig = verifyFeedSignature({ feed, trustStore });
      if (!sig.ok) return { ok: false, errors: sig.errors.map((e) => `feed_signature_invalid:${e}`) };
    }

    const manifestBuf = await fetchBuffer(feed.manifestUrl, fetchImpl);
    if (sha256Buffer(manifestBuf) !== feed.manifestSha256) {
      return { ok: false, errors: ["manifest_sha_mismatch"] };
    }
    let manifest;
    try {
      manifest = JSON.parse(manifestBuf.toString("utf8"));
    } catch {
      return { ok: false, errors: ["manifest_invalid_json"] };
    }
    const manifestCheck = slots.validateManifest(manifest);
    if (!manifestCheck.ok) return { ok: false, errors: manifestCheck.errors };
    if (trustStore) {
      const sig = verifyManifestSignature({ manifest, trustStore });
      if (!sig.ok) return { ok: false, errors: sig.errors.map((e) => `manifest_signature_invalid:${e}`) };
    }
    if (manifest.runtimeVersion !== feed.runtimeVersion) {
      return { ok: false, errors: ["feed_version_mismatch"] };
    }

    const artifactBuf = await fetchBuffer(feed.artifactUrl, fetchImpl);
    if (artifactBuf.length !== feed.artifactSize) return { ok: false, errors: ["artifact_size_mismatch"] };
    if (sha256Buffer(artifactBuf) !== feed.artifactSha256) return { ok: false, errors: ["artifact_sha_mismatch"] };

    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "petri-runtime-feed-"));
    try {
      const artifactPath = path.join(workDir, "runtime.tar.gz");
      fs.writeFileSync(artifactPath, artifactBuf);
      const extractDir = path.join(workDir, "extract");
      fs.mkdirSync(extractDir, { recursive: true });
      const tar = spawnSync(tarBin, ["-xzf", artifactPath, "-C", extractDir], { encoding: "utf8" });
      if (tar.error || tar.status !== 0) {
        return { ok: false, errors: [`artifact_extract_failed: ${(tar.error && tar.error.message) || tar.stderr || tar.status}`] };
      }
      const staged = slots.stageSlot(storeRoot, { version: manifest.runtimeVersion, manifest, sourceDir: extractDir });
      if (!staged.ok) return { ok: false, errors: staged.errors };
      if (!staged.reused) {
        const verified = slots.markVerified(storeRoot, manifest.runtimeVersion, staged.digest);
        if (!verified.ok) return { ok: false, errors: verified.errors };
      }
      return { ok: true, version: manifest.runtimeVersion, digest: staged.digest, slotDir: staged.slotDir, reused: staged.reused };
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  } catch (e) {
    return { ok: false, errors: [`install_failed: ${e && e.message ? e.message : String(e)}`] };
  }
}

/**
 * 自动回滚策略（纯函数）。
 * @param {object} opts
 * @param {{healthy:boolean, errorCount?:number, runFailures?:number}} opts.observation
 * @param {number} opts.autoRollbackCount 该候选版本已自动回滚次数
 * @param {number} [opts.maxAutoRollbacks=1]
 * @param {number} [opts.maxErrors=5]
 */
function evaluateRollbackPolicy({ observation, autoRollbackCount = 0, maxAutoRollbacks = 1, maxErrors = 5 } = {}) {
  const obs = observation || {};
  const unhealthy = obs.healthy === false || Number(obs.errorCount || 0) > maxErrors || Number(obs.runFailures || 0) > 0;
  if (!unhealthy) return { action: "keep", reason: "healthy" };
  if (autoRollbackCount >= maxAutoRollbacks) {
    return { action: "none", escalate: true, reason: "rollback_budget_exhausted" };
  }
  return { action: "rollback_and_quarantine", reason: "unhealthy", escalate: false };
}

module.exports = {
  validateFeed,
  installFromFeed,
  evaluateRollbackPolicy,
};
