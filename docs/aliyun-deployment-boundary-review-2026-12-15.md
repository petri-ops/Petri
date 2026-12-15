# 阿里云部署边界评审与方案（2026-12-15）

- 前置：本地 protocol v1 回环验证已收口（commit `c2ef08713`）；protocol v1 仓内冻结（`protocol.v1.schema.json` SHA-256 `ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483`，本轮不改冻结 schema）。
- 性质：只读评审与部署方案落档；**本轮不 SSH、不改服务器、不部署、不发布**。所有服务器动作待用户拍板后另行实施。
- 输入：本地回环实现（`scripts/kernel-protocol-loopback-server.mjs`、`core/petri-server/kernel-protocol/client.js`、同提交 E2E）、仓库配置事实、用户提供的服务器只读核查结果、本机只读测量（loopback server 空闲 RSS ≈ 60.8 MiB，Node v24.16）。

## 1. 评审结论（先看）

1. **本地回环实现可作为云端前置边界**：协议 v1 envelope 不变，鉴权（Bearer）、SSE 事件流、tool_call 宿主回调、状态/事件持久化、`after` 游标重放、`410 events_unavailable` 明确错误均已本地实测通过。
2. **推荐部署形态（第一版）**：阿里云上只新增 **单个 kernel protocol server 进程**（systemd 托管，绑定 `127.0.0.1:47890`，stateFile 放 `/var/lib/petri-kernel-protocol/`），由 nginx 1.24 在公网入口做 TLS 终止与来源限制；**不公网暴露 47890**，**不把 petri-server 直接公网暴露**（其 HTTP 面有 Host 白名单/桌面本地假定，非公网 API）。
3. **阻塞/高优先未决项**：①服务器运行时 Node 版本不满足仓库 `engines: node >=24`（现有 Node 20 + `/opt/node22` v22.22.2）；②protocol loopback server 当前是确定性 mock provider，生产需把 DeepSeek/OpenAI-compatible 模型配置以服务器端 env/密钥管理接入；③静态单 Bearer token 暂无热轮换/吊销/短期令牌；④单实例 stateFile 假设（无 HA/跨副本）；⑤事件日志与 stateFile 当前无保留期/清理策略、在途任务崩溃恢复未实现。
4. **规模判断**：服务器 2 vCPU / 1.6 GiB（可用 ~700 MiB）/ 40G 磁盘剩 ~9.1G、已有 6 个容器与若干 Node 服务——只能按“轻量单实例”部署；**不建议同机再放 petri-server 或新增 Docker 镜像**，除非先腾出内存并实测。

## 2. 网络与传输

### 2.1 端口与暴露面

- 已知 **443 / 8080 / 9090 被占用**（且已有 6 个容器/Node 服务）。
- 推荐端口布局（部署前以 `ss -ltnp` 复核）：
  - **内部应用端口**：`127.0.0.1:47890`（kernel protocol server；只绑回环；脚本默认拒绝非 loopback host，除非显式 `KERNEL_PROTOCOL_ALLOW_NON_LOOPBACK=1`——生产**不要**设置该开关）。
  - **公网入口**：若现有 nginx 拥有 443，优先在 443 上新增**独立 `server_name`/SNI 虚拟主机**（如 `kernel-protocol.<domain>`），按路径 `/protocol/v1/` 反代到 `127.0.0.1:47890`；若 443 不属于 nginx/不能新增 SNI，再评估新端口（如 `8443`）并仅对安全组白名单开放（需用户拍板 D2）。
  - 禁止：`0.0.0.0:47890` 对外监听、直接暴露 8080/9090/3001、把 token 放 URL query。
  - 来源限制：阿里云安全组 + 主机防火墙（仅 443/8443 对白名单 CIDR 开放；47890 仅回环）+ nginx `allow/deny`（固定出口 IP 的客户端可收紧）。
  - 若后续需要把 petri-server 也部署到云上：其后端默认 `127.0.0.1:3001` 且有本地 Host 白名单与桌面本地鉴权（`PETRI_LOCAL_REQUEST_TOKEN`/Allowed Host `localhost|127.0.0.1`）；不要把它直接暴露到公网，必须经网关鉴权/回环反代，且需单独安全评审。

