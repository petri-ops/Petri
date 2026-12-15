#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-g10-smoke.mjs — G-10 本地 OpenAI-compatible 端点最小 smoke。
 *
 * 凭据只在内存中解密，并通过子进程 env 传给 kernel-cli；不写文件、不打印、不输出。
 * 仅把模型/耗时/usage/状态等元数据写入 acceptance/agent-kernel-sdk-g10-smoke/。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-g10-smoke', 'KERNEL-SDK-G10-SMOKE.json');

let secret = '';
const sanitize = (value) => {
  let text = String(value == null ? '' : value);
  if (secret && text.includes(secret)) text = text.split(secret).join('[REDACTED]');
  text = text.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]');
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  return text;
};

async function runSmoke() {
  const dataDir = process.env.PETRI_LOCAL_DATA_DIR || path.join(os.homedir(), 'Documents', 'Petri-Local');
  const settings = JSON.parse(fs.readFileSync(path.join(dataDir, 'ai-settings.json'), 'utf8'));
  const profileList = Array.isArray(settings.model_profiles)
    ? settings.model_profiles
    : Object.values(settings.model_profiles || {});
  const profile = profileList.find((item) => item && item.id === 'deepseek-chat');
  if (!profile) throw new Error('model_profile_not_found:deepseek-chat');
  const providerType = String(profile.provider || profile.provider_type || '').trim();
  const baseUrl = String(profile.baseUrl || profile.base_url || '').trim();
  const model = String(profile.model || '').trim();
  if (providerType !== 'openai-compatible') throw new Error(`provider_type_unsupported:${providerType}`);
  if (!baseUrl || !model) throw new Error('model_profile_incomplete');

  const { createCredentialStore } = require(path.join(ROOT, 'core/petri-server/helpers/credential-store.js'));
  const credentialStore = createCredentialStore({ settingsDir: dataDir });
  secret = String(credentialStore.get('deepseek') || '');
  const credentialProvided = secret.length > 0;
  if (!credentialProvided) throw new Error('credential_empty:deepseek');

  const goal = 'Reply with the single word OK.';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-g10-smoke-'));
  const storePath = path.join(tmp, 'kernel-cli-store.json');
  const startedAt = Date.now();
  let run;
  try {
    const cliPath = path.join(ROOT, 'core/packages/kernel-cli/cli.js');
    const env = {
      ...process.env,
      KERNEL_CLI_API_KEY: secret,
      KERNEL_CLI_BASE_URL: baseUrl,
      KERNEL_CLI_MODEL: model,
    };
    run = spawnSync(process.execPath, [
      cliPath,
      '--provider', 'openai-compatible',
      '--goal', goal,
      '--json',
      '--no-orchestrator',
      '--max-steps', '2',
      '--store', storePath,
    ], { cwd: ROOT, encoding: 'utf8', env, timeout: 90000 });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const durationMs = Date.now() - startedAt;
  const stdout = sanitize(run.stdout || '');
  const stderr = sanitize(run.stderr || '');
  secret = '';
  const stdoutLines = stdout.trim().split('\n').filter(Boolean);
  let parsed = null;
  try { parsed = JSON.parse(stdoutLines[stdoutLines.length - 1] || ''); } catch { parsed = null; }
  const status = parsed && typeof parsed === 'object' ? parsed.status || null : null;
  const usage = parsed && parsed.usage && typeof parsed.usage === 'object' ? parsed.usage : null;
  const outputText = parsed && typeof parsed.output === 'string' ? parsed.output : '';
  const result = {
    exitCode: run.status,
    signal: run.signal || null,
    errorCode: run.error ? run.error.code || 'spawn_error' : null,
    timedOut: Boolean(run.error && run.error.code === 'ETIMEDOUT'),
    durationMs,
    ok: run.status === 0 && Boolean(parsed) && status === 'completed',
    status,
    steps: parsed && Number.isFinite(parsed.steps) ? parsed.steps : null,
    toolCalls: parsed && Number.isFinite(parsed.toolCalls) ? parsed.toolCalls : null,
    traceTypes: parsed && Array.isArray(parsed.traceTypes) ? parsed.traceTypes.slice(0, 20) : [],
    usage,
    outputLength: outputText.length,
    outputPreview: sanitize(outputText).slice(0, 80),
    stderrPreview: stderr ? stderr.slice(0, 800) : '',
    stdoutPreview: parsed ? '' : stdout.slice(0, 400),
  };
  const evidence = {
    schemaVersion: 1,
    kind: 'kernel-sdk-g10-local-smoke-evidence',
    generatedAt: new Date().toISOString(),
    workPackage: 'KERNEL-SDK-G10-LOCAL-ENDPOINT-SMOKE',
    decision: 'C',
    profile: { id: 'deepseek-chat', provider: providerType, baseUrl, model },
    credential: {
      source: "credential-store.get('deepseek')",
      storageBackend: credentialStore.backend || null,
      provided: credentialProvided,
      redacted: true,
      persisted: false,
    },
    command: {
      kernelCli: 'core/packages/kernel-cli/cli.js',
      args: ['--provider', 'openai-compatible', '--goal', goal, '--json', '--no-orchestrator', '--max-steps', '2', '--store', '<tmp>'],
      apiKeyTransport: 'child_process env KERNEL_CLI_API_KEY (memory only)',
    },
    result,
    external: { networkCall: true, endpoint: baseUrl, succeeded: result.ok },
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
  return evidence;
}

try {
  const evidence = await runSmoke();
  const safeSummary = {
    workPackage: evidence.workPackage,
    profile: evidence.profile,
    credential: evidence.credential,
    result: evidence.result,
    report: path.relative(ROOT, reportPath),
  };
  console.log(JSON.stringify(safeSummary, null, 2));
  if (!evidence.result.ok) process.exitCode = 1;
} catch (error) {
  const message = sanitize(error && error.stack ? error.stack : error);
  const evidence = {
    schemaVersion: 1,
    kind: 'kernel-sdk-g10-local-smoke-evidence',
    generatedAt: new Date().toISOString(),
    workPackage: 'KERNEL-SDK-G10-LOCAL-ENDPOINT-SMOKE',
    decision: 'C',
    result: { ok: false, error: sanitize(error && error.message ? error.message : error) },
    external: { networkCall: false, succeeded: false },
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
  console.error(message);
  process.exitCode = 1;
}
