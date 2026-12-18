// MAIN-REPO-EXTRACT E2：兼容 adapter — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
// 宿主注入：可信帧 origin（local-request-boundary 单源）+ 帧导航裁决（security-boundaries 单源）+ genui scheme。
// 事实约束（BLOCK-168 P1-A 全参位实测）：`preventDefault` 对子框导航无效，所以这里**不假装能拦**——
// 只把 M5 判据 `adjudicateFrameNavigation` 接成「分级 + 告警」，供 security-hardening 三路侦测消费。
const { classifySubframeNavigation: classify } = require("../../host/packages/electron-security/src/subframe-navigation.js");

function trustedFrameOrigins() {
  const { resolveCore } = require('./core-utils');
  const { trustedDesktopOrigins } = require(resolveCore('shared-backend', 'core/local-request-boundary'));
  return trustedDesktopOrigins();
}

function classifySubframeNavigation(urlText) {
  const { resolveCore } = require('./core-utils');
  const { adjudicateFrameNavigation } = require(resolveCore('server', 'agent-tools', 'security-boundaries'));
  return classify(urlText, {
    genUiScheme: 'petri-genui',
    trustedOrigins: [...trustedFrameOrigins()],
    adjudicateFrameNavigation,
  });
}

module.exports = { classifySubframeNavigation };
