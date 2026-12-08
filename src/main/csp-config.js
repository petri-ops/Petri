// ============================================================
// CSP configuration
//
// Extracted from src/main.js by SUB-15.1 PHASE 1.
// Original location: src/main.js L683-716 (setupCsp).
//
// Low-risk: reads session.defaultSession only, no shared mutable
// state. mainWindow is passed via parameter injection.
// ============================================================

const { session, webContents } = require("electron");
const { SCHEME: GEN_UI_SCHEME } = require("./gen-ui/scheme");
const { SCHEME: PACK_UI_SCHEME } = require("./pack-ui/scheme");

// L1-5（蓝图 L-55）：本机端口通配（localhost:* / 127.0.0.1:*）收敛到实际 dev 端口
// {3000 vite, 3001 后端}——「任意本机端口可连/可嵌」的放大面移除。dev script-src 仍需
// 'unsafe-inline'（vite react-refresh 前导是内联 module script，无 nonce 注入点；
// nonce 化需动 vite 构建链，retain-with-reason 随 L5/L6 构建面批次处理）。
function buildCspHeader(isDevMode, opts = {}) {
  // BLOCK-511 S4.1 — 端口按实际后端/渲染 Origin 生成；dev CSP 只在「未打包 + isDevMode」时
  // 生效（打包态即使 NODE_ENV=development 也走生产 CSP）。
  const dev = isDevMode && opts.isPackaged !== true;
  const scriptSrc = dev
    ? "script-src 'self' 'unsafe-inline'; "
    : "script-src 'self'; ";
  const backendPort = Number(opts.backendPort) > 0 ? Number(opts.backendPort) : 3001;
  const rendererOrigin = typeof opts.rendererOrigin === 'string' && opts.rendererOrigin
    ? opts.rendererOrigin.replace(/\/$/, '')
    : 'http://localhost:3000';
  const parsedRenderer = (() => { try { return new URL(rendererOrigin); } catch { return null; } })();
  const rendererHost = parsedRenderer ? parsedRenderer.hostname : 'localhost';
  const backendHost = 'localhost';
  const localNet = dev
    ? `${rendererOrigin} http://127.0.0.1:${new URL(rendererOrigin).port || 3000} http://${backendHost}:${backendPort} http://127.0.0.1:${backendPort} ws://${rendererHost}:${new URL(rendererOrigin).port || 3000} ws://${backendHost}:${backendPort} ws://127.0.0.1:${backendPort} `
    : `http://${backendHost}:${backendPort} ws://${backendHost}:${backendPort} `;
  return "default-src 'self'; " +
    scriptSrc +
    "style-src 'self' 'unsafe-inline'; " +
    `img-src 'self' data: blob: http://${backendHost}:${backendPort} ; ` +
    // NEXT-05 — Three.js 文件加载器（GLB/STL/OBJ）经 fetch(blob:) 读本地文件预览；
    // blob: 仅由渲染进程自建，connect-src 放行不回扩网络面。
    "connect-src 'self' blob: " + localNet + "; " +
    // BLOCK-322 P2-05 — 视频产物（转盘 mp4/webm）经 fetch→blob: 交给 <video>：与 GLB/STL/OBJ
    // 预览同一形态。直连跨源的 media 会被 Chromium 的 URL safety check 拒（实测
    // MEDIA_ELEMENT_ERROR: Media load rejected by URL safety check），而 blob: 由渲染进程自建、
    // 不回扩网络面；不放 media-src 时它回落到 default-src 'self'，blob 源会被 CSP 挡下。
    "media-src 'self' blob: ; " +
    "frame-src 'self' " + localNet + " " + GEN_UI_SCHEME + ": " + PACK_UI_SCHEME + ":; " +
    "font-src 'self' data: ; " +
    "worker-src 'self' blob: ; " +
    "object-src 'none'; " +
    // W7-11（repair-roadmap-2026-12-07）：补 base-uri + form-action——此前缺失
    // 意味着 <base> 标签注入可劫持相对 URL 解析（base-uri），<form action> 无 CSP
    // 限制可 POST 到任意外部域（form-action）。
    "base-uri 'self'; " +
    "form-action 'self' " + localNet + " " + GEN_UI_SCHEME + ": " + PACK_UI_SCHEME + ":;";
}

function setupCsp({ isDevMode, backendPort, rendererOrigin, isPackaged }) {
  // BLOCK-166 P3（实机渗透实证，勿回退）：gen-ui 沙箱页自身导航在网络栈层阻断。
  // CSP frame-src 只约束「嵌入子框架的 src」，frame 自身 location 赋值不受它管；
  // will-navigate / will-frame-navigate 对 OOPIF 均不派发（Electron 实测）——
  // OOPIF 导航请求必经 webRequest：发起者 webContents 的 URL 在 petri-genui: 上、
  // 目标是框架导航（mainFrame/subFrame）且目标非 petri-genui 自身 → 一律取消。
  // 规格 §6.5「页面内导航一律阻断」。页内 #fragment 跳转走 scrollIntoView 不发请求。
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    const url = String(details.url || "");
    if (
      url.startsWith(`${GEN_UI_SCHEME}:`)
      || url.startsWith(`${PACK_UI_SCHEME}:`)
      || url.startsWith("blob:")
      || url.startsWith("data:")
    ) {
      callback({});
      return;
    }
    if (details.resourceType === "mainFrame" || details.resourceType === "subFrame") {
      // P3 诊断：观察 OOPIF 导航请求的真实 details 形态（定位后收窄）
      if (!url.startsWith("http://localhost") && !url.startsWith("http://127.0.0.1")) {
        console.log(
          "[security][p3-diag] frame-nav req:",
          JSON.stringify({
            resourceType: details.resourceType,
            webContentsId: details.webContentsId,
            referrer: String(details.referrer || "").slice(0, 50),
            frameUrl: (() => { try { return String(details.frame && details.frame.url || "").slice(0, 50); } catch { return "n/a"; } })(),
            url: url.slice(0, 60),
          }),
        );
      }
      if (typeof details.webContentsId === "number") {
        try {
          const wc = webContents.fromId(details.webContentsId);
          const wcUrl = wc && !wc.isDestroyed() ? String(wc.getURL() || "") : "";
          if (wcUrl.startsWith(`${GEN_UI_SCHEME}:`) || wcUrl.startsWith(`${PACK_UI_SCHEME}:`)) {
            callback({ cancel: true });
            console.log("[security] 沙箱页导航已阻断(webRequest):", url.slice(0, 80));
            return;
          }
        } catch { /* webContents 已销毁则放行给其余策略 */ }
      }
    }
    callback({});
  });
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    // Gen UI 沙箱页自带 per-response CSP（csp.js 全禁面，规格 §6.1）：
    // 应用级 CSP 不得覆盖它；frame-src 对父页放行 petri-genui: 供 iframe 加载。
    if (
      String(details.url || "").startsWith(`${GEN_UI_SCHEME}:`)
      || String(details.url || "").startsWith(`${PACK_UI_SCHEME}:`)
    ) {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [buildCspHeader(isDevMode, { backendPort, rendererOrigin, isPackaged })],
      },
    });
  });
  console.log(
    isDevMode
      ? "[desktop] CSP dev mode (Vite React refresh inline preamble allowed; 127.0.0.1:* whitelisted; petri-genui: frame allowed)"
      : "[desktop] CSP hardened (unsafe-eval disabled)",
  );
}

module.exports = { setupCsp, buildCspHeader };
