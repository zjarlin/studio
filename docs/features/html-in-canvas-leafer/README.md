# HTML-in-Canvas × Leafer：共存规则

负责人：画布。范围：`packages/common/components/canvas-kernel/frontend/core/ComponentLayer.vue`。

已交付的形态 A 及原始证据见 [ComponentLayer 叠层](../../finished/html-in-canvas-component-layer/README.md)。它拥有独立 canvas，只在自己的 `paint` 事件中绘制；Leafer 重绘不会擦掉它。DPR、viewport、节点缩放和旋转统一进入绘制矩阵，DOM 回退则使用 CSS transform。

| 形态 | 绘制与事件边界 | 当前范围 |
| --- | --- | --- |
| A：独立叠层 | 自己的 `paint`；DOM 子元素交互，背景穿透到 Leafer | ComponentLayer 已接入；整层在主画布上方 |
| B：共享 Leafer 主画布 | 研究原型在 `render.after` 补画；必须与浏览器 paint 生命周期协调，并仲裁事件 | 未接入产品 |
| C：包裹整页 | 内层 canvas 也被捕获，需要独立量成本 | 未接入产品 |

`render.after` 的旧结论只适用于形态 B。形态 A 已支持平移、缩放和旋转，不必为这些能力改用 B。原生路径不靠 CSS transform 模拟图元位置；DOM 回退不存在捕获像素与命中几何分离的问题，可以使用 CSS transform。

静态组件不主动轮询；DOM 或数据变化后请求 paint。合成动画可显式设置 `continuous`，rAF 只请求 paint，实际绘制仍在 paint 事件。CSS opacity 动画已验证区域像素变化；transform 动画与复杂视觉仍需按组件验收。

当前测试从消费仓库 `ui/` 在构建机运行：`npm run test:html-in-canvas:types` 与 `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a npm run test:html-in-canvas:browser`。历史原型 `/tmp/hic/{ov,lfr,mix,tf3}` 仅为研究证据，不能代替当前门禁。B/C 仍在活动规格中。
