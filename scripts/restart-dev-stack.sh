#!/usr/bin/env bash
# platform: windows（BLOCK-104 P4 双端同形门；当前实现含 taskkill/PowerShell 链——Mac 侧等价脚本待补，BLOCK-88 P4 教训在案）
# restart-dev-stack.sh — BLOCK-77 P4 phase2 编排：干净重启 dev 栈并等就绪。
# vite（:3000）：历史假设「跨重启长活、本脚本不杀不拉」——2026-09-22 与 2026-10-09
# 两次实案证明该假设失配时（vite 从未启动/被清场误杀）脚本照常「就绪」但窗口黑屏
#（ERR_CONNECTION_REFUSED :3000），后端探针全绿造成「测试绿/屏幕黑」双面假象。
# 同类第二次 → 按治理纪律转机械门禁（BLOCK-155 收官沉淀，用户裁决「3000 和 3001 都启动」）：
#   ① vite 缺席时本脚本自动拉起（frontend npm run dev）并等 :3000 就绪后才启 Electron；
#   ② READY 判定纳入 :3000=200（pages+api+vite 三面齐才算就绪）。
# 人工恢复路径（脚本外的栈）：cd frontend && npm run dev → 等 :3000 监听 → 主窗
# **显式** location.href='http://localhost:3000/'（chrome 错误页上 location.reload 无效）。
# 2026-09-11 沉淀（当次踩坑三连）：
#   1) detached backend 会逃逸 electron 树杀 → 必须 kill 3001 监听者（僵尸）；
#   2) dev 栈数据面在 PETRI_DB_PATH / PETRI_LOCAL_DATA_DIR（.petri-dev-user-data/data），
#      不带 env 重启会连到默认空库（BLOCK-79 环境事实的环境变量版）；
#   3) cmd.exe .cmd 必须 CRLF（LF 会炸），改用 PowerShell Start-Process 直启 node。
set -u
cd "$(dirname "$0")/.." || exit 2

# 5) taskkill 参数必须走 MSYS_NO_PATHCONV=1 + 单斜杠（2026-09-14 实测沉淀）：
#    Git Bash 下 `taskkill //IM x //F` 会把 `//IM` 原样传给原生程序 → 
#    「错误: 无效参数/选项 - '//IM'」→ **杀进程整段静默空操作**（旧 Electron 实例
#    仍持单实例锁 → 新实例起来即退 → 本脚本看起来"重启成功"其实什么都没发生，
#    最后必然 TIMEOUT）。加 MSYS_NO_PATHCONV=1 后 `/IM` /`/F` 原样透传，行为正确。
taskkill_ms() { MSYS_NO_PATHCONV=1 taskkill "$@" >/dev/null 2>&1 || true; }
taskkill_ms /IM electron.exe /F
occ=$(netstat -ano | grep ':3001' | grep LISTENING | awk '{print $5}' | head -1)
if [ -n "${occ:-}" ]; then echo "kill stale backend on 3001 (pid $occ)"; taskkill_ms /PID "$occ" /F; fi
CDP_PORT="${PETRI_DEV_CDP_PORT:-9222}"
occ9=$(netstat -ano | grep ":${CDP_PORT}" | grep LISTENING | awk '{print $5}' | head -1)
if [ -n "${occ9:-}" ]; then echo "kill stale cdp on ${CDP_PORT} (pid $occ9)"; taskkill_ms /PID "$occ9" /F; fi
sleep 2
# 6) 清场后置断言：杀没生效则重试等待（Windows 释放 socket 有秒级延迟——
#    2026-09-21 深夜实测：taskkill 成功后端口仍 LISTENING 数秒，2s 内断言即误报
#    「幽灵端口」；改为最多 30s 逐秒重试，超时仍占用才 ABORT）。
for p in 3001 "${CDP_PORT}"; do
  cleared=""
  for i in $(seq 1 30); do
    left=$(netstat -ano | grep ":$p" | grep LISTENING | head -1 || true)
    if [ -z "$left" ]; then cleared=1; break; fi
    sleep 1
  done
  if [ -z "$cleared" ]; then
    if [ "$p" = "${CDP_PORT}" ]; then
      # CDP 是辅助调试口（非用户面）：清不掉（会话级继承句柄幽灵）时自动换
      # 下一个空闲端口继续启动，不 ABORT——3001 才是硬性清场对象。
      CDP_PORT=$((p + 1))
      echo "WARN: CDP port $p 清不掉（继承句柄幽灵），改用 $CDP_PORT"
      export PETRI_DEV_CDP_PORT="$CDP_PORT"
    else
      left=$(netstat -ano | grep ":$p" | grep LISTENING | head -1 || true)
      echo "ABORT: port $p still held after kill — 清场失败，拒绝继续（$left）"; exit 3
    fi
  fi
