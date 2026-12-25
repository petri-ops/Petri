# 实时语音交互第 1 步设计草案：免按键 + 回声消除 + 开口即停播

日期：2026-12-25 · 状态：设计草案（零产品代码变更 · 未做物理扬声器/麦克风实测） · 定位：G1+ 个人研究能力探索（需 owner 显式发令后再开代码包） · 0 新依赖

## 1. 目标与非目标

- **目标**：把当前「点一下录 → 点一下停 → 文本进输入框」（`UI-788`–`UI-790` `verified`）升级为可选的**免按键监听模式**：开启后能自动判断「用户开口 / 说完停顿」，并在正在播放语音时**开口即停播**（barge-in），且不误杀后台任务。
- **非目标（留后续步骤）**：
  - 第 2 步：按句流式播报（替代现有 `tts-provider.js` 整段 REST 落盘；可评估 macOS `say` 零依赖起步或本地离线 TTS）。
  - 第 3 步：前台「快聊层」与后台「干活层」路由（将派活/查进度/叫停接到既有 `spawn-agent-tools.js`、`process-tools.js`、`ToolActivityDock` 事件）。

## 2. 现有底座与实测读数（2026-12-25 本机）

| 能力 | 现状（已核实） | 对第 1 步的意义 |
| --- | --- | --- |
| 本地 ASR | `SenseVoice-small` 已落盘（ModelScope 镜像精确 SHA-256 校验）；`sherpa-onnx-node` `2.0.3` | 零云端依赖；实测 2s 16kHz 静音 WAV 每次新建 worker 耗时：`run1 wallMs=753ms (asrMs=618ms)`、`run2 wallMs=626ms (asrMs=497ms)` |
| 隐藏原生能力 | 已安装的 `sherpa-onnx-node` `2.0.3` 已导出 `Vad`、`CircularBuffer`、`OnlineSpeechDenoiser`、`KeywordSpotter`、`OfflineTts`、`LinearResampler` | 后续接 Silero VAD / 降噪 / 本地唤醒词无需引入新运行时依赖（仅需按需下载小体积 VAD 权重） |
| 前端采集 | `useComposerMic.ts` 使用已弃用的 `ScriptProcessorNode`（日志可见弃用警告） | 第 1 步迁移到 `AudioWorkletNode`，避免主线程卡顿掉帧 |
| 语音输出 | `server/helpers/media/tts-provider.js` 仅接 DeepSeek 云端整段非流式 WAV/PCM（默认关） | 第 1 步先定义统一播放器接口 `stopPlayback()`，任何播放源都能被开口事件立即切断 |

## 3. 第 1 步最小架构

```mermaid
flowchart LR
  Mic["麦克风 (echoCancellation + noiseSuppression + autoGainControl)"] --> Worklet["AudioWorkletNode (16kHz 单声道帧)"]
  Worklet --> Gate["本地语音检测 (起步: 自适应能量门限 / 进阶: sherpa-onnx Vad)"]
  Gate -->|"SPEECH_START"| Stop["立即调用 stopPlayback() 停播 (本地执行, 不等后端)"]
  Gate -->|"SPEECH_START"| PreRoll["环形缓冲回卷 300ms (防吞首字)"]
  PreRoll --> Utterance["凑齐一句 WAV"]
  Gate -->|"SPEECH_END (静音 >= 600ms)"| ASR["常驻本地 SenseVoice worker (闲置 5 分钟自动卸载)"]
  ASR --> Text["写入输入框或派发前台短回合 (绝不误杀后台任务)"]
```

关键延迟拆分（设计预算，**尚未在物理外放/蓝牙实测**）：
1. **停播（barge-in）**：完全在渲染进程本地完成（Worklet 20ms 帧 + 连续 3–5 帧确认 ≈ 60–100ms 触发 `stopPlayback()`），不绕后端、不走网络。
2. **听写落字**：现行每次 spawn 子进程冷加载耗时 **500–620ms**；改为单个常驻 worker（闲置 5 分钟回收）后，预计仅剩推理耗时（需实机对照基准测试）。

