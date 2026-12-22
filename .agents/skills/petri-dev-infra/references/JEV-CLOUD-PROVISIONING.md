# JEV-CLOUD-PROVISIONING — Jev cloud 供给环境配置（换机）

> 把 `--supply=cloud` 从不可用恢复到可用；用途见 `DEV-DECISION-TOOLS.md`。本机落地记录 `<repo>/.petri-dev-user-data/JEV-ENV-NOTE.md`。

## 症状诊断表

| 症状 | 根因 | 处置 |
| --- | --- | --- |
| exit 3 读不到 jev.env | key 缺失或数据面目录改名漂移 | §1 |
| degraded=timeout | 直连被墙 | §2 |
| 451「not available in your region」，curl 带代理同请求 403/400 | Node fetch 不读 HTTPS_PROXY | §2+§3（`NODE_USE_ENV_PROXY=1`，已入 package.json cloud 脚本） |
| 台账空 / `decision:session` 找不到 DB | PETRI_DB_PATH 未锚定 | §4 |

快速探针（无 key 可测）：走本机代理对 `https://api.typesafe.ai/v1/systemone` 发无鉴权 POST——403=网络与区域都通；451=出口区域被封；超时=直连被墙/代理没通。

## §1 key 文件

`<repo>/.petri-dev-user-data/jev.env.bak-by-user-request`（gitignored）：`TYPESAFE_API_KEY=[REDACTED]` / `TYPESAFE_BASE_URL=`（默认 api.typesafe.ai）/ `TYPESAFE_MODEL=`（默认 jev-1.13.0）。key 由用户当面提供、换机向用户索取，不拷入任何 git 追踪面。仓库改名会连带改数据面目录——旧目录手工改名对齐，否则 key/台账「消失」（实为路径漂移）。

## §2 代理规则与持久层

- 出口组判据：**整组落服务区**（Typesafe 封 CN/HK；含 HK 节点的组会间歇 451）。
- 持久层：规则写进订阅扩展件（`profiles/<uid>.yaml` 的 `prepend:`，如 `- DOMAIN-SUFFIX,typesafe.ai,<组名>`）；只改运行时 `config.yaml` 会被订阅更新/重启覆盖。组改名是脆弱点。
- URLTest 边界：「gstatic 健康、typesafe 路径劣化」不会及时轮换——间歇 timeout 先重试几分钟（API 自带退避）；持续坏再用 `/group/<组>/delay` 全组测速或 global 钉已知健康节点（探完还原 rule）。degraded=零建议 fail-open 放行，过后补跑。

> 说明：本文件记录可选云端供给（`--supply=cloud`）的换机排障方法；其中代理端口/节点示例取决于个人本机环境，不构成跨机契约。

## §3 环境变量（Node fetch 吃代理开关）

`NODE_USE_ENV_PROXY=1`（Node ≥24 默认不吃代理 env）· `HTTPS_PROXY`/`HTTP_PROXY=http://127.0.0.1:<mixed-port>` · `NO_PROXY=localhost,127.0.0.1,::1`。Windows 用户级 `setx <名> <值>`，回滚 `reg delete "HKCU\Environment" /v <名> /f`。若使用 TUN 代理，先确认反向隧道主机走 DIRECT。

## §4 台账锚定（防调用不落账）

解析链：脚本锚点 `PETRI_DB_PATH` → `server/db/connection.js` 读同名 env → 缺省应落 `.petri-dev-user-data/data/petri.db`（勿写仓根 `server/petri.db`）。显式带 env：`PETRI_DB_PATH="$PWD/.petri-dev-user-data/data/petri.db" npm run test:suggest -- --supply=cloud`。取数：`npm run decision:session`。

## §5 验证链（三步全过）

① §2 探针返回 403；② `npm run output:judge -- --request "测试" --output "回复"` → `verdict: PASS` + `degraded: false` + `model: jev-*`；③ `npm run decision:session` 计数前进（增量 ≥1）。

## 回滚

删 env（reg delete 三项或 shell 行）、删扩展件 prepend 的 typesafe 行并重载、删 key 文件（gitignored 零残留）。Mac 侧直连即通（无 451），§2 可能不需要；key 文件每机独立。
