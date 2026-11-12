# HTML-in-Canvas：命中测试与事件归属

负责人：画布。范围：ComponentLayer 与 Leafer editor 的交互边界。

[已完成的独立叠层](../../finished/html-in-canvas-component-layer/README.md) 是 Leafer 的兄弟层。运行态的真实点击由浏览器命中 DOM 子元素，不传播到兄弟 Leafer canvas；背景穿透到 Leafer。编辑态通过 `pointer-events:none` 与 `inert` 让选择、拖拽归 Leafer。overlay canvas 自身必须 `pointer-events:none`，内部可交互节点设 `auto`；Leafer 主 canvas 不能设 `none`。

旧研究中的“双份派发”和 window capture 仲裁适用于 DOM 挂在同一张 Leafer 主 canvas 下的形态 B，不能套到形态 A。形态 B 尚未接入产品。

当前 Chrome for Testing 157.0.8103.78 在 DPR 1/1.5/2 下已验证：按钮、input、焦点与选区、请求上抛、viewport 缩放平移、30° 旋转及 AABB 负样本、重叠顺序、编辑态选择拖拽、回退保留状态。命中与像素均由真实浏览器验收。

运行：消费仓库 `ui/` 下 `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a npm run test:html-in-canvas:browser`。

textarea、select/date 弹层、普通文本选区、IME 的历史证据在 `/tmp/cuiprobe/{in46.txt,sel.txt,sel-open.png}`；本次叠层未重新验收这些能力，不能据此承诺复杂编辑器。后续待办保留在 `hit-testing.feature`。
