#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s11.mjs — KERNEL-SDK-S11 Golden（外部条件裁决落地：G-03 Java 实测、G-09 仓内冻结、G-10 待端点、G-04 不发布）。
 */
import crypto from 'node:crypto';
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
  || path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s11', 'KERNEL-SDK-S11.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));

function resolveJdk() {
  const dirs = [];
  if (process.env.JAVA_HOME) dirs.push(path.join(process.env.JAVA_HOME, 'bin'));
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) if (dir) dirs.push(dir);
  for (const dir of [
    '/opt/homebrew/opt/openjdk@17/bin',
    '/opt/homebrew/opt/openjdk@21/bin',
    '/opt/homebrew/opt/openjdk/bin',
    '/usr/local/opt/openjdk@17/bin',
    '/usr/local/opt/openjdk/bin',
  ]) dirs.push(dir);
  const seen = new Set();
  for (const dir of dirs) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    const javac = path.join(dir, 'javac');
    const java = path.join(dir, 'java');
    if (!fs.existsSync(javac) || !fs.existsSync(java)) continue;
    const probe = spawnSync(javac, ['-version'], { encoding: 'utf8', timeout: 15000 });
    if (probe.status === 0) {
      const version = spawnSync(java, ['-version'], { encoding: 'utf8', timeout: 15000 });
      return {
        javac,
        java,
        javacVersion: String(probe.stdout + probe.stderr).trim().split('\n')[0],
        javaVersion: String(version.stdout + version.stderr).trim().split('\n')[0],
      };
    }
  }
  return null;
}