### 2.2 nginx 1.24（TLS + SSE）配置要点

```nginx
# /etc/nginx/conf.d/petri-kernel-protocol.conf（示例，证书路径按实际替换）
limit_req_zone $binary_remote_addr zone=petri_proto:10m rate=10r/s;

upstream petri_protocol_upstream {
    server 127.0.0.1:47890;
    keepalive 16;
}

server {
    listen 443 ssl http2;
    server_name kernel-protocol.example.com;   # 独立 SNI；证书走用户现有 ACME/云证书
    ssl_certificate     /etc/nginx/certs/kernel-protocol.fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/kernel-protocol.key;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    # 只允许协议端点；如需其他路径一律 404
    location /protocol/v1/ {
        limit_except GET POST { deny all; }
        limit_req zone=petri_proto burst=20 nodelay;

        proxy_pass http://petri_protocol_upstream;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Connection "";
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # SSE 关键：关闭缓冲/缓存/压缩，拉长读写超时
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_cache off;
        gzip off;
        chunked_transfer_encoding on;
        proxy_connect_timeout 5s;
        proxy_send_timeout 3600s;
        proxy_read_timeout 3600s;     # 需 ≥ 最长任务/模型超时；过短会截断 SSE
        proxy_socket_keepalive on;

        client_max_body_size 2m;      # 服务端 rpc body 上限 1MB，留余量

        # 访问日志自定义格式：绝不记录 Authorization/敏感头/响应体
        access_log /var/log/nginx/petri-kernel-protocol.access.log petri_no_auth;
        error_log  /var/log/nginx/petri-kernel-protocol.error.log warn;
    }

    location / { return 404; }
}
```

- 全局 log_format 示例：`log_format petri_no_auth '$remote_addr - $request_method $uri $status $body_bytes_sent $request_time $upstream_response_time "$http_user_agent"';`（不要放 `$http_authorization`/`$args`）。
- SSE 要点：`proxy_buffering off` + `proxy_cache off` + `gzip off` + `Connection ""` + HTTP/1.1 upstream；`proxy_read_timeout` 必须覆盖任务最长静默期（当前 server 无心跳事件，长任务期间若上游无字节，代理可能按 read timeout 断开；建议先设 ≥3600s，或后续给 server 增加 SSE 心跳注释帧）；客户端会自动带 `after=lastSeq` 重连。
- TLS 证书与续期：优先复用服务器现有证书体系（ACME/云证书）；变更后 `nginx -t && systemctl reload nginx`；只允许 TLS 1.2/1.3，强制 HTTPS。
- 若使用阿里云 SLB/ALB 在 nginx 之前：关闭或调大上游 idle timeout、不要做响应缓冲/压缩；单实例无需会话粘性。

## 3. 鉴权与安全

### 3.1 当前实现（本地回环已具备）

- 所有 `/protocol/v1/{rpc,events,tool-result}` 校验 `Authorization: Bearer $KERNEL_PROTOCOL_TOKEN`；缺失/错误统一 `401 {error:{code:'unauthorized'}}`；token 常量时间比较；token 仅从进程 env 读入内存，不写 stateFile、不进日志/错误消息；client 错误文本对 token 做 `[REDACTED]`。

### 3.2 缺口与建议

- **当前只有单个静态 Bearer token**：无热轮换/吊销 API、无短期令牌/过期时间、无按任务/范围授权。`tool_result` 与服务端 RPC 共用同一 token（客户端可回传任意 callId）。
- 建议第一版（不改代码即可落地）：
  1. 生成：`openssl rand -hex 32`（或密钥管理生成 32 字节随机值），写入服务器 `root:petri 0640` 的 `/etc/petri/kernel-protocol.env`，或 systemd `LoadCredential`/密钥管理挂载；不进 git、不进聊天/工单、不进命令行参数。
  2. 双层鉴权：公网入口用网关/反向代理做**短期会话令牌**（OIDC/自建鉴权网关/短期 JWT）或 mTLS + 来源 IP 白名单；内部 nginx → 127.0.0.1:47890 仍保留协议 Bearer token（令牌只在本机进程间传递，不落日志）。
  3. 轮换/吊销：当前单 token 语义下只能“生成新 token → 协调窗口内同时更新所有客户端与服务端 env → `systemctl restart`”；如果要零停机/多 token 并存/短期令牌，需要后续小工作包给 server 增加 token 环/过期字段（属于代码变更，先拍板）。
  4. 审计：nginx 访问日志记录 request id/方法/状态/耗时/上游耗时/来源 IP；不记录 Authorization、Cookie、请求/响应体；应用侧后续可加结构化审计（taskId/status/tokenId，不含 token），日志轮转见 §7。
  5. 安全响应：401/403 不区分“token 不存在/错误”细节；不要回显请求头；已有统一错误脱敏；网关限制请求频率与 body（2MB）。
  6. 主机权限：非 root 用户运行、env 文件 0640、stateFile 0600；避免 `systemctl show-environment`/`ps e` 暴露 token；健康检查不要把 token 放进命令行/URL。

