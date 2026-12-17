// ============================================================
// SELF-EVOLVE-RUNTIME S4 — 信任链 v2（Ed25519 签名 + 公钥 pin + 撤销）。
//
// - manifest 可选 signature 字段：{ alg:'ed25519', keyId, value(base64) }，
//   签名对象 = manifestDigest（slots.computeManifestDigest，文件清单摘要）。
// - feed 可选 signature 字段：签 canonical JSON（去掉 signature 字段）。
// - 公钥 pin 存 runtime-trust.json；验证失败 fail-closed（缺签名/未知密钥/
//   已撤销/签名不匹配/信任库结构非法）。
// - 撤销表：revoked: [{ keyId, revokedAt, reason? }]。
// ============================================================

const crypto = require("crypto");
const fs = require("fs");
const slots = require("./runtime-slots.js");

const TRUST_SCHEMA_VERSION = 1;
const TRUST_KIND = "petri-runtime-trust";
const ALG = "ed25519";
const KEY_ID_RE = /^[0-9a-f]{16,64}$/;

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonicalize(v)]),
    );
  }
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function keyFingerprint(publicKey) {
  const der = publicKey.export({ type: "spki", format: "der" });
  return crypto.createHash("sha256").update(der).digest("hex").slice(0, 32);
}

/** 生成 Ed25519 密钥对（keyId = 公钥 SPKI DER 的 sha256 前 32 hex）。 */
function generateKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" });
  return { keyId: keyFingerprint(publicKey), publicKeyPem, privateKeyPem };
}

function createTrustStore({ keys = [], revoked = [] } = {}) {
  return {
    schemaVersion: TRUST_SCHEMA_VERSION,
    kind: TRUST_KIND,
    keys: keys.map((k) => ({ alg: ALG, ...k })),
    revoked: revoked.map((r) => ({ ...r })),
  };
}

function validateTrustStore(store) {
  const errors = [];
  if (!store || typeof store !== "object" || Array.isArray(store)) return { ok: false, errors: ["trust_store_not_object"] };
  if (store.schemaVersion !== TRUST_SCHEMA_VERSION) errors.push("trust_schema_unsupported");
  if (store.kind !== TRUST_KIND) errors.push("trust_kind_invalid");
  if (!Array.isArray(store.keys)) errors.push("trust_keys_invalid");
  if (store.revoked !== undefined && !Array.isArray(store.revoked)) errors.push("trust_revoked_invalid");
  for (const key of Array.isArray(store.keys) ? store.keys : []) {
    if (!key || typeof key !== "object") {
      errors.push("trust_key_invalid");
      continue;
    }
    if (typeof key.keyId !== "string" || !KEY_ID_RE.test(key.keyId)) errors.push("trust_key_id_invalid");
    if (key.alg !== ALG) errors.push(`trust_key_alg_unsupported:${key.keyId}`);
    if (typeof key.publicKeyPem !== "string" || !key.publicKeyPem.includes("BEGIN PUBLIC KEY")) {
      errors.push(`trust_key_pem_invalid:${key.keyId}`);
      continue;
    }
    try {
      const pub = crypto.createPublicKey(key.publicKeyPem);
      if (keyFingerprint(pub) !== key.keyId) errors.push(`trust_key_fingerprint_mismatch:${key.keyId}`);
    } catch {
      errors.push(`trust_key_pem_unreadable:${key.keyId}`);
    }
  }
  for (const rev of Array.isArray(store.revoked) ? store.revoked : []) {
    if (!rev || typeof rev.keyId !== "string" || typeof rev.revokedAt !== "string") errors.push("trust_revoke_entry_invalid");
  }
  return { ok: errors.length === 0, errors };
}

