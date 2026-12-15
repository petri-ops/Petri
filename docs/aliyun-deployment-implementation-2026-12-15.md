# 阿里云部署实施落档（2026-12-15）

- 工作包：`ALIYUN-DEPLOYMENT-IMPLEMENTATION`（D1–D9 全部按评审推荐 `all_recommended` 执行）
- 前置：本地 protocol 回环验证 `c2ef08713`、阿里云部署边界评审 `5d476cc84`（[`aliyun-deployment-boundary-review-2026-12-15.md`](./aliyun-deployment-boundary-review-2026-12-15.md)）
- 代码提交：`3c220d759`（protocol server D4/D8/D9 + client TLS/幂等）+ `7242d51b0`（client TLS/SNI Host 头修正）+ `03cface0f`（positiveIntEnv lint 修正，最终部署 release）
- 验收证据：[`acceptance/aliyun-deployment-2026-12-15/ALIYUN-DEPLOYMENT-EVIDENCE.json`](../acceptance/aliyun-deployment-2026-12-15/ALIYUN-DEPLOYMENT-EVIDENCE.json) · [`ALIYUN-DEPLOYMENT-EVIDENCE.md`](../acceptance/aliyun-deployment-2026-12-15/ALIYUN-DEPLOYMENT-EVIDENCE.md)
- 冻结边界：protocol v1 schema 未改（SHA-256 `ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483`）；0 新依赖；未 npm publish / 未建独立仓。

## 1. 部署结果

| 项 | 实际值 |
| --- | --- |
| 服务器 | `iZbp13cl15p71npzz3ov4pZ`（公网 `47.110.228.168`，Ubuntu 24.04 x86_64） |
| Node | `v24.24.0` → `/opt/petri/node-v24` → `/opt/petri/node-v24.24.0`（官方 tarball SHA256 校验通过） |
| 代码版本 | `/opt/petri/current` → `/opt/petri/releases/03cface0f`（3.7M，最小运行集：`scripts/kernel-protocol-loopback-server.mjs` + `core/packages` + `core/shared-backend`） |
| 进程 | systemd `petri-kernel-protocol.service`（`User=petri`），`active` / `enabled`，`Restart=on-failure`，`MemoryHigh=192M` / `MemoryMax=256M` |
| 监听 | 仅 `127.0.0.1:47890`（`ss -ltnp` 确认，无公网监听） |
| 状态 | `/var/lib/petri-kernel-protocol/state.json`（`600 petri:petri`）；目录 `750 petri:petri`；backups `700 petri:petri` |
| 模型 | `openai-compatible` · `https://api.deepseek.com` · `deepseek-flash`；仅服务器端 `/etc/petri/kernel-protocol.env`（`600 root:root`）；无 OpenAI/Anthropic fallback |
| 公网入口 | nginx 1.24 · `https://kernel-protocol.petri.internal:443`（独立 SNI 虚拟主机）→ `127.0.0.1:47890`；仅 `/protocol/v1/`；来源白名单 `117.147.47.60/32` + `127.0.0.1`，其余 `deny all` |
| 备份 | `petri-kernel-protocol-backup.timer` `enabled`（每日 03:30，`Persistent=true`，保留 7 份，权限 `600`）；手动触发与解析恢复演练通过 |
| 资源 | 验收快照进程 RSS ≈ 19.7 MiB（`MemoryCurrent=20611072`）；磁盘剩余 8.9G；6 个既有容器全部运行 |
| 既有服务 | 未改动现有 nginx 站点/证书/容器/其他 Node 服务；仅新增 site 并在 `nginx -t` 后 `reload` |

### D2 现实与取舍

预检发现服务器实际为：nginx 占用 `443 / 8442 / 8443 / 8010 / 8011`，`443` 上已有 IP 自签站点与 `biof3.com` 更新站；没有可用的新域名 DNS/公网证书（`kernel.biof3.com` 不解析，acme.sh 仅 `biof3.com`/`www` 证书）。因此采用 **443 独立 SNI 虚拟主机**（`kernel-protocol.petri.internal`）+ 内部 CA/leaf 证书 + 来源 IP 白名单，不改动现有 443 站点，也未使用已被占用的 8443 fallback。代价：客户端需信任仓库内公开 CA 证书并设置 SNI/Host（`servername`）；公网 DNS 与公共 CA 证书待后续有域名时替换。