## 4. 模型配置与密钥

- **现状**：`scripts/kernel-protocol-loopback-server.mjs` 使用确定性 loopback mock provider（不含真实模型调用）；本地 G-10 smoke 已证明 DeepSeek OpenAI-compatible 配置链路可用。
- **服务器端配置要求**：
  - 模型 provider/baseUrl/model/apiKey **只放服务器端**（env、systemd `EnvironmentFile`/secret mount、阿里云 KMS/ACM 密钥托管）；**不落 petri-server**、不写 stateFile/日志/证据、不打印、不进客户端环境。
  - 参考配置（DeepSeek OpenAI-compatible，按实际密钥替换占位）：
    - `provider`: `openai-compatible`
    - `baseUrl`: `https://api.deepseek.com`
    - `model`: `deepseek-flash`
    - `apiKey`: `<server-only-secret>`（从密钥管理/受限 env 注入；不要在 systemd `ExecStart` 参数里出现）
  - 在 protocol server 接入真实模型前，需要实现“服务端 provider 配置 factory”（复用 `core/packages/kernel-adapters/providers/openai-compatible` / `kernel-cli/adapters/openai-compatible.js` 契约，凭据仅服务器端注入、错误脱敏、无 key 日志）——这是上线阻塞项/代码任务 D4，不属于本评审改动。
- **服务器出网限制**：已知 DeepSeek 直通；OpenAI 直连超时、Anthropic 403。因此：
  - 只配置 DeepSeek 为可用 provider；**关闭/移除到 OpenAI/Anthropic 的 fallback 路径**，避免请求超时/403 拖慢任务；启动时做配置校验（baseUrl/model/key 存在，否则 fail-fast）。
  - 出网白名单只放 `api.deepseek.com:443`（及必要 DNS），其余出站默认拒绝；若需代理，代理地址/凭据同样只在服务器端。
  - 模型调用超时/重试预算与 SSE 的 `proxy_read_timeout` 对齐；失败按结构化错误返回（不回显 key/完整上游 body）。
  - 健康/验收用一次最小任务（如 `Reply with the single word OK.`）验证模型连通；只记录耗时/模型/usage 元数据，不记录 key。

## 5. 状态与可靠性

