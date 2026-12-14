# Module State Matrix

八态；空格 = 缺陷（`cancelled` + reason 除外）。`default` DOM text/aria-label/token · `hover` 单 token 无跳动 · `active` aria-pressed/data-state · `disabled` 真 `disabled` + 原因、不可 tab 到 · `loading` 进度 + `aria-busy` · `empty` 文案 + 下一步动作 · `error` `role=status`/`role=alert` + 原因 · `focus-visible` 可见焦点环，禁 `outline:none`。

| state | 判据 |
| --- | --- |
| `default` | DOM text / aria-label / token 正确 |
| `hover` | 单 token，无跳动 |
| `active` | aria-pressed / data-state |
| `disabled` | 真 disabled + 原因，不可 tab |
| `loading` | 进度表示 + aria-busy |
| `empty` | 文案 + 下一步动作 |
| `error` | role=status / role=alert + 原因 |
| `focus-visible` | 可见焦点环，禁 outline:none |

- 每元素（button / icon button / input / list item·card / nav item·tab）× 状态：行为、焦点顺序与返回、证据（机械 / 人眼）。
- 长内容三态：完整 / 容器滚动 / 窄列；几何：不重叠、同行、无父溢出、祖先在列内。
- Petri 专项：popover 跨 anchor→panel 保持打开（延迟关闭、cancel-on-enter）；行内面板用 live rect 并以实测高度 clamp；disabled 显示诚实原因；增强反馈留在 composer，不覆盖草稿。
