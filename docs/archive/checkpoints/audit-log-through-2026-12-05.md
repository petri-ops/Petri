# 审计广播台历史归档 · through 2026-12-05

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（BLOCK-170 自稳设计；
> 活跃台只留「最后更新」链最近 8 条，本档=被淘汰链行原文追加，搬移不改写）。
> 状态与完成语义以 canonical 文档（roadmap/plan/DOC-REGISTRY）为准，本档仅作广播历史追溯。

最后更新：2026-12-05（🟢 **BLOCK-522 追加 / Windows 包重打与 ECS 源刷新收口**（owner「嗯嗯 要的」=重打 Windows 包并刷新两处资产）：Windows CI `desktop-release-windows` run 47364289196 从 main（含 `src/windows-release-updater.js` 新 updater）重打 v0.0.5 x64 NSIS，Release 资产 `Petri-0.0.5-x64.exe` 更新时间 2026-12-04T15:30:48Z、大小 473,905,556 字节、SHA-256 `e0b600ac…ccc82aff`（与 `SHA256SUMS-win.txt` 一致）。ECS 侧直接在服务器 curl Release（本地下载 283MB/473MB 太慢），SHA-256 与 Release 逐字节核对一致；原子替换 `/var/www/petri-updates/windows/Petri-0.0.5-x64.exe` 并更新 `latest-win.yml`（新 sha512 `yOpfzR82…ACsHwTje8lWdg==` / size 473,390,556）。端到端验证：线上 feed v0.0.5、真实 `createWindowsReleaseUpdater.check()` 对 0.0.4 返回 hasUpdate:true + 正确 URL/sha512、0.0.5 返回 false、exe HTTP 206。**状态**：git HEAD=origin/main=a9f356af8（0/0）、CI desktop-ci 近三笔通过（Windows release run success）、工作区 tracked 干净。未签名边界不变（NSIS 打开安装向导由用户完成）。G0 永久 maintained · G1 进行中。）