- **持久化**：当前 stateFile 保存 `{schemaVersion, data(kernel state), events(task event logs)}`，每次事件/任务变更 `atomicWriteJson`（0600，pid 临时文件 + rename）；建议路径 `/var/lib/petri-kernel-protocol/state.json`，目录仅 `petri` 用户可写；状态与事件日志包含任务目标/输出/工具结果，按敏感数据保护（磁盘权限、备份加密、保留期限）。
- **重启恢复**：已验证“任务完成后重启 server → `export_state` 可查询 → `resumeTaskId` 继续”；但**在途任务崩溃恢复未实现**：进程异常退出后，已落盘状态可能保留 `status=running`、`pendingToolCalls` 丢失、后续没有终态事件；上线前需：①维护窗口停止提交并等待任务完成；②或增加启动对账（把遗留 running 标 `recovery_required`/failed，属后续代码任务 D8）。
- **事件日志与游标**：事件日志随 stateFile 持久化；`after`/`Last-Event-ID` 重放已在本地验证；`after > maxSeq` 返回 HTTP 410 `events_unavailable`（明确错误，不假装恢复）；事件日志当前**无上限/无淘汰**——长期运行会增大 stateFile 与每次 atomic 写成本；建议上线前拍板保留策略（按天/条数剪枝或外置），并保证剪枝后游标过期仍返回 410/404 明确错误。
- **备份**：建议每日（或变更前）快照 `/var/lib/petri-kernel-protocol/state.json` 到独立备份目录/对象存储并保留最近 N 份；备份前确认原子写完成（可直接拷贝原子 rename 后的文件）；定期做恢复演练；备份不含 token/模型 key（token 在 env、模型 key 在密钥管理）。
- **单实例与 HA 边界**：当前 server 为**单实例单写者**假设：内存 pendingToolCalls、SSE subscribers、stateFile 原子写、事件游标；不支持多副本共享 stateFile（NFS/并发写会丢事件/覆盖状态；需要进程锁 + 外置事件日志/状态库才可多副本）。第一版明确单实例 + systemd 自动重启（非 HA）；若需 HA：后续改造为外部存储（SQLite 单 writer/Postgres/Redis Stream）+ 任务/游标分布式协调，或主备切换 + 状态卷独占挂载。
- **断线重连**：client 默认 3 次重连（可调 maxAttempts/delayMs），按 `lastSeq` 续传并校验 seq 连续性；重复 `tool_call` 通过本地结果缓存不重复执行；但缓存仅在 client 进程内存——client 重启后同 callId 重放可能再次执行本地工具，副作用工具需在宿主回调侧实现幂等键（callId）保护。

## 6. 服务器资源与部署形态

### 6.1 已知资源与实测

- 服务器：Ubuntu 24.04.2 / 2 vCPU / 1.6 GiB RAM（可用 ~700 MiB）/ 40G 磁盘剩 ~9.1G；nginx 1.24、systemd、Docker 27、Node 20 默认 + `/opt/node22`（v22.22.2）、pm2；已有 6 个容器与若干 Node 服务。
- 本地只读实测：kernel protocol loopback server 空闲 RSS ≈ **60.8 MiB**（Node v24.16）；代码/共享包体积：`core/packages` ~1.3M、`core/shared-backend` ~2.1M、`core/petri-server`（含 node_modules）~94M（若只部署 protocol server，无需 petri-server 的 89M node_modules）。
- **运行时版本硬约束**：仓库 `package.json`、`core/petri-server/package.json`、`core/packages/kernel/package.json`、`core/packages/kernel-adapters/package.json` 均声明 `engines.node >=24`；服务器现有 Node 20 不满足，`/opt/node22` v22 也低于声明版本。**不要直接用系统默认 Node 20 启动**。需要拍板 D1：安装/挂载一份固定 Node 24 LTS 到 `/opt/petri/node-v24`（推荐，解压约 100–200MB，磁盘 9.1G 可承受），或经仓库 owner 同意把 engines 放宽并对 Node 22 做服务器侧实机验证（不推荐跳过）。

### 6.2 选型建议：systemd 优先（不建议新增 Docker 容器）

- **systemd（推荐）**：已有 systemd/nginx；单进程、新增磁盘/内存最小、无需新增镜像层；可用 cgroup 做 MemoryHigh/MemoryMax、重启、日志走 journald。
  示例单元（`/etc/systemd/system/petri-kernel-protocol.service`，占位路径/用户按实际调整）：

```ini
[Unit]
Description=Petri Kernel Protocol v1 loopback server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=petri
Group=petri
WorkingDirectory=/opt/petri/app
EnvironmentFile=/etc/petri/kernel-protocol.env   # 0640 root:petri；含 KERNEL_PROTOCOL_TOKEN；不含模型 key 时另挂 secret
ExecStart=/opt/petri/node-v24/bin/node /opt/petri/app/scripts/kernel-protocol-loopback-server.mjs --host 127.0.0.1 --port 47890 --state-file /var/lib/petri-kernel-protocol/state.json
Restart=on-failure
RestartSec=2
MemoryHigh=192M
MemoryMax=256M
LimitNOFILE=4096
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/petri-kernel-protocol
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictSUIDSGID=true

[Install]
WantedBy=multi-user.target
```

