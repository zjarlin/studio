# HTML-in-Canvas：绘制预算与脏区

负责人：画布。范围：独立叠层的更新策略与后续性能预算。

[当前 ComponentLayer](../../finished/html-in-canvas-component-layer/README.md) 在自己的 paint 事件绘制。静态内容不主动轮询；数据、尺寸、DPR 和 viewport 更新后请求 paint；`continuous` 显式启用持续绘制。KeepAlive 停用、页面隐藏与卸载会暂停调度。区域像素、opacity 动画与生命周期已验证，独立叠层的容量、帧率和内存预算尚未测量。

下面是旧研究原型的结果，不能用于当前实现的性能承诺，也不能从这些数字单独推断“数量不影响成本”：

| 历史场景 | 历史结果 |
| --- | --- |
| 纯 drawElementImage，200 / 500 / 1000 个 | 120 / 52.5 / 31.7 fps |
| Leafer 200 Rect 动画 + 800 纯色 DOM，render.after 共享主画布 | 120 fps，48000 draws/s |

历史入口 `/tmp/hic/{mix,lfr}`，Chrome 157、DPR 2、1600×1000 backing size。不同调度、视觉复杂度与硬件可能影响对比；补测必须记录精确浏览器版本、硬件、可见性、CSS/backing 尺寸与更新频率。

尚未引入逐元素脏区和离屏缓存。后续先测独立叠层的静态、响应式、continuous 三种场景，再根据瓶颈决定是否优化；不能把旧原型的结果写成通用预算。