done

# BLOCK-165 — 仓库根自定位（去本机绝对路径硬编码，OSS 化后任何克隆位置可用）。
# 2026-10-11 残留清扫：旧名 .biof3-dev-user-data 回退分支退役（用户裁决删除旧目录，
# 数据面唯一收敛 .petri-dev-user-data——DB/.petri-secrets/证书全以新名为准；
# ecs-petri.crt 若需跨端 CA 信任，按 dev-infra SKILL「端口与后端实例纪律」第 6 条重新拷入新目录）。
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UD="$ROOT/.petri-dev-user-data"
FNMR="/c/Users/Admin/AppData/Roaming/fnm/node-versions/v24.20.0/installation"
[ -d "$FNMR" ] && export PATH="$FNMR:$PATH"
WROOT="$(cygpath -w "$ROOT" 2>/dev/null || echo "$ROOT")"
if [ -d "$FNMR" ]; then
  WFNM="$(cygpath -w "$FNMR" 2>/dev/null || echo "$FNMR")"
  NODE_EXE="$WFNM\\node.exe"
  NPM_EXE="$WFNM\\npm.cmd"
else
  NODE_EXE='node.exe'
  NPM_EXE='npm.cmd'
fi
export PETRI_DB_PATH="$UD/data/petri.db"
export PETRI_LOCAL_DATA_DIR="$UD/data"
# BLOCK-85 双真机 — 跨端公网门自签证书 CA 信任（后端 fetch 8442/8443 必须；
# 证书=ECS /etc/nginx/ssl/petri.crt 的本机拷贝。忘设=重启后跨端互访突然全断
# DEPTH_ZERO_SELF_SIGNED_CERT，见 dev-infra SKILL「端口与后端实例纪律」第 6 条）
# BLOCK-110-JEV — 决策 API 凭据注入（key 不入仓；文件在 gitignored 区，用户裁决
# 「key 暂保留后续轮换」，替换时只改 jev.env 并重启后端）。缺文件静默跳过。
# 部署密钥（.petri-secrets，env 格式，gitignored——「不要 commit 到 git」）。
# BLOCK-150 加映：AI key 已不进后端凭据链（用户裁决「杜绝走 env 显式设置」——
# 设置页 credential store 是唯一来源，见 helpers/ai-settings.js getApiKey）；本文件
# 仅保留非 AI 用途（NODE_EXTRA_CA_CERTS 等）与 OPENAI_COMPATIBLE_* 渠道端点。
if [ -f "$UD/.petri-secrets" ]; then
  set -a
  . "$UD/.petri-secrets"
  set +a
  echo "deploy secrets: .petri-secrets sourced"
fi
# BLOCK-116 P5 — 决策模型供给（端点/Key/模型）已迁移至 .petri-dev-user-data/data/decision-config.json
# （设置页「决策原语→模型接口」可视管理；用户裁决取消 env 依赖）。
# 如需应急回退：恢复 .petri-dev-user-data/jev.env.bak-by-user-request 并取消下方注释。
# if [ -f "$UD/jev.env" ]; then
#   set -a
#   . "$UD/jev.env"
#   set +a
#   echo "block110: jev.env loaded (TYPESAFE_API_KEY present)"
# fi
if [ -f "$UD/ecs-petri.crt" ]; then
  export NODE_EXTRA_CA_CERTS="$(cygpath -w "$UD/ecs-petri.crt" 2>/dev/null || echo "$UD/ecs-petri.crt")"
  echo "block85: NODE_EXTRA_CA_CERTS set (ecs-petri.crt)"
