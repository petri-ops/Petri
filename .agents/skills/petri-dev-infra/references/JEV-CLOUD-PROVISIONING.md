# JEV-CLOUD-PROVISIONING — Jev cloud 供给配置

> 恢复 `--supply=cloud` 可用性（用途见 `DEV-DECISION-TOOLS.md`）。

| 症状 | 根因 | 处置 |
| --- | --- | --- |
| exit 3 缺 jev.env | key 缺失/目录漂移 | §1 |
| degraded=timeout | 直连被墙 | §2 |
| 451 / 代理 curl 403 | Node fetch 未读代理 | §2+§3（`NODE_USE_ENV_PROXY=1`） |
| `decision:session` 找不到 DB | `PETRI_DB_PATH` 未锚 | §4 |

探针：无鉴权 POST `https://api.typesafe.ai/v1/systemone`（403 通 / 451 封区 / 超时断连）。

## §1–§4 配置

- **key**：`.petri-dev-user-data/jev.env.bak-by-user-request`（gitignored）：`TYPESAFE_API_KEY` / `TYPESAFE_BASE_URL` / `TYPESAFE_MODEL`（默认 `jev-1.13.0`）。不入 git。
- **代理**：整组落非 CN/HK 区；规则写订阅扩展件 `prepend:`（`- DOMAIN-SUFFIX,typesafe.ai,<组名>`）；URLTest 不切换时用 `/group/<组>/delay` 探速或临时 global（完后还原）。degraded=fail-open。
- **env**：`NODE_USE_ENV_PROXY=1` · `HTTPS_PROXY`/`HTTP_PROXY=http://127.0.0.1:<port>` · `NO_PROXY=localhost,127.0.0.1,::1`（Win 用 `setx`；TUN 下确保隧道直连）。
- **台账**：`PETRI_DB_PATH="$PWD/.petri-dev-user-data/data/petri.db"`（防写 `server/petri.db`）。

## 验证与回滚

验证：①探针 403；②`npm run output:judge -- --request "测试" --output "回复"` → `PASS`+`degraded:false`；③`npm run decision:session` 增量 ≥1。回滚：删 env、删扩展件规则、删 key 文件。
