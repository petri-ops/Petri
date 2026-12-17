import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const {
  redactSensitiveText,
  resolveDiagnosticRedactionModule,
} = require("../src/diagnostic-redaction.js");

test("diagnostic redaction resolves the packaged core resource path", () => {
  const resourcesPath = "/Applications/Petri.app/Contents/Resources";
  assert.equal(
    resolveDiagnosticRedactionModule({ isPackaged: true, resourcesPath }),
    path.join(resourcesPath, "host", "packages", "kernel", "lib", "redaction.js"),
  );
  // Normalize separators so the trailing-suffix assertion is platform-independent.
  // dev 路径断言只锚 resolver 的真实承诺（src/diagnostic-redaction.js:12 =
  // <repo>/host/packages/kernel/lib/redaction.js，由本测试文件位置等价推导），
  // 不锚检出目录名——历史字面量 `desktop/` 把仓库改名/换位（本仓 checkout=
  // petri-desktop-fresh）变成与环境耦合的确定性红，与本测试语义无关。
  const devPath = resolveDiagnosticRedactionModule({ isPackaged: false });
  assert.equal(
    devPath,
    path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "host", "packages", "kernel", "lib", "redaction.js"),
  );
});

test("diagnostic redaction removes credential-bearing headers and fields", () => {
  const source = [
    "Authorization: Bearer top-secret-token",
    "x-api-key=provider-secret",
    '{"apiKey":"json-secret","remoteComputeToken":"compute-secret","contextToken":"context-secret"}',
    "https://example.test/path?api_key=query-secret&contextToken=query-context-secret&mode=check",
    "provider sk-abcdefghijklmnopqrstuvwxyz123456",
  ].join("\n");

  const redacted = redactSensitiveText(source);
  for (const secret of [
    "top-secret-token",
    "provider-secret",
    "json-secret",
    "compute-secret",
    "context-secret",
    "query-secret",
    "query-context-secret",
    "sk-abcdefghijklmnopqrstuvwxyz123456",
  ]) {
    assert.equal(redacted.includes(secret), false);
  }
  assert.ok(redacted.includes("[REDACTED]"));
});

test("diagnostic redaction does not mistake task identifiers for provider keys", () => {
  const taskPath = "/tmp/task-12345678-1234-1234-1234-123456789012/run_task.R";
  assert.equal(redactSensitiveText(taskPath), taskPath);
});

// W7-06 — 脱敏扩面：驼峰复合键 / PEM / JWT / URL 口令。HK-01 红绿先行。
const { redactSensitiveValue } = require("../host/packages/kernel/lib/redaction.js");

test("W7-06 驼峰复合键名（对象键）脱敏", () => {
  const value = {
    openaiApiKey: "camel-key-value",
    stripeSecretKey: "camel-secret-value",
    githubToken: "camel-token-value",
    authToken: "camel-auth-value",
    dbPassword: "camel-password-value",
    clientSecret: "camel-client-value",
    nested: { jwtToken: "camel-jwt-value" },
  };
  const out = redactSensitiveValue(value);
  for (const secret of ["camel-key-value", "camel-secret-value", "camel-token-value", "camel-auth-value", "camel-password-value", "camel-client-value", "camel-jwt-value"]) {
    assert.equal(JSON.stringify(out).includes(secret), false, `leaked ${secret}`);
  }
  assert.equal(out.openaiApiKey, "[REDACTED]");
  assert.equal(out.nested.jwtToken, "[REDACTED]");
});

test("W7-06 PEM / JWT / URL 口令形态脱敏", () => {
  const pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----";
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
  const url = "mongodb://alice:db-password-123@db.internal:27017/app";
  const redacted = redactSensitiveText([pem, jwt, url].join("\n"));
  assert.equal(redacted.includes("MIIEowIBAAKCAQEA"), false, "PEM body must be redacted");
  assert.equal(redacted.includes(jwt), false, "JWT must be redacted");
  assert.equal(redacted.includes("db-password-123"), false, "URL password must be redacted");
  assert.ok(redacted.includes("mongodb://alice:[REDACTED]@"), "URL user must survive");
});

test("W7-06 驼峰复合键名（自由文本）脱敏", () => {
  const out = redactSensitiveText('openaiApiKey = "text-camel-secret"');
  assert.equal(out.includes("text-camel-secret"), false);
});
