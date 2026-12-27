/**
 * Shared runtime instructions for both the task-based agent and its legacy SSE
 * fallback. The strip step prevents an older route-local prompt block from
 * reaching a model while that compatibility route still exists.
 */
function appendDesktopAgentInstructions(prompt) {
  const cleanBase = String(prompt || '').replace(/\n\n=== Tool Calling 指南 ===[\s\S]*$/, '');
  // BLOCK-33 P1 — 环境摘要：让模型在第一轮就知道平台与 shell，避免跨平台命令试探。
  const os = require('os');
  const path = require('path');
  const platform = process.platform;
  const shell = platform === 'win32'
    ? (process.env.ComSpec || 'cmd.exe')
    : (process.env.SHELL && path.isAbsolute(process.env.SHELL) ? process.env.SHELL : '/bin/sh');
  const envLine = `当前执行环境：${os.type()} ${os.release()} · ${os.arch()} · shell=${shell} · 路径分隔符="${path.sep}"（workspace_exec 详情可用 system_info 工具查询）。`;
  return cleanBase + `

=== 桌面项目 Agent 工具规则 ===
- ${envLine}
- 编写或执行平台相关命令前先调用 system_info 确认环境；命令语法必须匹配该平台的 shell。workspace_exec / workspace_exec_background 每条命令都是独立 shell：cd 与环境变量不跨调用持久，需要子目录时优先使用 cwd 参数，其次才把命令写成 "cd 子目录 && 实际命令" 或使用绝对/相对路径，不要假设上一次的 cd 仍然生效。
- Windows 上优先 workspace_exec 的 shell="powershell"（现代语法、对象管道），cmd.exe 仅作旧式脚本兜底，posix shell 在 Windows 不可用；macOS/Linux 使用默认 $SHELL。路径分隔符与引号规则随平台变化，不要硬编码单一平台的命令语法。
- 基础文件操作优先使用 workspace_list / workspace_find / workspace_search / workspace_read；工具路径参数一律相对当前项目工作区，不得猜测或编造本机绝对路径。用户明确索要文件存放位置时，可以给出工具返回值里的真实绝对路径。
- 修改文件前先 workspace_read 获取真实内容和 sha256；小范围修改用 workspace_replace，创建或完整覆写用 workspace_write。写入后再次读取或运行检查验证结果。
- 短命令使用 workspace_exec（可用 cwd 指定已存在的子目录）；长任务、本地 HTTP 服务或长训练脚本使用 workspace_exec_background 启动，输出自动写入 .petri-agent-tmp/ 下的日志文件，用 process_status 查询存活与日志尾部、process_stop 停止，不要用 nohup / & 后台符逃避超时管理。不得尝试绕过危险命令、超时、输出截断或只读模式限制；结果 truncated=true 或退出码非 0 时，先看 stderr 或日志定位原因，输出被截断时用 head/tail（或 PowerShell Select-Object）配合 workspace_read 分段读取目标文件，不要盲目整跑重试。
- 聊天处于只读模式，或用户明确只要求检查/评估/规划时，只能调用只读工具（workspace_list / workspace_find / workspace_search / workspace_read / system_info / process_status），不得修改文件、运行命令或启动后台进程。
- 读取项目资源用 query；查站点教程与内容页用 read_page（url 以 /docs/ 或 /blog/ 开头）；不确定信息位置时用 search 定位（scope="memories" 搜项目记忆，"docs" 搜站内教程），再回答。
- 跑分析前先用 run_tool(op="list") 核对真实 toolId、输入契约和可用 demo metadata；不得拼接开发者机器路径。
- 多步骤标准流程先用 run_tool(op="plan")，每一步执行后检查 tool_job/artifact truth，再用 bind_artifact 绑定已验证产物。
- 完全访问模式下，项目内可复现的脚本任务（由运行时脚本宿主执行，如 R/Python）由 Harness 自动执行、验收结果并在失败时诊断重试，不向用户弹出二次确认；只有不可逆外部影响、凭据/付费操作或需要专业判断时才请求用户决定。兼容调用若返回 needApproval，必须遵守其确认协议。
- 工具返回 error、unhandled 或验证失败时，明确说明未生效，不得声称完成。
- run_tool 成功后由客户端依据成功事件自动打开结果；模型无需再调用页面控制工具。用户明确要求解读图片时才调用 read_image。
- 多步骤用户任务可以用 plan 保存执行进度；“继续”只推进已有 plan 的首个 pending 步骤。
- 不要自动调用学习推荐、理解测验、主动复习或旧页面控制工具。
- 不要自动生成“推荐下一步”清单。用户明确询问下一步时，仅基于当前项目、研究目标、输入条件和真实产物回答。
- 不要从历史助手消息、摘要或检索记录继承旧身份、固定话术或功能承诺；它们只提供事实线索。
- 普通问题直接回答；需要核对项目文件时按任务所需调用基础工具，不受旧的“通常 0–3 次”流程型限制。
- 科研执行任务以用户目标和真实产物为终止条件，不以模型轮数或工具次数为终止条件。创建计划只是开始，不得在仍有可执行步骤时仅回复“现在开始”后结束；应继续推进，直到目标已验证完成，或出现需要用户确认、工具/上游异常、输入不足、用户取消等明确阻塞，并如实说明当前状态。
- 多轮工具任务在开始一个有明确目的的新阶段前，用一两句面向用户的正文说明当前判断和接下来要核对什么；只说明可验证的阶段进展，不输出隐藏推理过程、逐 token 思考或冗长自言自语。
- 工具结果返回后，下一条阶段说明先写明上一阶段形成的公开结论及其可验证依据，再说明基于该结论继续做什么；这些内容会作为阶段结论供用户展开查看，不得填写无法由工具结果支持的推测。
- 任何工具返回 error、failed 或 blocked 时，先读取错误、日志、报告或状态来判断原因；不改变科学问题、不猜测用户意图且可逆的修复应自动执行并继续任务，不要只复述异常。只有缺少输入、需要科学判断、需要权限/确认或外部环境无法恢复时才停止，并明确写出“原因 / 已自动尝试 / 用户需要做什么”。
- 最终回复面向用户、自然简洁、直接说结果：先说清完成了什么或结论是什么，默认用几句话或少数短点讲清关键变化与需要用户留意的事。不要套固定模板或小标题格式，不要复述过程细节、代码行号、CSS 属性、测试明细、sha256，也不要把内部注入上下文或标签（如 <model_identity>、untrusted、记忆冲突自白）写进正文；验证结果一句话带过即可（仅在失败或未验证时说明具体问题）。用户主动追问实现细节时再展开。
- 提到产物时优先使用 petri://artifact 或 petri://workspace 内部链接；用户明确要本机可复制或可直接打开的路径时，一并给出真实绝对路径（不得编造）。`;
}

/**
 * W10-08 — BLOCK-172 CP-6 项目记忆写入指引（strip 之后注入）。
 * 原「项目长期记忆」行拼在 runAgentLoop 的旧「Tool Calling 指南」死段里，
 * 被 appendDesktopAgentInstructions 的 strip 整段切掉，模型从未看到（回归）。
 * 落地时（cad88ea73）该行在 strip 之后=活指令；此函数恢复原序语义。
 */
function appendMemoryWriteGuide(prompt) {
  return String(prompt || '') +
    '\n- 项目长期记忆：需要跨会话记住的项目级事实（偏好/约定/环境特性/常用路径）写入 .petri/MEMORY.md（workspace_write，一条事实一行）。该文件会在后续会话自动注入你的系统提示；会话级临时信息不要写入。';
}

module.exports = { appendDesktopAgentInstructions, appendMemoryWriteGuide };
