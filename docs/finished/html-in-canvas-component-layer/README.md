# HTML-in-Canvas：ComponentLayer 独立叠层

2026-11-12 完成首个切片：构建期注册的 Vue 组件进入独立 drawable canvas；能力不完整或绘制失败时自动回到普通 DOM。六组研究的其他范围仍在 [活动索引](../../features/README.md) 维护。

## 实现与使用

入口为 `packages/common/canvas-kernel/frontend/core/ComponentLayer.vue`。`drawable-dom.ts` 收口实验 API、DPR 和几何变换；`useDrawableCanvas.ts` 管理 paint 调度、可见性、ResizeObserver、DPR 监听、KeepAlive 与清理。

| 选项 | 默认 | 作用 |
| --- | --- | --- |
| `renderer` | `auto` | 探测 drawElementImage、requestPaint、updateElementGeometry；`dom` 强制回退 |
| `continuous` | `false` | 显式开启 rAF 请求 paint，供合成动画刷新 |

组件实例暴露 `renderer`（是否使用原生路径的布尔值）、`reason`、`requestPaint()`、`paintCount()`。正常状态为 `native`；回退原因有 `unsupported`、`requested-dom`、`paint-timeout` 或原始绘制异常消息。绘制异常与超时在该实例内保持 DOM，避免反复失败。

绘制仅发生在 overlay 自己的 `paint` 事件。backing/client 像素比、viewport 平移缩放、节点缩放旋转依次进入绘制矩阵；旧 API 返回矩阵时显式同步几何，新 API 返回 void 时由浏览器同步。原生路径不使用 CSS transform 模拟图元位置，DOM 回退使用 CSS transform。

Teleport 移动同一批节点，保持 Vue 实例与表单值；错误回退时恢复焦点。overlay canvas 自身不接指针，内部节点运行态接收真实输入，设计态通过 pointer-events 与 inert 让 Leafer 选择拖拽。DOM 图元之间按 nodes 顺序绘制；整层在 Leafer 上方，不能与主画布图元任意交错。Leafer 主画布导出不会自动包含独立叠层。

静态组件不主动轮询。DOM、数据与布局更新会请求 paint，连续模式每帧请求 paint；停用、页面隐藏与卸载停止调度。可见非空内容请求 paint 后 2 秒无回调会回退。

## 解释器与安全边界

真实 Vue 组件由宿主构建，无需新增模板解释器或 unsafe-eval。DOM 光栅化不提供脚本隔离：数据库作者 HTML 仍走现有清洗、iframe sandbox 和静态快照；图元表达式、VB 取值和业务脚本引擎继续负责各自语义。不能因“用户自己写”就把作者源码当成可信组件。

## 验收

在 182 隔离目录运行，现有依赖以只读挂载方式使用，未修改 TeamCity checkout、未触发部署。Linux/Xvfb，Chrome for Testing **157.0.8103.78**，启动参数 `--no-sandbox --disable-gpu`，未开启实验特性 flag。DPR **1、1.5、2**；初始 CSS 画布 800×500，viewport scale 1/1.25，rotation 0/30°。

从消费仓库 `ui/` 执行：

```bash
npm run test:html-in-canvas:types
CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a npm run test:html-in-canvas:browser
```

定向类型检查通过；浏览器 **38/38** 检查通过，console error/warning 和 pageerror 均为 0。完整原始结果见 [JSON](./evidence/chrome-157-dpr-matrix.json)，截图见 [DPR 2 原生绘制](./evidence/native-dpr-2.png)。

覆盖：区域像素及错误颜色/偏移负样本、真实输入与请求、viewport 和旋转命中、重叠顺序、编辑态选择拖拽、Leafer 重绘、CSS opacity 动画像素交替、Resize、KeepAlive、强制 DOM、绘制错误回退保留实例/焦点/选区、缺失几何 API 回退、删除与卸载清理。paint 超时、屏幕间动态 DPR 变化及页面隐藏有实现，但本次未单独故障注入验收。

父仓记录时基线 `60c3b54b554b123e780dee5216d0f2d59c63a369`，Studio 基线 `5e51a6f5387a0ec02084c08b65b5faf801e68076`；代码当时为未提交状态。文件摘要见 [manifest.json](./evidence/manifest.json)。

## 后续边界

Electron 未升级、未复测；其他浏览器、移动端、textarea/select/date/IME、Monaco 和 CSS transform 动画未由本轮验收。独立叠层的容量、内存与帧率预算尚未测；旧 render.after 共享主画布原型数字不代表本实现。全应用构建与线上业务页面未由本切片验收。
