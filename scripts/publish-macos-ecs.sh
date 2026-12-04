#!/usr/bin/env bash
# platform: darwin（macOS 桌面版更新源发布；Linux ECS 侧由 nginx 提供静态服务）
# Petri Desktop — 发布 macOS 更新包到阿里云 ECS 静态源（www.biof3.com/updates/macos/）。
#
# 与 OSS 方案的区别：ECS 走 SSH/scp（复用 ~/.ssh/config 的 aliyun 别名），
# 不需要 OSS AccessKey；证书复用 ECS 上 acme.sh 的 biof3.com 正规证书。
#
# 安全顺序（与 OSS 方案一致）：先传带版本号的不变文件（DMG / checksums），
# 最后原子传 latest-mac.yml 清单——避免客户端看到半发布状态。
#
# 用法：
#   bash scripts/publish-macos-ecs.sh --dry-run     # 预览将上传的对象与顺序
#   bash scripts/publish-macos-ecs.sh               # 执行上传
# 环境变量：
#   PETRI_ECS_HOST   SSH 别名（默认 aliyun）
#   PETRI_ECS_ROOT   远端 docroot（默认 /var/www/petri-updates/macos）
#   PETRI_FEED_URL   客户端 feed URL（默认 https://www.biof3.com/updates/macos/）

set -euo pipefail
cd "$(dirname "$0")/.." || exit 2

DRY_RUN=0
if [[ "${1:-}" == "--dry-run" ]]; then DRY_RUN=1; fi

ECS_HOST="${PETRI_ECS_HOST:-aliyun}"
ECS_ROOT="${PETRI_ECS_ROOT:-/var/www/petri-updates/macos}"
FEED_URL="${PETRI_FEED_URL:-https://www.biof3.com/updates/macos/}"

VERSION="$(node -e "process.stdout.write(require('./package.json').version)")"
DMG_ARM64="dist/Petri-${VERSION}-arm64.dmg"
DMG_X64="dist/Petri-${VERSION}-x64.dmg"
MANIFEST="dist/latest-mac.yml"
CHECKSUMS="dist/SHA256SUMS-mac-${VERSION}.txt"

echo "[publish-ecs] version=$VERSION feed=$FEED_URL"
echo "[publish-ecs] host=$ECS_HOST root=$ECS_ROOT"

for f in "$DMG_ARM64" "$DMG_X64" "$MANIFEST"; do
  [[ -f "$f" ]] || { echo "[publish-ecs] MISSING $f — 先跑 npm run build:mac" >&2; exit 1; }
done

# 生成 SHA256 清单（发布文件之一）——两个架构都登记，供人工校验
( cd dist && shasum -a 256 "$(basename "$DMG_ARM64")" "$(basename "$DMG_X64")" > "$(basename "$CHECKSUMS")" )

# 校验 manifest 中每个架构条目的 sha512/size 与本地 DMG 一致（fail-closed）
# BLOCK-522：旧版只取 files[] 第一个 url 并与 arm64 比，electron-builder 把 x64 放首位时恒红。
node -e '
const fs=require("fs"),crypto=require("crypto");
const m=fs.readFileSync(process.argv[1],"utf8");
const entries=[...m.matchAll(/^\s*- url:\s*(\S+)\n\s+sha512:\s*(\S+)\n\s+size:\s*(\d+)$/gm)]
  .map((x)=>({url:x[1],sha:x[2],size:Number(x[3])}));
if(entries.length<2) throw new Error("manifest needs both arch entries, got "+entries.length);
for(const e of entries){
  const buf=fs.readFileSync(process.argv[2]+"/"+e.url);
  const actual=crypto.createHash("sha512").update(buf).digest("base64");
  if(actual!==e.sha) throw new Error("manifest sha512 mismatch: "+e.url);
  if(buf.length!==e.size) throw new Error("manifest size mismatch: "+e.url);
  console.log("[publish-ecs] manifest OK: "+e.url+" size="+buf.length);
}
' "$MANIFEST" "dist"

echo "[publish-ecs] UPLOAD ORDER (atomic):"
echo "  1. $DMG_ARM64"
echo "  2. $DMG_X64"
echo "  3. $CHECKSUMS"
echo "  4. $MANIFEST  (last — clients read this to discover updates)"

if [[ "$DRY_RUN" == "1" ]]; then
  echo "[publish-ecs] DRY RUN — 未执行上传"
  exit 0
fi

# 确认 SSH 可达（BatchMode 免交互，失败即停）
ssh -o BatchMode=yes -o ConnectTimeout=10 "$ECS_HOST" "test -d '$ECS_ROOT'" \
  || { echo "[publish-ecs] SSH/docroot 不可达" >&2; exit 1; }

# 1) 两个架构的 DMG（带版本号，可长缓存）——x64 不能漏，否则 x64 客户端 404
scp -o BatchMode=yes "$DMG_ARM64" "${ECS_HOST}:${ECS_ROOT}/"
scp -o BatchMode=yes "$DMG_X64" "${ECS_HOST}:${ECS_ROOT}/"
# 2) SHA256 清单
scp -o BatchMode=yes "$CHECKSUMS" "${ECS_HOST}:${ECS_ROOT}/"
# 3) latest-mac.yml 原子最后上传（先临时名再 mv，避免半文件被读到）
scp -o BatchMode=yes "$MANIFEST" "${ECS_HOST}:${ECS_ROOT}/latest-mac.yml.tmp"
ssh -o BatchMode=yes "$ECS_HOST" "mv -f '${ECS_ROOT}/latest-mac.yml.tmp' '${ECS_ROOT}/latest-mac.yml'"

echo "[publish-ecs] 上传完成。验证："
echo "  curl -sI $FEED_URL/latest-mac.yml"
curl -s --noproxy '*' -o /dev/null -w "  latest-mac.yml => HTTP %{http_code}\n" --max-time 10 "${FEED_URL}latest-mac.yml"
curl -s --noproxy '*' -o /dev/null -w "  arm64 DMG => HTTP %{http_code}\n" --max-time 15 "${FEED_URL}$(basename "$DMG_ARM64")"
curl -s --noproxy '*' -o /dev/null -w "  x64 DMG => HTTP %{http_code}\n" --max-time 15 "${FEED_URL}$(basename "$DMG_X64")"
echo "[publish-ecs] complete"
