# Color Harmony

**Schemes**: mono（稳，风险=平）· analogous 2–3 相邻（安静）· complementary（焦点 accent+中性底）· split-complementary（活泼）· triadic（鲜艳，专业工具少用）。**默认中性主导**：中性色 >90% 面积，一个 accent 占其余。

**Itten 七对比**: 色相/明度/纯度/冷暖/互补/同时/面积——面积决定响度：亮色 3% 面积可以，80% 压迫。先定 accent 面积预算（如 <5% 像素）再评判。

**OKLCH**: L 单调变化；接近白/黑时降 C；ramp 内色相稳定（仅语义族旋转）；暗色 ≠ 反相——用明度阶梯表达层级，accent chroma 低于亮色；显式色优于叠 alpha。

**Tinted neutrals**: 仅当能统一整个表面族时向品牌色相 tint 2–6%；tint 后重验对比。

**Roles（先于 hex）**: canvas/surface/subtle/elevated · text primary/secondary/tertiary/muted · accent=action/selection/link/focus/一个状态族 · status success/warning/error/info ≠ accent · data 靠明度/chroma/形状，绝不只靠颜色。

**Floors**: 正文 ≥4.5:1，大字 ≥3:1，控件/图标/focus ≥3:1；弱化字从表面色相/前景派生，不用通用灰；逐状态、遮罩、亮暗双套验证。

**Refuse**: 竞争 accent、装饰 accent、暗色反相、先 hex 后角色、仅颜色表状态。