## 4. 上下文管理与 Token 缓存策略（回应 owner 关切）

后续第 2/3 步接实时对话回合时，**不能**把整段历史和工具日志塞进每一句语音请求：
1. **两层上下文**：
   - **固定前缀（稳定可缓存）**：人设、安全边界、可用工具/任务摘要协议。内容尽量不变，便于供应商侧 Prefix Caching 命中（界面 `RunStatsBar` 已有缓存命中率显示）。
   - **动态短尾**：只带最近 4–6 轮语音摘要 + 当前活跃后台任务的一行状态快照（`id / 状态 / 一句话进度`），详细命令输出与 diff 留在后台任务层，用户追问时再按需取回。
2. **滚动摘要触发**：语音尾窗超阈值时，异步压缩旧回合为短摘要并单独更新，避免每轮重写前缀破坏缓存。
3. **本机零 token 过滤**：纯粹的噪声误触发、空转写或本地控制词（「停」「闭嘴」「继续」）优先在本地状态机拦下，不发模型请求。

## 5. 边界风险与降级方案

| 风险 | 对策 |
| --- | --- |
| **外放回声自激**（喇叭声音触发自己停播） | 开启 `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })`；播报期间抬高触发阈值（需实机外放调参）；提供显式静音/耳机模式切换 |
| **蓝牙耳机切换与高延迟**（owner 已使用蓝牙模式） | 监听 `navigator.mediaDevices.devicechange` 自动重建 `AudioContext`/Worklet；蓝牙 A2DP↔HFP 切换时允许采样率重协商，并在 UI 提示当前输入设备 |
| **环境底噪 / 静音漂移** | 自适应底噪基线（慢跟踪非语音帧能量）+ 最小持续时间防误触（>= 80ms）；超过上限（如 30s）自动截断送转写，防止麦卡死一直录 |
| **误杀后台任务** | 打断语义严格分层：「开口打断」只停 `stopPlayback()` 与当前前台语音生成，**不动**任何已派发的后台任务；仅明确指令（「取消某任务」）走确认/取消接口 |
| **worker 崩溃 / 超时 / 掉线** | 常驻 SenseVoice worker 失败自动重启 1 次，仍失败则诚实降级回现有「点按录音」模式，并在顶部 `.sc-mic-notice` 提示（零伪造成功） |
| **隐私与意外录音** | 默认关闭（与 `speech-config.js` 一致）；监听态常驻明显图标态 + 一键关闭快捷键；音频流仅本机处理，未开启云端回退绝不出网 |

## 6. 若获发令后的拆包与验收清单

1. **包 A（前端采集迁移）**：`AudioWorkletNode` 替代 `ScriptProcessorNode` + `echoCancellation` + 300ms 环形预缓冲 + `devicechange` 重连；保留现有「点按模式」兼容。
2. **包 B（本地检测 + 停播钩子）**：自适应能量门限（可选升级 `sherpa-onnx` `Vad` + ~2MB Silero 权重）+ 本地 `stopPlayback()` 瞬断。
3. **包 C（常驻 ASR worker · 已于 2026-12-25 落地实测）**：`local-asr.js` + `local-asr-worker.js --serve` 单实例常驻复用 `OfflineRecognizer`（闲置 5 分钟自动回收、崩溃重试 1 次）。本机 2s 16kHz 静音 WAV 实测对比：冷启动 `wallMs=698ms (asrMs=572ms)` → 常驻热请求 **`wallMs=47ms (asrMs=47ms)`**（提速约 15 倍；物理麦/外放/蓝牙仍待人工实机验收）。
4. **实机验收（必须人工在真麦 + 外放 + 蓝牙耳机下跑）**：① 外放播报不自激；② 说话时停播主观无明显迟滞；③ 蓝牙切入/切出不失声；④ 断网下全流程仍可用；⑤ 打断不杀后台任务。