## 2. 代码改动（`3c220d759` + `7242d51b0`）

- **D4 真实 DeepSeek provider**（`scripts/kernel-protocol-loopback-server.mjs`）：
  - 启动时从服务器 env 读取 `KERNEL_PROTOCOL_MODEL_PROVIDER`（仅允许 `mock` / `openai-compatible`，其他值 fail-fast，不回退 OpenAI/Anthropic）、`KERNEL_PROTOCOL_MODEL_BASE_URL`（严格 `https://api.deepseek.com`）、`KERNEL_PROTOCOL_MODEL`、`KERNEL_PROTOCOL_MODEL_API_KEY`；缺失或非法即退出且只报变量名、不回显值。
  - 复用 `core/packages/kernel-cli/adapters/openai-compatible.js` 的 `createOpenAICompatibleProvider`（带 `AbortSignal.timeout` 模型超时）；错误消息脱敏 token / key / `Bearer` / `sk-*`。
  - key 只在进程内存；不写 stateFile、不打印日志、不进入 `/healthz`、不进任务输出/错误。
- **D8 健康检查与 SSE 心跳**：
  - `GET /healthz`：loopback 直接可访问（非 loopback 需 Bearer）；返回 `ok/status/service/protocolVersion/uptimeSec/stateFileOk/provider{type,model}/auth/heartbeatMs`，无密钥；nginx 不反代该路径（外部 404）。
  - SSE 连接按 `KERNEL_PROTOCOL_SSE_HEARTBEAT_MS`（默认 15000ms）写注释心跳帧 `: heartbeat <ts>`，不占用事件 `seq`，client 忽略注释；终止/断开时清理定时器。
  - capabilities 增加 `healthz`、`sse_heartbeat`、`tool_callback_policy`、`tool_callback_idempotency`。
- **D9 tool callback 规范**：
  - 服务端 `tool_call` 事件新增：`idempotencyKey`（`sha256("v1:<taskId>:<callId>")`）、`permissions: {granted, required}`、`timeoutMs`、`expiresAt`；服务端策略按 `task.permissions` 校验工具 `capability`（缺失则 `tool_denied`，不触发宿主回调）。
  - 服务端硬超时 `timeoutMs + 1000ms` 传输宽限；客户端按事件 `timeoutMs`（可由 `toolTimeoutMs` 收紧）通过 `AbortController` 中止，返回结构化 `tool_timeout`，并把 `idempotencyKey` 随 `/protocol/v1/tool-result` 回传。
  - 客户端权限复核（缺少 required 直接拒绝）、按 `callId`/`idempotencyKey` 复用结果（支持 `idempotencyStore` 外部幂等存储），重放不重复执行宿主回调；服务端重复结果返回 `duplicate:true`，taskId/idempotencyKey 不匹配返回 409。
- **TLS client**（`core/petri-server/kernel-protocol/client.js`）：支持 `tls`、`servername`、`ca`、`rejectUnauthorized`；TLS/SNI 时按 `servername` 设置 Host 头；`createKernelProtocolClientFromEnv` 支持 `KERNEL_PROTOCOL_TLS` / `KERNEL_PROTOCOL_TLS_SERVERNAME` / `KERNEL_PROTOCOL_CA_FILE`。
- **事件保留**：终态任务事件日志默认保留 30 天（`KERNEL_PROTOCOL_EVENT_RETENTION_DAYS`，0 关闭），启动与每小时剪枝；仅删除已终态任务日志，避免游标中途断档。
- 本地回归：`test/kernel-protocol-loopback.test.mjs` 2/2；`gate:kernel-boundaries` 75/41 文件 0 违规；`gate:code-size` PASS；本地真实 DeepSeek 回环 smoke `completed / output OK / 570ms`。

## 3. 服务器改动清单