- 资源预算：只部署 protocol server 时 61MiB 空闲 → 建议 `MemoryHigh=192M/MemoryMax=256M`（需上线后按真实任务/事件量实测调整）；若同机再部署 petri-server（Node + better-sqlite3 + Express，无实测但通常 150–250MiB 起）将明显挤压 ~700MiB 余量，**不建议第一版同机部署**；优先让现有 petri-server 通过 TLS 连接此 protocol server（建议方案 A），或先停掉/迁移现有服务腾出内存后再评估（方案 B，需用户拍板 D7）。
- **Docker（不推荐第一版）**：服务器已有 Docker 27 与 6 个容器；新增容器会多出镜像层（约 250–400MB 磁盘）和少量内存/运维开销，且需要另行映射 loopback/卷/健康检查；只有在希望用容器网络隔离/与现有容器编排统一时才考虑（`--memory=256m --pids-limit=128 --read-only --tmpfs /tmp --cap-drop=ALL --security-opt no-new-privileges -v /var/lib/petri-kernel-protocol:/var/lib/petri-kernel-protocol`，仅绑定内网/回环）。
- 磁盘与负载：现有 9.1G 余量可容纳 Node24 + 代码 + state/backup；设置日志轮转与备份保留上限（例如 state 备份保留 7 份、单份上限监控），并监控 stateFile 增长；2 vCPU 足够单实例轻负载（SSE 连接占用低），需监控并发任务/内存峰值。

### 6.3 升级 / 回滚

- 版本固定：代码以 git commit/tag 固化（当前基线 `c2ef08713` 或后续发布 tag），Node 24 版本固定绝对路径；启动前校验 `node --version`、脚本 `--check`、协议 schema SHA-256 未变。
- 目录发布：`/opt/petri/releases/<version>/` + `/opt/petri/current` 符号链接切换；新版本先在同机临时端口（仅回环）跑自检/兼容测试，再切 systemd。
- 升级步骤：通知客户端暂停提交 → 等待/确认无在途任务（当前无 drain API，靠运维窗口）→ 备份 stateFile → 切 symlink → `systemctl restart petri-kernel-protocol` → 本机+nginx 验活（鉴权/describe/最小任务/state 查询）→ 观察日志/内存 → 恢复流量。
- 回滚：切回上一版本 symlink → `systemctl restart` → 如新版改了 stateFile 格式则恢复升级前 stateFile 快照（当前 protocol v1 state schema 未变，按兼容处理）；保留旧版本与快照直到验证通过。

## 7. 发布与运维

- 启动/停止：`systemctl enable --now petri-kernel-protocol` / `systemctl stop petri-kernel-protocol` / `systemctl restart ...`；nginx `nginx -t && systemctl reload nginx`。停止服务前先停客户端提交（无 drain 端点）。
- 健康检查：
  - 当前 protocol server **没有独立 `/healthz`**；第一版运维可用：`systemctl is-active` + `ss -ltnp | grep 47890` + nginx 端到端认证探测（用 Node/脚本从 env 读 token 调 `POST /protocol/v1/rpc` `describe`，token 不入 argv/URL）或 TCP 端口探测；不建议把 token 放进 curl 命令行导致 `ps` 可见。
  - petri-server 若部署/可及：`GET http://127.0.0.1:3001/api/health` 已含 `readiness/db_ok/write_probe_ok/disk_free_bytes/instanceId/pid`；仅限本机/白名单访问。
  - 后续可选小改动：为 protocol server 增加仅 loopback 或带鉴权的 `/healthz`（需另立代码任务 D8）。