// 1. G-03 Java client 实测
const jdk = resolveJdk();
let javaRun = { ok: false, skipped: !jdk };
if (jdk) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s11-java-'));
  try {
    const javaFile = path.join(ROOT, 'core/packages/kernel/sdk/clients/java/PetriKernelClient.java');
    const compiled = spawnSync(jdk.javac, ['-d', tmp, javaFile], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    const store = path.join(tmp, 'store.json');
    const main = `import java.util.*;
public class Main {
  public static void main(String[] args) throws Exception {
    PetriKernelClient client = new PetriKernelClient("node", ${JSON.stringify(path.join(ROOT, 'core/packages/kernel-cli/cli.js'))}, Arrays.asList("--auto-approve", "--store", ${JSON.stringify(store)}));
    System.out.println(client.describe());
    char q = '"';
    String taskJson = "{" + q + "id" + q + ":" + q + "java-s11" + q + "," + q + "goal" + q + ":" + q + "echo java s11" + q + "," + q + "tools" + q + ":[" + q + "echo" + q + "]," + q + "permissions" + q + ":[" + q + "read" + q + "," + q + "write" + q + "]}";
    System.out.println(client.runTask(taskJson));
  }
}`;
    const mainFile = path.join(tmp, 'Main.java');
    fs.writeFileSync(mainFile, main);
    const compiledMain = spawnSync(jdk.javac, ['-cp', tmp, '-d', tmp, mainFile], { cwd: ROOT, encoding: 'utf8', timeout: 60000 });
    const run = compiled.status === 0 && compiledMain.status === 0
      ? spawnSync(jdk.java, ['-cp', tmp, 'Main'], { cwd: ROOT, encoding: 'utf8', timeout: 60000 })
      : { status: 1, stdout: '', stderr: `${compiled.stderr || ''}${compiledMain.stderr || ''}` };
    const lines = String(run.stdout || '').trim().split('\n').filter(Boolean);
    javaRun = {
      ok: compiled.status === 0 && compiledMain.status === 0 && run.status === 0
        && String(lines[0] || '').includes('"ok":true') && String(lines[0] || '').includes('@petri/kernel')
        && String(lines[1] || '').includes('"ok":true') && String(lines[1] || '').includes('echo:echo java s11'),
      javaVersion: jdk.javaVersion,
      javacVersion: jdk.javacVersion,
      describeOk: String(lines[0] || '').includes('"ok":true') && String(lines[0] || '').includes('@petri/kernel'),
      runTaskOk: String(lines[1] || '').includes('"ok":true') && String(lines[1] || '').includes('echo:echo java s11'),
      output: lines[1] ? lines[1].slice(0, 400) : null,
      error: javaRun.error || null,
      stderr: run.stderr || null,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
gate('java_runtime_and_client', javaRun.ok === true,
  `${jdk ? `${jdk.javacVersion} | describe=${javaRun.describeOk} run_task=${javaRun.runTaskOk}` : 'JDK unavailable'}`);

// 2. G-09 protocol v1 in-repo freeze
const freeze = readJson('core/packages/kernel/sdk/protocol.v1.freeze.json');
const schemaSha = crypto.createHash('sha256')
  .update(fs.readFileSync(path.join(ROOT, 'core/packages/kernel/sdk/protocol.v1.schema.json')))
  .digest('hex');
const freezeOk = freeze.status === 'in-repo-frozen-preview'
  && freeze.announced === false
  && freeze.protocolVersion === 1
  && freeze.apiVersion === kernel.sdk.SDK_API_VERSION
  && freeze.kernelContractVersion === kernel.KERNEL_CONTRACT_VERSION
  && freeze.stateSchemaVersion === kernel.state.KERNEL_STATE_SCHEMA_VERSION
  && freeze.descriptionSchemaVersion === kernel.sdk.DESCRIPTION_SCHEMA_VERSION
  && freeze.sdkVersionAtFreeze === kernel.sdk.SDK_VERSION
  && freeze.breakingChangesPolicy === 'major-only'
  && freeze.schemaSha256 === schemaSha
  && /^1\.0\.0-preview\.\d+$/.test(kernel.sdk.SDK_VERSION)
  && kernel.sdk.PROTOCOL_V1_FREEZE.status === 'in-repo-frozen-preview'
  && kernel.sdk.DEPRECATION_POLICY.breakingRequiresMajor === true
  && read('core/packages/kernel/README.md').includes('in-repo-frozen-preview');
gate('protocol_v1_in_repo_freeze', freezeOk,
  `status=${freeze.status} announced=${freeze.announced} protocol=${freeze.protocolVersion} sdk=${kernel.sdk.SDK_VERSION} sha=${schemaSha.slice(0, 16)}`);

// 3. G-10 local OpenAI-compatible endpoint readiness (endpoint pending, no network)
const adapterPath = path.join(ROOT, 'core/packages/kernel-cli/adapters/openai-compatible.js');
const { createOpenAICompatibleProvider } = require(adapterPath);
let configError = null;
try { createOpenAICompatibleProvider({}); } catch (error) { configError = error && error.code; }
const env = { ...process.env };
delete env.KERNEL_CLI_API_KEY;
delete env.KERNEL_CLI_BASE_URL;
delete env.KERNEL_CLI_MODEL;
const cli = spawnSync(process.execPath, [
  path.join(ROOT, 'core/packages/kernel-cli/cli.js'),
  '--provider', 'openai-compatible', '--goal', 'local-smoke-pending-endpoint', '--json',
], { cwd: ROOT, encoding: 'utf8', env, timeout: 30000 });
const endpointProvided = Boolean(process.env.KERNEL_CLI_API_KEY && process.env.KERNEL_CLI_BASE_URL && process.env.KERNEL_CLI_MODEL);
gate('provider_local_smoke_readiness',
  typeof createOpenAICompatibleProvider === 'function'
  && configError === 'provider_config_missing'
  && cli.status === 1 && /provider_config_missing/.test(String(cli.stderr || '') + String(cli.stdout || '')),
  `adapter=ready configError=${configError} cliStatus=${cli.status} endpointProvided=${endpointProvided} networkExecuted=false`);

// 4. G-04 no publish boundary
const packageDirs = ['core/packages/kernel', 'core/packages/kernel-adapters', 'core/packages/kernel-cli', 'core/packages/kernel-sdk-ts'];
const packageChecks = packageDirs.map((dir) => {
  const pkg = readJson(`${dir}/package.json`);
  return pkg.private === true && pkg.publishConfig === undefined;
});
const rootPkg = readJson('package.json');
const publishScripts = Object.entries(rootPkg.scripts || {})
  .filter(([, script]) => /\bnpm\s+publish\b|\bgh\s+release\b/.test(String(script)))
  .map(([name]) => name);
gate('g04_no_publish_confirmed', packageChecks.every(Boolean) && publishScripts.length === 0,
  `privatePackages=${packageChecks.filter(Boolean).length}/${packageDirs.length} publishScripts=${publishScripts.length} externalPublishExecuted=false`);

const evidence = {
  schemaVersion: 1,
  kind: 'kernel-sdk-s11-evidence',
  generatedAt: new Date().toISOString(),
  decisions: {
    G03: { choice: 'install JDK then run javac + kernel-cli --protocol smoke', status: javaRun.ok ? 'verified' : 'blocked', runtime: jdk ? { javac: jdk.javacVersion, java: jdk.javaVersion } : null, result: javaRun },
    G04: { choice: 'A', status: 'confirmed-no-publish', note: '不发布、不建独立仓、保持 private' },
    G09: { choice: 'B', status: 'in-repo-frozen-preview', announced: false, sdkVersion: kernel.sdk.SDK_VERSION, breakingChangesPolicy: freeze.breakingChangesPolicy, freeze },
    G10: { choice: 'C', status: endpointProvided ? 'endpoint-provided-awaiting-order' : 'pending-user-endpoint', endpointProvided, networkExecuted: false, cliConfigFailure: configError },
  },
  gates: {
    allPass: checks.every((c) => c.ok),
    passed: checks.filter((c) => c.ok).length,
    total: checks.length,
    failed: checks.filter((c) => !c.ok).map((c) => c.name),
    items: checks,
  },
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
if (!evidence.gates.allPass) process.exitCode = 1;
