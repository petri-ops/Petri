'use strict';

/**
 * helpers/trust/trust-overview.js — UPG-P1-05 信任概览（只读、无密钥）。
 *
 * 汇总用户能看见的三类信任边界（全部来自既有真源，不新建第二套状态）：
 *   ① 出网记录：web_search/web_fetch 审计 JSONL + 记忆出网审计表；
 *   ② 凭据管理：哪些渠道已配置（仅布尔状态，绝不返回密钥值）；
 *   ③ 权限/沙箱说明：工具契约 2.0 分级计数（只读自动/写入审批/破坏确认）+ 边界说明。
 */

const { listMemoryOutbound } = require('../memory/memory-outbound');

function readWebAudit(limit = 50) {
  try {
    const { readAuditTail } = require('../../agent-tools/web-tools');
    return typeof readAuditTail === 'function' ? readAuditTail(limit) : [];
  } catch {
    return [];
  }
}

function readCredentialsSummary() {
  try {
    const aiSettings = require('../ai-settings');
    const settings = aiSettings.getAiSettings() || {};
    const status = settings.credential_status && typeof settings.credential_status === 'object'
      ? settings.credential_status
      : {};
    const configuredProviders = Object.entries(status)
      .filter(([, configured]) => configured === true)
      .map(([provider]) => provider);
    const profiles = (Array.isArray(settings.model_profiles) ? settings.model_profiles : []).map((profile) => {
      const ref = String(profile && profile.credentialRef || '');
      const id = ref.includes(':') ? ref.slice(ref.indexOf(':') + 1) : (profile && profile.provider) || '';
      let hasCredential = false;
      try { hasCredential = Boolean(id && typeof aiSettings.getApiKey === 'function' && aiSettings.getApiKey(id)); } catch { hasCredential = false; }
      return {
        id: profile && profile.id || null,
        label: profile && profile.label || null,
        provider: profile && profile.provider || null,
        model: profile && profile.model || null,
        hasCredential,
      };
    });
    return {
      backend: settings.credential_backend || 'file',
      configuredProviders,
      profilesConfigured: profiles.filter((p) => p.hasCredential).length,
      profilesTotal: profiles.length,
      profiles,
      note: '仅展示凭据配置状态（布尔值），不返回任何密钥内容；凭据由本机 credential store 单独保存，模型设置页管理。',
    };
  } catch {
    return { backend: 'unknown', configuredProviders: [], profilesConfigured: 0, profilesTotal: 0, profiles: [], note: '凭据状态不可读' };
  }
}

function readPermissionsSummary() {
  const tiers = { readAuto: 0, writeApproval: 0, destructiveConfirm: 0 };
  let total = 0;
  try {
    const contractV2 = require('../../agent-tools/tool-contract-v2');
    const { TOOL_DEFS } = require('../../agent-tools/tool-defs');
    for (const def of TOOL_DEFS) {
      const name = def && def.function && def.function.name;
      if (!name) continue;
      const c = contractV2.getToolContractV2(name);
      if (!c) continue;
      total += 1;
      if (c.permission.destructive) tiers.destructiveConfirm += 1;
      else if (c.permission.readOnly && !c.permission.needsApproval) tiers.readAuto += 1;
      else tiers.writeApproval += 1;
    }
  } catch { /* 契约不可用：计数保持 0，不伪造 */ }
  return {
    total,
    tiers,
    note: '三档审批分级：只读自动放行 / 写入按策略审批 / 破坏级强制确认（+ 用户规则 first-match）；policy 层为权威执行闸。',
  };
}

function buildTrustOverview({ userId = null, sqlite = null } = {}) {
  let dbSqlite = sqlite;
  if (!dbSqlite) {
    try { dbSqlite = require('../../db').getDatabase(); } catch { dbSqlite = null; }
  }
  const webAudit = readWebAudit(50);
  const memoryAudit = userId ? listMemoryOutbound(dbSqlite, userId, 50) : [];
  let memoryTotal = memoryAudit.length;
  try {
    if (userId && dbSqlite) {
      const row = dbSqlite.prepare('SELECT COUNT(*) AS n FROM memory_outbound_audit WHERE user_id = ?').get(String(userId));
      memoryTotal = Number(row && row.n) || memoryTotal;
    }
  } catch { /* 计数失败：用尾部条数 */ }
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    localFirst: true,
    outbound: {
      web: webAudit,
      webCount: webAudit.length,
      memory: memoryAudit,
      memoryCount: memoryTotal,
      note: '出网记录只记元信息（工具/主机/状态/字节/目的/规模），不落正文/原文；凭据与密钥不随证据包/配置导出。',
    },
    credentials: readCredentialsSummary(),
    permissions: readPermissionsSummary(),
    sandbox: {
      localFirst: true,
      storage: 'SQLite + 本机文件（数据落本机数据目录；模型 I/O transcript 本地留证）',
      workspaceBoundary: '文件工具限制在项目工作区（相对路径/越界拒绝；写盘走 sha256 乐观锁与审批门）',
      execBoundary: 'workspace_exec 在项目工作区内执行，受审批档位/动态防护/用户规则约束',
      networkBoundary: 'web_search/web_fetch 默认关闭；开启后逐条出网审计；抓取拒绝本机/内网/保留地址并逐跳复检',
      credentialBoundary: '凭据由本机 credential store 单独保存（模型设置页管理），不进入配置导出/证据包/页面返回值',
    },
  };
}

module.exports = {
  buildTrustOverview,
  readCredentialsSummary,
  readPermissionsSummary,
};