- 日志与轮转：protocol server 使用 stdout/stderr → journald（不建议写本地文件；systemd `journald` 需配置 `SystemMaxUse`/保留上限）；nginx 访问/错误日志用 logrotate 的 `/etc/logrotate.d/nginx`（或自定义 daily/size+rotate+compress），确保日志格式不含 Authorization/body。
- 监控告警：systemd 重启次数/状态、进程 RSS/CPU（MemoryHigh/Max 触发）、磁盘余量与 stateFile 增长、nginx 5xx/401/403 比例与 upstream_timeout、SSE 重连次数（客户端日志指标）、工具回调超时 `host_tool_callback_timeout`、模型调用失败/超时/额度错误（仅元数据）、备份任务成功/大小；告警通道复用现有服务器监控（不新增 SaaS 依赖）。
- 配置校验清单：`node --version` 满足 `>=24`；`node --check scripts/kernel-protocol-loopback-server.mjs`；env 文件权限 0640 root:petri 且不含明文 token 于仓库；`ss -ltnp` 确认 47890 仅 127.0.0.1；`curl -I https://<host>/protocol/v1/rpc`/Node 客户端 401 负测；`nginx -t`；schema SHA-256 与冻结值一致；模型配置只存在服务器端 env/密钥管理（`grep -R` 确认不在仓库/客户端环境/日志）。
- 上线前验收标准（全部满足才切流量）：
  1. Node24（或经批准的运行时）版本固定，service `active`，进程 RSS < `MemoryHigh`，开机自启验证。
  2. 47890 仅回环监听；安全组只开 TLS 入口；nginx TLS 证书有效、HTTP→HTTPS 跳转、`/` 404、`/protocol/v1/*` 可反代且 SSE 不缓冲（`proxy_buffering off`）。
  3. 无 token/错 token → 401；正确 token → `describe/capabilities` 成功；`capabilities.features` 含 `protocol_auth/task_events/tool_call_callbacks/state_persistence/reconnect`。
  4. 经 nginx 端到端跑一次带本地 `tool_call` 的任务：输出符合预期、事件 seq 无缺口、断线重连成功且不重复执行工具；重启 server 后 `export_state` 仍可查询且 `resumeTaskId` 可继续。
  5. 游标越界 `after=999` 返回 410 `events_unavailable`；日志/状态/响应/备份中无 token、无模型 key；`state.json` 权限 0600、备份可恢复演练通过。
  6. 模型配置只在服务器端；最小真实模型调用通过并记录模型/耗时/usage 元数据（无 key）；OpenAI/Anthropic 不可达 fallback 已关闭。
  7. 回滚演练通过（symlink/版本回退 + state 快照），日志轮转和监控告警可见。

## 8. 风险与未决项（含需用户拍板）

| ID | 风险 / 未决项 | 等级 | 影响 / 缓解 | 需要拍板 |
| --- | --- | --- | --- | --- |
| D1 | 服务器 Node 20 / `/opt/node22` v22.22.2 低于仓库 `engines >=24` | 高 | 直接运行可能不满足运行时契约；建议安装固定 Node 24 LTS 到 `/opt/petri/node-v24`（磁盘 ~100–200MB）并重启前验证；不建议静默用 Node20 | 拍板 Node24 安装路径/版本 |
| D2 | 443/8080/9090 被占；TLS 入口选型 | 高 | 优先 443 新增 nginx SNI 虚拟主机（需确认 443 归属 nginx）；否则新开 8443 并对白名单放行；禁止公网开 47890 | 拍板入口端口/域名/证书 |
| D3 | 单实例 stateFile 无锁/无 HA | 高 | 只允许单进程写状态；systemd 自动重启；HA 需外置存储与并发设计（后续工作包）；禁止多副本共享 NFS stateFile | 拍板第一版单实例边界 |
| D4 | loopback server 仍为 mock provider，未接真实 DeepSeek 配置 | 高 | 上线前需实现服务端 provider 配置 factory（服务端 env/密钥管理注入 DeepSeek openai-compatible，key 不进 petri-server/日志）；关闭 OpenAI/Anthropic fallback（直连超时/403） | 拍板实现范围/密钥来源 |
| D5 | 静态单 Bearer token 无轮换/吊销/短期令牌 | 中高 | 第一版用网关短期鉴权 + 内部静态 token（env 0640/密钥管理）+ 协调重启轮换；多 token/JWT 需后续代码改造 | 拍板是否接受第一版静态 token + 网关 |
| D6 | 事件日志无保留期、stateFile 随事件增长；在途任务崩溃恢复未实现 | 中 | 设置事件保留/剪枝策略与备份保留上限；维护窗口升级；后续补启动对账/心跳/D8 | 拍板保留策略与后续是否修补 |
| D7 | 服务器内存仅 ~700MiB 可用、已有 6 容器；petri-server 同机部署内存不足 | 高 | 推荐只部署 protocol server（实测空闲 ~61MiB，cap 256MiB）；petri-server 先留原主机/私有网络；若必须同机先腾内存并实测 | 拍板部署拓扑（A 仅协议 server / B 同机） |
| D8 | protocol server 无独立 `/healthz`；无 SSE 心跳；健康检查/长任务超时依赖代理超时 | 中 | 第一版用认证 `describe` 探测 + `proxy_read_timeout 3600s`；后续补 `/healthz` 与 SSE 心跳注释帧 | 拍板是否纳入下一代码包 |
| D9 | 本地工具回调幂等缓存仅 client 内存；client 重启后同 callId 可能重放 | 中 | 宿主 tool callback 侧按 callId/taskId 做幂等与权限/超时保护；重要副作用工具不要重试执行 | 纳入宿主接入规范确认 |

