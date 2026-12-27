# 界面设计与交互审校

适合设计、实现或检查用户自己的网页、工作台与交互图表。只提供手册和检查方法，无插件、网络和脚本依赖。可单独阅读 [主手册](prompts/system.md)。

先用 `skill_get` 读取 `ui-craft`。继续读取时保留 id，传入下表的 ref。每次仅返回一章。

| 任务 | ref | 可核对的结果 |
| --- | --- | --- |
| 决定首屏和信息层级 | [layout](prompts/layout.md) | 主操作和删减依据 |
| 梳理对象与授权 | [workspace](prompts/workspace.md) | 一条可恢复的任务路径 |
| 调整动效 | [motion](prompts/motion.md) | 起止状态与中断测试 |
| 检查无障碍 | [access](prompts/access.md) | 键盘复现与静态替代 |
| 解释数据 | [data](prompts/data.md) | 有单位、可查原值的比较图 |

例如，给出一张排班页截图和「改班时经常看错日期」，可先得到操作路径与风险，再按授权修改。截图不能证明实际焦点顺序。
