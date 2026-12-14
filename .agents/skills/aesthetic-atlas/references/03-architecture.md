# Architecture

- **Structure honesty**: 边界=真实包含/归属；不要假阴影；不要用边框把无关项框成一组。表面阶梯（canvas→surface→subtle→elevated）=包含深度；卡片比页面更深=「页面上的洞」。
- **Frame first**: 先定区域预算（顶栏/导航/主区/侧栏）、容器策略、响应式规则，再放内容；区域按 landmark 命名、固定 px 预算 + min/max；长内容在区域内滚动。
- **Light as material**: 亮/暗是两套打光设计，不是反相。亮=日光下的纸（暖中性、发丝分隔线、低饱和）；暗=墨+局部辉光（accent 是唯一光源，不做满饱和填色）。
- **空 / negative space**: 身份面占用 ≤40%；留白先于线或色分隔；每个空区要么有意图要么删掉。
- **Circulation**: 我在哪/从哪来/怎么回去——焦点回到来源、Escape 取消、浮层 portal 出裁剪区、标题显示位置。
- **Material truth**: 不做拟物纹理；触感来自即时状态变化。

**Refuse**: 默认玻璃拟态/重 `backdrop-filter`；工具里视差与 3D 倾斜；填满每个区域。