## 9. 分步部署方案（待拍板后另行实施；本轮不执行）

1. **阶段 0 · 只读预检（不改服务器）**：`ss -ltnp` 确认 443/8080/9090 归属与 47890/3001 空闲；`free -m`、`df -h`、`docker ps`、`systemctl list-units --type=service`；确认 nginx 是否拥有 443、证书路径/续期方式、安全组放行能力；确认 Node 24 安装方式与 `/opt` 可写。
2. **阶段 1 · 发布包准备（本地/构建侧）**：固定代码版本（`c2ef08713` 或后续发布 tag）与 Node24 版本并记录 SHA-256；准备最小运行目录（`core/packages`、`core/shared-backend`、`scripts/kernel-protocol-loopback-server.mjs` 等，按需不含无关桌面构建产物）；在本地跑 `node --test test/kernel-protocol-loopback.test.mjs`、`npm run gate:kernel-boundaries`、`closeout` 作为发布门。
3. **阶段 2 · 服务器落地（需批准）**：创建 `petri` 用户/目录 `/opt/petri/{app,releases,current,node-v24}` 与 `/var/lib/petri-kernel-protocol`、`/etc/petri`；安装/解压 Node24（校验版本/校验和）；放入版本目录并切 `current`；写入 0640 env 文件（`KERNEL_PROTOCOL_TOKEN`，模型密钥走单独 secret 注入）；写 systemd unit（§6.2）并 `daemon-reload/enable/start`；写 nginx 配置（§2.2）并 `nginx -t && reload`；配置安全组仅白名单 TLS 入口。
4. **阶段 3 · 验收与压测**：执行 §7 上线前验收 1–7；经 nginx 实测认证、任务/事件、tool_call 回归、SSE 断线重连、重启查询/继续、410 游标错误、日志脱敏、state 权限/备份恢复；观测 RSS/磁盘/CPU 与 `MemoryHigh/Max` 是否触发；记录证据（不记录 token/key）。
5. **阶段 4 · 运维固化**：启用 journald/nginx 日志轮转、state 备份 timer（含恢复演练）、监控告警、版本固定/回滚 runbook、token/key 轮换 runbook；上线后小流量观察，确认无 5xx/超时/内存压力再扩大。

## 10. 仓库事实依据

- 本地回环实现与证据：`scripts/kernel-protocol-loopback-server.mjs`、`core/petri-server/kernel-protocol/client.js`、`test/kernel-protocol-loopback.test.mjs`、`acceptance/protocol-loopback-2026-12-15/`（commit `c2ef08713`）。
- 运行时/端口/健康：`package.json`/`core/petri-server/package.json`/`core/packages/kernel*/package.json`（`engines.node >=24`）；`core/petri-server/server-main.js`（本地 Host 白名单、3001 默认端口、`/api/health`）；`core/petri-server/port-guard.js`（`127.0.0.1` 绑定）；`core/petri-server/routes/index.js`（health 返回 readiness/db_ok/write_probe_ok/disk_free_bytes/instanceId/pid/dataDir）。
- 服务器已知只读事实由用户提供（Ubuntu 24.04.2 / 2 vCPU / 1.6 GiB / 40G 剩 9.1G / Node20 + /opt/node22 / 6 容器 / nginx 1.24 / Docker 27 / pm2）；本机 loopback server 空闲 RSS 60.8 MiB 为本地只读测量。

G0 永久 maintained · G1 进行中（六序按令推进）。