**新增**
- `/opt/petri/node-v24.24.0/` + symlink `/opt/petri/node-v24`
- `/opt/petri/releases/03cface0f/` + symlink `/opt/petri/current`
- 系统用户/组 `petri`（uid 994 / gid 986，`nologin`）
- `/var/lib/petri-kernel-protocol/`（`750 petri:petri`）、`backups/`（`700 petri:petri`）、`state.json`（`600 petri:petri`）
- `/etc/petri/`（`700 root:root`）、`/etc/petri/kernel-protocol.env`（`600 root:root`：`NODE_ENV`、`KERNEL_PROTOCOL_TOKEN`、模型 provider/baseUrl/model/key、超时/心跳/保留期）
- `/etc/nginx/ssl/petri-kernel-protocol/`（`700 root:root`）：内部 CA `ca.key/ca.crt`、leaf `server.key/server.leaf.crt/server.crt`（SAN `DNS:kernel-protocol.petri.internal`，有效期 2026-12-15 → 2029-03-19）
- `/etc/nginx/sites-available/petri-kernel-protocol` + `/etc/nginx/sites-enabled/zz-petri-kernel-protocol`（排在现有 443 站点之后，避免抢默认 443）
- `/etc/systemd/system/petri-kernel-protocol.service`、`petri-kernel-protocol-backup.service`、`petri-kernel-protocol-backup.timer`
- `/var/log/nginx/petri-kernel-protocol.access.log`（自定义格式，仅方法/URI/状态/耗时/UA，无 Authorization/参数）与 `petri-kernel-protocol.error.log`
- 部署前备份：`/root/backup-petri-aliyun-20261215-151527/nginx.tgz`（含 nginx 全部配置与证书）、`ss-before.txt`、`docker-before.txt`、`services-before.txt`；备份路径指针 `/root/petri-deploy-backup-path.txt`

**未改动**：现有 6 个 Docker 容器、其他 Node/pm2/frp 服务、现有 nginx 站点与证书（`gewu-mobile`、`petri-updates`、`gewu-mac`、`gewu-windows-8442`、`me-atlas`、`shop101`）。

## 4. 启动 / 停止 / 回滚 / 轮换

```bash
# 状态与启动/停止
systemctl status petri-kernel-protocol
systemctl enable --now petri-kernel-protocol
systemctl stop petri-kernel-protocol
systemctl restart petri-kernel-protocol

# 本机健康检查（无需 token；不经过 nginx）
curl -fsS http://127.0.0.1:47890/healthz

# 备份（timer 每日自动执行；可手动触发）
systemctl start petri-kernel-protocol-backup.service
ls -l /var/lib/petri-kernel-protocol/backups

# nginx 配置校验与 reload（任何改动后必须先 test）
nginx -t && systemctl reload nginx
```

**应用版本回滚**（保留 release 目录）：
```bash
ln -sfn /opt/petri/releases/<previous-commit> /opt/petri/current
systemctl restart petri-kernel-protocol
curl -fsS http://127.0.0.1:47890/healthz
```
当前为首个版本，没有更早 release；首次部署的回滚路径为下线新入口与新服务：
```bash
systemctl disable --now petri-kernel-protocol.service
rm -f /etc/nginx/sites-enabled/zz-petri-kernel-protocol
nginx -t && systemctl reload nginx
# 如需完整恢复 nginx 配置：tar -xzf <backup>/nginx.tgz -C /etc/nginx 后再 nginx -t && reload
```
回滚演练（已实测）：停止并 disable 服务 → 47890 无监听；移除新 site symlink + `nginx -t`/reload → 新协议入口不可用（探针 502），443 仍在监听、6 容器不变；恢复 symlink + reload + `enable --now` → 鉴权/describe 恢复正常且 state 中既有任务保留。

**state 快照回滚**：停止服务 → 复制 `backups/state-<UTC>.json` 覆盖 `/var/lib/petri-kernel-protocol/state.json` → 保持 `600 petri:petri` → 启动；格式为 `{schemaVersion:1,data,events}`。

**token / 模型 key 轮换**（D5 单静态 token 窗口，需协调重启）：在服务器生成新值写入 `/etc/petri/kernel-protocol.env`（保持 `600 root:root`）→ 同步更新所有客户端配置 → `systemctl restart petri-kernel-protocol`；模型 key 同理。当前不支持热轮换/多 token/短期令牌。

**TLS 客户端配置**（petri-server 侧）：`KERNEL_PROTOCOL_TLS=1`、`KERNEL_PROTOCOL_TLS_SERVERNAME=kernel-protocol.petri.internal`、`KERNEL_PROTOCOL_CA_FILE=<仓内 kernel-protocol-ca.crt 的部署路径>`；公网 IP 需要能解析到 `47.110.228.168`（或 hosts/连接层指定），Token 只经 env/密钥管理注入。