function loadTrustStore(file) {
  try {
    return { ok: true, store: JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
}

function saveTrustStore(file, store) {
  const checked = validateTrustStore(store);
  if (!checked.ok) return { ok: false, errors: checked.errors };
  fs.mkdirSync(require("path").dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(store, null, 2), "utf8");
  return { ok: true, path: file };
}

function revokeKey(store, keyId, at = new Date().toISOString(), reason = null) {
  const revoked = Array.isArray(store.revoked) ? store.revoked.slice() : [];
  if (revoked.some((r) => r.keyId === keyId)) return { ...store, revoked };
  revoked.push({ keyId, revokedAt: at, ...(reason ? { reason } : {}) });
  return { ...store, revoked };
}

function signBytes(bytes, privateKeyPem) {
  const privateKey = crypto.createPrivateKey(privateKeyPem);
  return crypto.sign(null, Buffer.isBuffer(bytes) ? bytes : Buffer.from(String(bytes), "utf8"), privateKey).toString("base64");
}

function verifyBytes(bytes, signatureBase64, publicKeyPem) {
  try {
    const publicKey = crypto.createPublicKey(publicKeyPem);
    const sig = Buffer.from(signatureBase64, "base64");
    return crypto.verify(null, Buffer.isBuffer(bytes) ? bytes : Buffer.from(String(bytes), "utf8"), publicKey, sig);
  } catch {
    return false;
  }
}

function checkTrustSignature({ payload, signature, trustStore }) {
  if (!signature || typeof signature !== "object") return { ok: false, errors: ["signature_missing"] };
  if (signature.alg !== ALG) return { ok: false, errors: [`signature_alg_unsupported:${signature.alg}`] };
  if (typeof signature.keyId !== "string" || !signature.keyId) return { ok: false, errors: ["signature_key_id_missing"] };
  if (typeof signature.value !== "string" || !signature.value) return { ok: false, errors: ["signature_value_missing"] };
  const checked = validateTrustStore(trustStore);
  if (!checked.ok) return { ok: false, errors: ["trust_store_invalid", ...checked.errors] };
  const key = trustStore.keys.find((k) => k.keyId === signature.keyId);
  if (!key) return { ok: false, errors: [`signature_key_unknown:${signature.keyId}`] };
  const revoked = (trustStore.revoked || []).find((r) => r.keyId === signature.keyId);
  if (revoked) return { ok: false, errors: [`signature_key_revoked:${signature.keyId}`] };
  const nowMs = Date.now();
  if (key.notBefore && Date.parse(key.notBefore) > nowMs) return { ok: false, errors: [`signature_key_not_yet_valid:${signature.keyId}`] };
  if (key.notAfter && Date.parse(key.notAfter) < nowMs) return { ok: false, errors: [`signature_key_expired:${signature.keyId}`] };
  if (!verifyBytes(payload, signature.value, key.publicKeyPem)) {
    return { ok: false, errors: ["signature_invalid"] };
  }
  return { ok: true, errors: [], keyId: signature.keyId };
}

function manifestDigest(manifest) {
  return slots.computeManifestDigest(manifest);
}

function signManifest({ manifest, privateKeyPem, keyId }) {
  if (!manifest || typeof manifest !== "object") throw new TypeError("signManifest: manifest is required");
  if (typeof keyId !== "string" || !KEY_ID_RE.test(keyId)) throw new TypeError("signManifest: keyId is invalid");
  const digest = manifestDigest(manifest);
  const value = signBytes(digest, privateKeyPem);
  return { ...manifest, signature: { alg: ALG, keyId, value } };
}

function verifyManifestSignature({ manifest, trustStore }) {
  if (!manifest || typeof manifest !== "object") return { ok: false, errors: ["manifest_missing"] };
  let digest;
  try {
    digest = manifestDigest(manifest);
  } catch (e) {
    return { ok: false, errors: [`manifest_digest_failed:${e && e.message}`] };
  }
  const res = checkTrustSignature({ payload: digest, signature: manifest.signature, trustStore });
  return res.ok ? { ok: true, errors: [], keyId: res.keyId, manifestDigest: digest } : res;
}

function feedPayload(feed) {
  const { signature: _sig, ...rest } = feed || {};
  return canonicalJson(rest);
}

function signFeed({ feed, privateKeyPem, keyId }) {
  if (!feed || typeof feed !== "object") throw new TypeError("signFeed: feed is required");
  if (typeof keyId !== "string" || !KEY_ID_RE.test(keyId)) throw new TypeError("signFeed: keyId is invalid");
  const value = signBytes(feedPayload(feed), privateKeyPem);
  return { ...feed, signature: { alg: ALG, keyId, value } };
}

function verifyFeedSignature({ feed, trustStore }) {
  if (!feed || typeof feed !== "object") return { ok: false, errors: ["feed_missing"] };
  return checkTrustSignature({ payload: feedPayload(feed), signature: feed.signature, trustStore });
}

module.exports = {
  generateKeyPair,
  createTrustStore,
  validateTrustStore,
  loadTrustStore,
  saveTrustStore,
  revokeKey,
  signManifest,
  verifyManifestSignature,
  signFeed,
  verifyFeedSignature,
};
