# @petri/shared-config

配置键注册表、形状校验与推理档位默认数据单源（`core/packages/**` 共享层）。零 require、零第三方依赖、纯函数。

## 文件

- `config-schema.js`：配置族（generation / memory-policy / decision / cost-cap 等）键定义、类型/域校验、优先级与只读声明；后端 helper、Electron 主进程与设置 UI 共用。
- `reasoning-defaults.js`：推理档位词表（`off/standard/high`）、协议映射（openai-compatible / anthropic-messages / dashscope-native / responses）与令牌校验；零依赖数据表。

约束：只声明形状，不复制阈值/默认值真相；外部数值由调用方注入。

G0 永久 maintained · G1 进行中（六序按令推进）。