## 5. 验收结果（证据见 acceptance/）

- **鉴权/TLS**：经公网 443 + 内部 CA 校验证书（`ssl_verify=0`），无 token/错 token → 401 `unauthorized`；`/` 与 `/healthz` 经 nginx → 404（仅 `/protocol/v1/` 暴露）。
- **协议**：describe `@petri/kernel` / contractVersion 1；capabilities 含 9 项特性；本机 `/healthz` `ok`、provider `openai-compatible/deepseek-flash`。
- **真实 tool_call**：DeepSeek 触发 echo 回调，`completed`/output `OK`/722ms；`callbackCount=1`；`tool_call.data.idempotencyKey` 64 位 hex 并与回调 meta 一致；permissions `{granted:[read,write], required:read}`；timeoutMs 60000；事件 seq 连续。
- **DeepSeek smoke（与 G-10 同配置）**：`completed` / output `OK` / `deepseek-flash` / 360ms / usage `37+9=46` tokens（state 任务记录，元数据级；无 key）。
- **断线重连**：本机 TLS drop-proxy（终止 TLS 后仅断开首个 SSE 连接）→ 公网 443 nginx → 服务；`reconnectAttempts=1`、SSE 请求 2 次、事件 seq 连续、tool_call 回调仍只执行 1 次、`completed / OK`。
- **重启恢复/resume**：`systemctl restart` 后 `export_state` 保留 tool/smoke 任务；新任务 `resumeTaskId=<toolTaskId>` 完成，state `resumedFrom` 正确。
- **systemd 自启/重启**：`is-enabled=enabled`；SIGKILL 主进程后 `Restart=on-failure` 自动拉起（PID 变化、`active`、healthz ok）。**未执行整机 reboot**，避免中断既有 6 个容器与生产服务；开机自启依赖已 enabled 的 multi-user target。
- **备份/权限/泄漏审计**：env 文件 `600 root:root`，state `600 petri:petri`，目录 `750`；backup 文件 `600`、保留上限 7、解析恢复通过（最新备份 27 任务）；state/backup/access log/error log/journal 中 token 与模型 key 泄漏检查全部 `false`；access log 仅方法/URI/状态/耗时/UA。
- **回滚演练**：见 §4，下线与恢复均通过，恢复后 state 保留。

## 6. 限制与未解决项

1. **TLS 证书/域名**：使用内部 CA 与内部 SNI 名 `kernel-protocol.petri.internal`，无公网 DNS/公共 CA 证书；客户端需分发 CA 与 SNI 配置。证书 2029-03-19 到期，需人工续签或后续接入 ACME/云证书。
2. **来源白名单**：nginx 仅允许 `117.147.47.60/32`（本次部署/验收出口）与 `127.0.0.1`；出口 IP 变化需更新 nginx 白名单并 reload。未修改阿里云安全组（443 本已开放网站）；建议后续安全组按固定来源进一步收紧。
3. **单实例/HA（D3）**：仍为单进程单 stateFile，无跨副本 HA/锁；禁止共享 NFS stateFile。
4. **静态单 Bearer token（D5）**：无热轮换、吊销 API、短期令牌、多 token 并存；轮换需协调重启。
5. **在途任务崩溃恢复（D6）**：`pendingToolCalls` 仅在内存；进程崩溃时在途任务可能保留 `running` 且无终态事件；当前只做已终态任务事件 30 天保留剪枝，`state.tasks` 仍随任务增长；无 drain API，升级需维护窗口。
6. **整机重启验证**：未重启生产服务器（保护既有容器/服务）；已完成 `systemctl enable` 与 SIGKILL 自动重启验证，完整 reboot 建议留维护窗口执行。
7. **petri-server 接入**：本轮仅部署 protocol server（D7），未同机部署 petri-server；将其接入需配置上述 TLS/SNI/CA/token，另行验证。
8. **D4 模型边界**：仅 DeepSeek `https://api.deepseek.com` / `deepseek-flash`；OpenAI/Anthropic fallback 已禁用；无代理配置。
9. **备份**：timer 已启用并手动执行成功；本次未等待次日定时触发；备份未加密（依赖目录/文件 600/700 权限与主机安全）。

G0 永久 maintained · G1 进行中（六序按令推进）。
