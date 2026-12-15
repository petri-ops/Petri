# @petri/shared-telemetry

本地漏斗事件白名单唯一真相（前后端共享层）；纯数据、无 Electron/DB 依赖、零外发。

## 导出

- `FUNNEL_EVENTS`：`app_started / runtime_install / project_created / first_job_succeeded / report_generated / update_succeeded`。
- `isFunnelEvent(name)`：白名单判定。

Electron 主进程（`src`）与后端仅记录本机 `funnel_events` 表，清单统一从此引入，杜绝第二份清单。

G0 永久 maintained · G1 进行中（六序按令推进）。
