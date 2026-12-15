"use strict";

// 更新说明/更新日志单源：docs/releases/v<version>.md ↔ latest-*.yml releaseNotes。
// 主题：更新面板可读的说明来自发布清单（electron-updater 同字段），清单由发布说明文档注入；
// 版本不符/非法控制字符/超长文本在此收口，不把不可信内容原样透给 UI。

const RELEASE_NOTES_MAX_CHARS = 1200;

function normalizeReleaseNotes(raw, maxChars = RELEASE_NOTES_MAX_CHARS) {
  const cleaned = String(raw == null ? "" : raw)
    .replace(/\r\n?/g, "\n")
    .split("")
    .filter((char) => {
      const code = char.codePointAt(0);
      return code === 9 || code === 10 || (code >= 32 && code !== 127);
    })
    .join("")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const limit = Math.max(1, Number(maxChars) || RELEASE_NOTES_MAX_CHARS);
  if (cleaned.length <= limit) return cleaned;
  return `${cleaned.slice(0, limit - 1).trimEnd()}…`;
}

function extractReleaseNotes(yamlText) {
  const source = String(yamlText == null ? "" : yamlText).replace(/\r\n?/g, "\n");
  const lines = source.split("\n");
  let blockMode = false;
  let blockIndent = null;
  const collected = [];
  for (const line of lines) {
    if (!blockMode) {
      const match = line.match(/^releaseNotes\s*:\s*(.*)$/);
      if (!match) continue;
      const inline = match[1].trim();
      if (/^[|>][+-]?$/.test(inline)) {
        blockMode = inline.startsWith(">") ? "fold" : "literal";
        continue;
      }
      if (!inline) return "";
      let value = inline;
      if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
        value = value.slice(1, -1);
      }
      return normalizeReleaseNotes(value);
    }
    if (!line.trim()) {
      collected.push("");
      continue;
    }
    if (!/^\s/.test(line)) break;
    if (blockIndent === null) blockIndent = (line.match(/^\s*/) || [""])[0].length;
    const indent = (line.match(/^\s*/) || [""])[0].length;
    if (indent < blockIndent) break;
    collected.push(line.slice(blockIndent));
  }
  while (collected.length) {
    const last = collected.pop();
    if (last.trim()) {
      collected.push(last);
      break;
    }
  }
  if (!collected.length) return "";
  const joined = blockMode === "fold" ? collected.join(" ") : collected.join("\n");
  return normalizeReleaseNotes(joined);
}

function parseReleaseDoc(markdown) {
  const source = String(markdown == null ? "" : markdown).replace(/\r\n?/g, "\n");
  const lines = source.split("\n");
  const heading = lines.find((line) => /^#\s+/.test(line)) || "";
  const versionMatch = heading.match(/v(\S+)\s*$/i);
  if (!versionMatch) throw new Error("发布说明缺少版本标题（# Petri Desktop vX.Y.Z）");
  const version = versionMatch[1];
  const pick = (label) => {
    const match = source.match(new RegExp(`^${label}[：:]\\s*(.+)$`, "m"));
    return match ? match[1].trim() : "";
  };
  const bullets = [];
  let inScope = false;
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      inScope = /本版范围|候选范围|更新内容/.test(line);
      continue;
    }
    if (!inScope) continue;
    const match = line.match(/^\s*[-*]\s+(.+)$/);
    if (match) bullets.push(match[1].trim());
  }
  if (!bullets.length) throw new Error(`发布说明缺少本版范围要点：v${version}`);
  const notes = normalizeReleaseNotes(bullets.map((item) => `- ${item}`).join("\n"));
  return {
    version,
    date: pick("发布日期"),
    status: pick("状态"),
    channel: pick("渠道"),
    bullets,
    notes,
  };
}

function injectReleaseNotes(yamlText, docMarkdown) {
  const source = String(yamlText == null ? "" : yamlText).replace(/\r\n?/g, "\n");
  const versionLine = source.match(/^version:\s*(.+)$/m);
  if (!versionLine) throw new Error("更新清单缺少 version");
  const manifestVersion = String(versionLine[1]).trim().replace(/^['"]|['"]$/g, "");
  const doc = parseReleaseDoc(docMarkdown);
  if (manifestVersion !== doc.version) {
    throw new Error(`版本不一致：清单 ${manifestVersion} != 发布说明 ${doc.version}`);
  }
  const lines = source.replace(/\n+$/, "").split("\n");
  const filtered = [];
  let skippingBlock = false;
  for (const line of lines) {
    if (skippingBlock) {
      if (line.trim() === "" || /^\s/.test(line)) continue;
      skippingBlock = false;
    }
    const match = line.match(/^releaseNotes\s*:\s*(.*)$/);
    if (match) {
      if (/^[|>][+-]?$/.test(match[1].trim())) skippingBlock = true;
      continue;
    }
    filtered.push(line);
  }
  const block = ["releaseNotes: |", ...doc.notes.split("\n").map((line) => `  ${line}`)];
  return `${filtered.join("\n")}\n${block.join("\n")}\n`;
}

module.exports = {
  extractReleaseNotes,
  parseReleaseDoc,
  injectReleaseNotes,
};
