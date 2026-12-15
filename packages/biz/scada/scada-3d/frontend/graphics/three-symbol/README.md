# Three.js × Vue × LeaferJS 图元实验

这是一份能直接跑、也能被自动化验收的最小样例，回答的问题是：

> 用 Three.js 写的 Vue 图元，到底能不能出现在 LeaferJS 画布里？

结论不是一句「能 / 不能」，而是三种接法：

| 接法 | 代码 | 是否真的进入 Leafer 主画布 | 适用场景 |
| --- | --- | --- | --- |
| `ComponentLayer` + Vue SFC（`auto`） | `ThreeTank.vue` + `THREE_TANK_PLUGIN` | **否**。Vue 组件叠在 Leafer 画布上方；`auto` 只是尝试用 Chrome 的 `drawElementImage` 把 DOM 光栅化到叠层 canvas | 运行态交互、动画、需要完整 Vue 生命周期 |
| `ComponentLayer` + Vue SFC（`dom`） | 同上，`renderer="dom"` | **否**，就是普通 DOM 叠层；Three.js 自己合成，最稳 | 不要求 SVG 导出、不要求单 canvas |
| 自定义 Leafer `Rect`（覆写绘制入口） | `leafer-node.ts` | **是**。Three.js 先渲染到离屏 canvas，再由 Leafer 主画布同一帧 `drawImage` | 要选择/拖拽/缩放归 Leafer、要单 canvas 合成、可作为导出快照起点 |

`auto` 与 `dom` 的每帧成本不同：`auto` 会在每个 paint 周期调用
`drawElementImage` 回读组件，`dom` 交给浏览器合成、不做回读。`ui/scripts/three-leafer`
的验收页已提供 `auto` / `dom` 切换与 `paintStats()` 读数；2026-12-12 本机
headless Chromium + SwiftShader 下，Three.js 罐体连续动画的自动模式平均 paint
约 31.25 ms，切到 `dom` 后 420 ms 内不再增长。真实 GPU 的绝对数字需另测，
但连续 Three.js 动画优先 `dom` 的成本结论成立。

## 为什么不能把 WebGL canvas 直接塞进 `Leafer Image`

- `leafer-ui` 的 `Image` 公开字段是 `url?: string`（以及 fill/background），
  没有接收 `HTMLCanvasElement` 的公开入口；`LeaferImage` 内部虽然有 `view` 配置，
  但那不是 UI 节点契约，也不解决 WebGL 绘制缓冲在合成后被清空的问题。
- `Canvas` 节点是可行中转：它是 2D 画布，`context.drawImage(three.canvas)` 后再 `paint()`。
  本实验选择了更直接的 `__drawFast` 覆写，少一层 2D 中转。
- `Rect` 的**简单**绘制入口是 `__drawFast`；`__drawContent` 只对声明了 `__drawAfterFill`
  的数据（例如 Leafer 自己的 `Canvas` 节点）生效。所以 `leafer-node.ts` 两个都覆写：
  前者负责当前版本，后者兜住 Leafer 升级后的调用路径变化。
- 一旦节点带上 `cornerRadius`、多段 `fill`、阴影或 `filter`，Leafer 的
  `__checkComplex` 会把它判成复杂节点并改走 `UI.__draw`，这时 `__drawFast` **不再被调用**。
  只覆写前两个的症状是「不加圆角好好的，一加圆角整块变空白」，所以第三个入口
  `__draw` 也要接管。验收脚本会真的给节点加 `cornerRadius` 再采样一次主画布像素。
- 每帧必须**先 `renderer.render()`、再在同一任务里 `drawImage`**，不要只靠
  `preserveDrawingBuffer`；后者会拖慢 GPU，而且仍不是 Leafer 导出的通用解。

## 文件

| 文件 | 职责 |
| --- | --- |
| `scene.ts` | 与框架无关的 Three.js 罐体场景；共享给 Vue 组件和 Leafer 节点 |
| `ThreeTank.vue` | 真实 Vue SFC：挂载 Three.js canvas、ResizeObserver、rAF 动画、卸载释放 |
| `plugin.ts` | 组件图元声明；`defineAsyncComponent` 保证 three 只在图元真正挂载时加载 |
| `leafer-node.ts` | `Rect.__drawFast` / `__drawContent` / `__draw` 三入口覆写版本 + `render` 图元声明 |
| `index.ts` | 对外入口 |

## 本地验收

```bash
cd ui
CHROMIUM_PATH=/nix/store/.../bin/chromium bun run test:three-leafer:browser
```

证据落在 `ui/artifacts/three-leafer/`：总览、三种接法各一张截图，以及像素采样结果。
七条断言里有三条是针对「看起来像成功、其实是叠层」的假阳性：

- 原生格必须**没有** `canvas[data-three-tank="canvas"]`，像素只能来自 Leafer 主画布；
- 连续两帧的采样指纹必须不同，证明 Three.js 动画真的触发了 Leafer 重绘；
- 给节点加 `cornerRadius` 触发复杂绘制分支后仍要有像素。

`auto` 这一格会明确记录 `data-renderer` 是 `canvas` 还是 `dom`。若是 `canvas`，脚本会直接读
`.component-canvas` 的像素（而不是只看截图），确认 `drawElementImage` 真的把嵌套 WebGL canvas
捕获进去了；某些 Chrome 版本会静默画空，这时应把该图元切到 `renderer="dom"` 或走
`leafer-node.ts` 的原生节点。

## 进产品前还要做什么

- 若要把它注册成产品内置图元，在 `scada-widgets/frontend/workspace/symbol-plugins.ts`
  加入 `THREE_TANK_PLUGIN`；`THREE_TANK_LEAFER_PLUGIN` 的 `render` 会静态引入 three，
  不要和编辑器首屏放在同一个同步 chunk 里。
- 多实例共享 Three.js 场景/几何、WebGL 上下文上限（浏览器一般 16 个）、后台标签页暂停
  rAF、`webglcontextlost` 恢复，都需要在真实画面规模下另做验收。
- 导出 SVG 只能拿到 `parts` 静态兜底；需要导出三维画面时，应导出 `Canvas` 快照或位图，
  不能假装 SVG 里还有可交互的 WebGL。