fi
# BLOCK-95 三开关 2026-09-18 已翻默认开（feature-flags.js 单一真相 + 设置页 UI-403）。
# 此处只透传调用方覆盖：=1/=0 强制开/关（kill-switch）；留空=走默认（现在默认开）。
export PETRI_SERVER_HISTORY_ASSEMBLY="${PETRI_SERVER_HISTORY_ASSEMBLY:-}"
export PETRI_SESSION_COMPACTION="${PETRI_SESSION_COMPACTION:-}"
if [ -n "${PETRI_SERVER_HISTORY_ASSEMBLY}" ]; then echo "block95: env override PETRI_SERVER_HISTORY_ASSEMBLY=${PETRI_SERVER_HISTORY_ASSEMBLY}"; fi
if [ -n "${PETRI_SESSION_COMPACTION}" ]; then echo "block95: env override PETRI_SESSION_COMPACTION=${PETRI_SESSION_COMPACTION}"; fi


# -WindowStyle Minimized（最小化的是 node 控制台；Electron GUI 正常显示）。
# 禁止 Hidden：hidden 启动会让页面 visibilityState=hidden，Chromium 冻结视口
# （实测 949px）并触发懒渲染跳过——左栏 projectTree 不渲染，验收断言全歪。
# 4) 必须剥离 ELECTRON_RUN_AS_NODE —— 该变量一旦进环境，electron 二进制退化成纯 node，
#    require('electron') 返路径串、app 变 undefined → main.js:148 requestSingleInstanceLock 崩。
#    Start-Process 从当前 shell 继承环境，故此处显式清掉（PowerShell -Environment 不可用，改用 Remove-Item Env:）。
if [ -n "${ELECTRON_RUN_AS_NODE:-}" ]; then unset ELECTRON_RUN_AS_NODE; echo "stripped leaked ELECTRON_RUN_AS_NODE from env"; fi

# 9) Windows 环境常见「同名不同大小写」的变量（NO_PROXY 与 no_proxy、HTTP_PROXY 与
#    http_proxy…）。PowerShell 5.1 的 Start-Process 重建子进程环境时用大小写敏感
#    字典，撞上重复键直接抛 "Item has already been added" → Electron 根本没被拉起，
#    脚本照旧轮询到 TIMEOUT（2026-10-18 实测：宿主 shell 注入小写副本时必现）。
#    拉起子进程前把重复项收敛成大写那份；只有小写存在的环境原样保留。
dedupe_env_case() {
  local name upper dropped=""
  for name in $(compgen -v | tr '[:upper:]' '[:lower:]' | sort -u); do
    case "$name" in *[!a-z0-9_]*) continue ;; esac
    upper=$(printf '%s' "$name" | tr '[:lower:]' '[:upper:]')
    [ "$name" = "$upper" ] && continue
    if [ -n "${!name+set}" ] && [ -n "${!upper+set}" ]; then
      unset "$name" 2>/dev/null || true
      dropped="$dropped $name"
    fi
  done
  if [ -n "$dropped" ]; then echo "env-dedupe: dropped lower-case duplicates:${dropped}"; fi
}
dedupe_env_case

