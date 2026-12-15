# 阿里云部署实施验收证据（2026-12-15）

- 工作包：`ALIYUN-DEPLOYMENT-IMPLEMENTATION`（D1–D9 all_recommended）
- 机器证据：同目录 `ALIYUN-DEPLOYMENT-EVIDENCE.json`（元数据级，无 token/key）
- 公开信任锚：同目录 `kernel-protocol-ca.crt`（内部 CA 公钥证书；私钥只在服务器 `/etc/nginx/ssl/petri-kernel-protocol/`，不进仓库）
- 部署代码：服务器 `/opt/petri/releases/03cface0f`（含 `3c220d759` 主体 + `03cface0f` lint 修正）；客户端 TLS Host 头修正提交 `7242d51b0`

## 执行命令与结果

1. 本地回归（代码提交前）：
   - `node --test test/kernel-protocol-loopback.test.mjs` → 2/2 pass（D4 fail-fast、鉴权、SSE 心跳、/healthz、tool_call 权限/超时/幂等、重启恢复、重连、410）
   - `npm run gate:kernel-boundaries` → PASS（kernel 75 文件 / adapters 41 文件，0 违规）
   - `npm run gate:code-size` → PASS（台账 73 文件，总行 70,766）
   - 本地 protocol server + 真实 DeepSeek smoke（key 从本机加密凭据库内存解密，经子进程 env 注入）→ `completed / output OK / 570ms`；logs/state 无 key/token
2. 服务器落地（`ssh aliyun`，root）：
   - 预检：443/8442/8443/8010/8011 由 nginx 占用；47890 空闲；可用内存约 730MiB；磁盘余 9.1G；容器 6 个；Node 20/`/opt/node22`
   - 备份 `/root/backup-petri-aliyun-20261215-151527/`（`nginx.tgz`、`ss-before.txt`、`docker-before.txt`、`services-before.txt`）
   - 安装 `/opt/petri/node-v24.24.0`（官方 SHA256 校验 OK，symlink `/opt/petri/node-v24`）
   - 发布 `/opt/petri/releases/03cface0f`（`git archive` 最小运行集，3.7M），symlink `/opt/petri/current`
   - `/etc/petri/kernel-protocol.env` `600 root:root`（含 token/DeepSeek key，本地内存经 stdin 注入，无本地文件/无 argv）
   - nginx `sites-available/petri-kernel-protocol` + `sites-enabled/zz-petri-kernel-protocol`（443 SNI，独立内部证书，allowlist），`nginx -t` 通过后 reload
   - systemd `petri-kernel-protocol.service` / backup service+timer，`enable --now`；`ss` 仅 `127.0.0.1:47890`
3. 公网 TLS 验证（本机 → `47.110.228.168:443`，SNI `kernel-protocol.petri.internal`，CA 校验证书）：
   - `GET /` → 404；`GET /healthz` → 404（nginx 不暴露）；无 token POST `/protocol/v1/rpc` → 401 `unauthorized`；错 token client → `unauthorized`
4. 云端完整验收（Node 脚本，token 经 ssh 捕获于内存、不打印）：
   - describe/capabilities：`@petri/kernel` contractVersion 1；9 项特性齐
   - 本机 healthz：`ok`、provider `openai-compatible/deepseek-flash`、heartbeat 15000ms、stateFileOk true
   - tool_call：DeepSeek 触发 echo 回调 → `completed / OK / 722ms`；callback 1 次；idempotencyKey 64-hex 一致；permissions `{granted:[read,write], required:read}`；timeoutMs 60000；seq 连续
   - DeepSeek smoke：`completed / OK / deepseek-flash / 360ms`；usage `input=37 output=9 total=46`
   - 断线重连：本地 TLS 终止 drop proxy → 公网 443 nginx → 服务；`reconnectAttempts=1`、SSE 请求 2 次、seq 连续、tool 回调 1 次、`completed / OK`
   - 重启恢复：`systemctl restart` 后 state 保留；`resumeTaskId` 新任务完成，`resumedFrom` 正确
   - 崩溃自启：SIGKILL 主进程后 PID 变化、`active`、healthz ok
   - 运维审计：env `600 root:root`；state `600 petri:petri`；目录 `750`；backup `600`、保留 7、解析成功（27 任务）；token/key 在 state/backup/nginx access+error log/journal 均未出现
   - 回滚演练：stop+disable → 47890 无监听；移除 site symlink+reload → 新入口不可用（502），443 监听与 6 容器不变；恢复 symlink+reload+enable/start → describe 正常、state 保留
5. 最终服务器快照：service `active`/`enabled`、backup timer `enabled`、release `/opt/petri/releases/03cface0f`、RSS 20,611,072B、容器 6、`nginx -t` OK、磁盘余 8.9G。

## 限制

- 未执行整机 reboot（保护既有 6 容器/服务）；以 `enabled` + SIGKILL 自动重启验证替代。
- 内部 CA/SNI 名无公网 DNS/公共 CA；nginx allowlist 为本次出口 `117.147.47.60/32`；未改阿里云安全组。
- 单实例 stateFile / 静态单 Bearer token / 在途任务崩溃恢复未实现 / 事件保留仅终态 30 天；petri-server 未同机部署。
- 完整细节与启动/回滚/轮换说明见 canonical 文档 `docs/aliyun-deployment-implementation-2026-12-15.md`。
