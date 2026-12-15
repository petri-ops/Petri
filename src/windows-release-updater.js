const { createHash } = require("crypto");
const fs = require("fs");
const path = require("path");
const { pipeline } = require("stream/promises");
const { Readable, Transform } = require("stream");
const { compareVersions } = require("./macos-oss-updater");
const { extractReleaseNotes } = require("./release-notes");
const { recordVerifiedDownload, rollbackInfo, rollbackToPrevious } = require("./update-history");

// Windows 应用内更新源（2026-12-05 起）：GitHub Releases latest/download/。
// 与 macOS 同构：清单 latest-win.yml 随 release 发布，与 exe 同域（github.com），
// 相对路径产物 URL 满足 resolveArtifactUrl 同源门。历史 ECS 源（www.biof3.com/updates/windows）已退役。
// env PETRI_WIN_UPDATE_FEED_URL 可覆盖（测试/回滚用）。
const DEFAULT_WIN_FEED_URL = "https://github.com/petri-ops/Petri/releases/latest/download/";

function parseScalar(value) {
  const trimmed = String(value || "").trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseLatestWinYaml(source) {
  const version = source.match(/^version:\s*(.+)$/m)?.[1];
  if (!version) throw new Error("更新清单缺少 version");
  const files = [];
  const pattern =
    /^\s*- url:\s*(.+)\n\s+sha512:\s*(.+)\n\s+size:\s*(\d+)$/gm;
  for (const match of source.matchAll(pattern)) {
    files.push({
      url: parseScalar(match[1]),
      sha512: parseScalar(match[2]),
      size: Number(match[3]),
    });
  }
  if (!files.length) throw new Error("更新清单没有可下载文件");
  return {
    version: parseScalar(version),
    releaseDate: parseScalar(source.match(/^releaseDate:\s*(.+)$/m)?.[1]),
    releaseNotes: extractReleaseNotes(source),
    files,
  };
}

function selectExe(files) {
  const exes = files.filter((file) => file.url.toLowerCase().endsWith(".exe"));
  const selected = exes.find((file) => /-x64\.exe$/i.test(file.url)) || exes[0];
  if (!selected) throw new Error("更新清单没有 x64 的 exe 安装包");
  return selected;
}

function resolveArtifactUrl(feedUrl, relativePath) {
  const feed = new URL(feedUrl);
  const resolved = new URL(relativePath, feed);
  if (feed.protocol !== "https:" || resolved.origin !== feed.origin) {
    throw new Error("更新文件地址不安全");
  }
  const feedPath = feed.pathname.endsWith("/") ? feed.pathname : `${feed.pathname}/`;
  if (!resolved.pathname.startsWith(feedPath)) {
    throw new Error("更新文件地址超出更新目录");
  }
  return resolved.href;
}

function createWindowsReleaseUpdater({
  currentVersion,
  downloadsDir,
  feedUrl = process.env.PETRI_WIN_UPDATE_FEED_URL || DEFAULT_WIN_FEED_URL,
  fetchImpl = globalThis.fetch,
  openPath,
  onProgress = () => {},
}) {
  let pending = null;
  let downloadedPath = null;

  // W6-23（repair-roadmap-2026-12-07）来源保证中间层：打包态 feed 源钉死 github.com/
  // petri-ops/Petri（DNS 劫持到假更新服务器的攻击面收窄到「伪造 github.com 证书」）。
  // env 覆盖仅 dev/测试允许（app.isPackaged 由调用方经 assertOrigin 传入——
  // 打包态 true→env 覆盖被拒；dev/test false→env 覆盖保持灵活性）。
  const isPackaged = process.env.PETRI_UPDATE_PACKAGED === "1";
  if (isPackaged && feedUrl !== DEFAULT_WIN_FEED_URL) {
    throw new Error("打包态更新源不可覆盖（W6-23：来源钉死 github.com/petri-ops/Petri）");
  }

  async function check() {
    const manifestUrl = new URL("latest-win.yml", feedUrl).href;
    const response = await fetchImpl(manifestUrl, {
      headers: { "cache-control": "no-cache" },
    });
    if (!response.ok) throw new Error(`更新源返回 HTTP ${response.status}`);
    const manifest = parseLatestWinYaml(await response.text());
    if (compareVersions(manifest.version, currentVersion) <= 0) {
      pending = null;
      // W6-17（repair-roadmap-2026-12-07）：downloadedPath 不再无条件清空——
      // 此前用户下载完成后、后台轮询 check() 又触发时会把「已下载」状态抹掉
      // → 点安装报「请先下载更新」但安装包实际在磁盘上（审查实测面）。
      // 现保留 downloadedPath（install 用它打开已落盘安装包，与远端版本无关）。
      return { hasUpdate: false };
    }
    const file = selectExe(manifest.files);
    pending = {
      version: manifest.version,
      releaseDate: manifest.releaseDate,
      releaseNotes: manifest.releaseNotes || "",
      file,
      downloadUrl: resolveArtifactUrl(feedUrl, file.url),
    };
    return { hasUpdate: true, info: pending };
  }

  async function download() {
    if (!pending) throw new Error("请先检查更新");
    fs.mkdirSync(downloadsDir, { recursive: true });
    const fileName = path.basename(new URL(pending.downloadUrl).pathname);
    const target = path.join(downloadsDir, decodeURIComponent(fileName));
    const partial = `${target}.part`;
    fs.rmSync(partial, { force: true });
    const response = await fetchImpl(pending.downloadUrl, { redirect: "follow" });
    if (!response.ok || !response.body) {
      throw new Error(`下载更新失败：HTTP ${response.status}`);
    }
    const hash = createHash("sha512");
    let transferred = 0;
    const meter = new Transform({
      transform(chunk, _encoding, callback) {
        transferred += chunk.length;
        hash.update(chunk);
        onProgress({
          ratio: pending.file.size ? transferred / pending.file.size : 0,
          transferred,
          total: pending.file.size,
        });
        callback(null, chunk);
      },
    });
    try {
      await pipeline(
        Readable.fromWeb(response.body),
        meter,
        fs.createWriteStream(partial, { flags: "w" }),
      );
      if (transferred !== pending.file.size) {
        throw new Error("下载文件大小与更新清单不一致");
      }
      if (hash.digest("base64") !== pending.file.sha512) {
        throw new Error("下载文件校验失败，已拒绝安装");
      }
      fs.renameSync(partial, target);
      downloadedPath = target;
      recordVerifiedDownload(downloadsDir, {
        version: pending.version,
        path: target,
        sha512: pending.file.sha512,
        size: pending.file.size,
        arch: "x64",
        downloadedAt: new Date().toISOString(),
      });
      return { path: target };
    } catch (error) {
      fs.rmSync(partial, { force: true });
      throw error;
    }
  }

  async function install() {
    if (!downloadedPath) throw new Error("请先下载更新");
    // 未签名 NSIS 无法静默覆盖运行中的进程；打开安装向导由用户完成替换。
    const error = await openPath(downloadedPath);
    if (error) return { opened: false, error };
    return { opened: true, path: downloadedPath };
  }

  function currentRollbackInfo() {
    return rollbackInfo(downloadsDir, currentVersion, compareVersions);
  }

  async function rollback() {
    return rollbackToPrevious({
      downloadsDir,
      currentVersion,
      compareVersions,
      openPath: async (target) => openPath(target),
    });
  }

  return { check, download, install, rollbackInfo: currentRollbackInfo, rollback };
}

module.exports = {
  createWindowsReleaseUpdater,
  parseLatestWinYaml,
  selectExe,
};