# BLOCK-155 收官沉淀（2026-10-09 实案，同类第二次）——vite(:3000) 保障前置：
# 缺席时自动拉起并等就绪，**之后才启 Electron**（避免主窗在 vite 起来前加载落进
# chrome 错误页——错误页 location.reload 无效，只能显式重导航）。
vite_code=$(curl -s -m 5 http://127.0.0.1:3000/ -w '\n%{http_code}' 2>/dev/null | tail -n1)
if [ "${vite_code}" != "200" ]; then
  echo "vite(:3000) not responding (code=${vite_code:-000}) - starting frontend dev server"
  powershell -NoProfile -Command "Start-Process -FilePath '$NPM_EXE' -ArgumentList 'run','dev' -WorkingDirectory '$WROOT\\frontend' -WindowStyle Minimized"
  vite_ok=""
  for vi in $(seq 1 30); do
    sleep 2
    vc=$(curl -s -m 5 http://127.0.0.1:3000/ -w '\n%{http_code}' 2>/dev/null | tail -n1)
    if [ "${vc}" = "200" ]; then vite_ok=1; echo "vite ready (t+$((vi*2))s)"; break; fi
  done
  if [ -z "${vite_ok}" ]; then
    echo "ABORT: vite(:3000) 未能就绪: 继续启动只会得到黑屏窗口(见文件头黑屏纪律), 先修前端栈"; exit 4
  fi
fi
# PETRI_DEV_ELECTRON_ARGS 透传（与 scripts/dev-electron.js 同名旋钮）：本机安全软件
# 拦截 Chromium 沙箱时，Electron 会在创建 window 前即崩（0x80000003），此时
# `PETRI_DEV_ELECTRON_ARGS="--no-sandbox" bash scripts/restart-dev-stack.sh` 仍能起栈
# （临时降级：渲染进程失去沙箱，只作排障/取证用）。见 docs/AUDIT-LOG.md C-35。
PS_ELECTRON_ARGS="'node_modules\\electron\\cli.js','.','--dev','--remote-debugging-port=${CDP_PORT}'"
for extra_arg in ${PETRI_DEV_ELECTRON_ARGS:-}; do
  PS_ELECTRON_ARGS="${PS_ELECTRON_ARGS},'${extra_arg}'"
done
powershell -NoProfile -Command "Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue; Start-Process -FilePath '$NODE_EXE' -ArgumentList ${PS_ELECTRON_ARGS} -WorkingDirectory '$WROOT' -WindowStyle Minimized -RedirectStandardOutput '$WROOT\\.dev-stack-live.log' -RedirectStandardError '$WROOT\\.dev-stack-err.log'"
echo "start dispatched"

for i in $(seq 1 36); do
  sleep 5
  pages=$(curl -s -m 10 http://127.0.0.1:${CDP_PORT}/json/list 2>/dev/null | grep -c '"type": "page"' || true)
  # 7) 就绪判定不许带 `-o /dev/null`（2026-09-14 实测沉淀）：本机 Git Bash 下
  #    `curl -o /dev/null` exit=23（写 NUL 失败）→ 配合 `|| echo 000` 会把结果拼成
  #    `200000`，于是 `= "200"` 永不成立 → 明明就绪也必然 TIMEOUT。改为读末行 http_code。
  code=$(curl -s -m 10 -H 'Authorization: Bearer desktop-local' 'http://127.0.0.1:3001/api/data/projects' -w '\n%{http_code}' 2>/dev/null | tail -n1)
  vite=$(curl -s -m 8 http://127.0.0.1:3000/ -w '\n%{http_code}' 2>/dev/null | tail -n1)
  echo "t+$((i*5))s pages=${pages} api=${code} vite=${vite}"
  if [ "${pages:-0}" -ge 1 ] 2>/dev/null && [ "${code}" = "200" ] && [ "${vite}" = "200" ]; then
    # 数据面对账：连到的库必须非空（防再次连错库）
    n=$(curl -s -m 10 -H 'Authorization: Bearer desktop-local' 'http://127.0.0.1:3001/api/data/projects' | grep -o '"id"' | wc -l)
    echo "projects in api response: ${n}"
    if [ "${n:-0}" -ge 1 ] 2>/dev/null; then echo READY; exit 0; fi
    echo "WARN: api up but projects empty — wrong DB?"; exit 1
  fi
done
echo TIMEOUT
echo "hint: 先看 $WROOT/.dev-stack-err.log 与 .dev-stack-live.log。若 Electron 在创建窗口前就崩"
echo "      （0x80000003 / Chromium CHECK），多半是本机安全软件拦了 Chromium 沙箱："
echo "      先确认 'npx electron --version' 是否也崩；是则临时 PETRI_DEV_ELECTRON_ARGS=\"--no-sandbox\" 重跑本脚本（降级）。"
exit 1
