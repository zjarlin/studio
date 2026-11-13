# HTML-in-Canvas：命中测试与事件归属

负责人：画布。范围：ComponentLayer 与 Leafer editor 的交互边界。

[已完成的独立叠层](../../finished/html-in-canvas-component-layer/README.md) 是 Leafer 的兄弟层。运行态的真实点击由浏览器命中 DOM 子元素，不传播到兄弟 Leafer canvas；背景穿透到 Leafer。编辑态通过 `pointer-events:none` 与 `inert` 让选择、拖拽归 Leafer。overlay canvas 自身必须 `pointer-events:none`，内部可交互节点设 `auto`；Leafer 主 canvas 不能设 `none`。

旧研究中的“双份派发”和 window capture 仲裁适用于 DOM 挂在同一张 Leafer 主 canvas 下的形态 B，不能套到形态 A。形态 B 尚未接入产品。

当前 Chrome for Testing 157.0.8103.78 在 DPR 1/1.5/2 下已验证：按钮、input、焦点与选区、请求上抛、viewport 缩放平移、30° 旋转及 AABB 负样本、重叠顺序、编辑态选择拖拽、回退保留状态。命中与像素均由真实浏览器验收。

运行：消费仓库 `ui/` 下 `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a npm run test:html-in-canvas:browser`。

select/date 弹层的历史证据在 `/tmp/cuiprobe/{in46.txt,sel.txt,sel-open.png}`；当前叠层的输入能力补测见下节，不据此承诺完整复杂编辑器。后续待办保留在 `hit-testing.feature`。

## 当前叠层复杂控件验收（2026-11-13）

在 182 隔离目录 `/opt/feature-progress-20261113`，Chrome for Testing 157.0.8103.78、Linux/Xvfb，DPR 1/2 已通过 21 项断言。直接消费当前 `ComponentLayer`，未复制渲染器；安装、运行均不在 Mac。

```bash
cd ui
CHROME_EXECUTABLE=/path/to/chrome DISPLAY=:101 npm run test:html-in-canvas:controls
```

- 初始位置及缩放平移后：textarea 真实输入、键盘选区，普通文本鼠标拖选与偏移负样本，原生 select 键盘选择，日期字段输入。
- IME 通过 CDP `Input.imeSetComposition` / `Input.insertText` 验证浏览器组合管线、事件、提交与焦点；不是操作系统输入法候选窗验收。
- DOM 回退保留值，设计态节点 inert，卸载后控件和叠层 canvas 均清理。
- 原始结果 `controls-browser.log`；JSON 与渲染截图 `ui/artifacts/html-in-canvas-controls/`。无浏览器运行异常。

H3.3 的 select/date 浏览器弹层像素归属与操作系统 IME 仍保留活动状态，不用日期输入成功代替日历面板验证。
