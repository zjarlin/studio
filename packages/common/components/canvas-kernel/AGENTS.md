# Canvas Kernel Agent 使用指南

## 职责边界

本模块是 Vue 3 + LeaferJS 的通用画布内核。它负责 App/world/editor 生命周期、坐标与缩放、图元注册、属性/事件/界面贡献、插件生命周期和纯函数自动布局；不认识行业位号、流程节点、表单字段、项目权限或持久化协议。

业务域应在独立插件或宿主适配层中消费内核。禁止在 `core/`、`layout/`、`plugin/registry.mjs` 中加入行业分支，也禁止执行插件字符串脚本或 `eval`。

## 真实依赖入口

- Vue 3 与 LeaferJS 依赖由消费方前端宿主提供。
- 公共入口是 `frontend/index.ts`；仓库内可直接按源码路径导入。
- `package.json` 仅声明源码 exports，当前没有外部 npm 发布坐标。
- **本模块不含任何图元几何。** 图元定义是数据，存在业务库里（本仓为 `iot_scada_asset.kind='SYMBOL'`），
  由宿主读出来按 `catalog` 传进来。`plugin/industrial-symbols.mjs` 是**工厂**（`industrialSymbolsPlugin(symbols)`），
  只负责把调用方给的图元包成插件并补纯代码贡献（属性 / 事件）；`symbols` 为空时返回 `undefined`。
- 所有接收 `catalog` 的函数默认 `[]`：漏注入时对引用了图元的场景报 `unknownSymbol`，而不是悄悄换一套内置图元画出来。

## 最小使用

```ts
import {
  CanvasSurface,
  registerPlugins,
  findSymbol,
  layoutDag
} from '@zjarlin/canvas-kernel'
import { industrialSymbolsPlugin } from '@zjarlin/canvas-kernel/plugins/industrial-symbols'

// symbols 由宿主提供：读库（全局 SYMBOL 资产）、读发布快照，或测试夹具。
const symbols = await fetchSymbols()
const plugin = industrialSymbolsPlugin(symbols)   // 空数组返回 undefined
registerPlugins(...[plugin].filter(Boolean))

const pump = findSymbol('centrifugal-pump', symbols)   // 找不到（或没传 catalog）直接抛错
const layout = layoutDag({ nodes: [{ id: 'a' }], edges: [] })
```

同一份图元内容复用同一个插件实例（按内容签名记忆化，最多保留 4 份）：注册表按 `id` 判等，
而 `catalog` 通常是 `computed` 出来的新数组，不记忆化的话每次刷新都会被判成「插件标识已注册」。

`CanvasSurface` 的 `editing=true` 是设计态，不派发图元业务事件；单击已命中对象只通过 `select(id)` 维护选中，双击已命中对象通过 `open(id)` 请求宿主打开属性表单（同一对象重复双击也发送）；`editing=false` 是运行态，原生点击、双击、按下、抬起、进入和离开统一通过 `event` emit 输出。宿主负责根据节点业务数据和插件事件贡献解释事件结果。

## 生命周期与错误

- `registerPlugins` 先完成整批校验与冲突检查，再注册并依次调用 `setup`。
- 任一 `setup` 抛错时回滚本批注册；`unregisterPlugin` 与 `clearRegistry` 调用 `dispose`。
- 插件 id、图元 id、属性 key、事件 id 冲突均 fail fast；详细问题由 `validateCanvasPlugin` 返回中文列表。
- 自动布局输入有环时抛错，不返回半成品。

## 新增插件

读取 `skills/symbol-plugin-authoring/SKILL.md`，按契约创建模块后运行：

```bash
node packages/common/components/canvas-kernel/skills/symbol-plugin-authoring/scripts/validate-plugin.mjs <plugin-module.mjs>
```

## 验证

从父仓 `ui` 执行前端编译：

```bash
bun x vue-tsc --noEmit -p tsconfig.canvas-kernel.json
NODE_OPTIONS=--max-old-space-size=8192 bun x vite build --mode development
```

定向类型配置覆盖内核、图形消费者与宿主插件清单，不载入全局组件注册声明；全应用类型检查仍是独立验收项。纯函数最终统一验收入口由父仓测试脚本收集；模块维护阶段至少保证消费方编译通过。图元模板（`frontend/template/`）与其余纯函数一样禁止引入 DOM/Leafer/`eval`，只为 catalog 生成 `parts`。

## 数据注入与请求上抛

- `SymbolPlugin.component` 默认只在运行态挂载；声明 `previewComponent: true` 后设计态也挂载，用于页面级控件的所见即所得预览（设计态不接指针事件，节点选择与拖拽仍归 Leafer 编辑器）。
- 宿主通过 `DrawingCanvas`/`IndustrialLibrary` 的 `pageData` 属性按节点 ID 注入数据；`ComponentLayer` 把数据挂到子组件的 `data` 属性上，并给出 `data-component-node`、`data-component-symbol` 定位钩子。声明 `propsFromConfig` 的组件还会收到按属性契约与运行绑定解析后的 `props`，组件只通过 `defineProps` 消费，不自行取数。
- 控件子组件抛出 `request` 事件（`NodeDataRequest`：`{ nodeId, kind, params }`）后，`ComponentLayer` → `DrawingCanvas` → `IndustrialLibrary` 逐层上抛给宿主；内核只转发，不访问网络、不执行动作。鉴权、取数、错误提示与变更动作均由宿主负责。

## 宿主消费与第三方组件

`IndustrialLibrary` 的 `plugins` prop 是现有图库编辑器的装配入口。多个实例共用注册表，`acquirePlugins` 引用计数在最后一个消费者卸载时释放其安装的插件。外部直接注册的插件仍由外部管理；`subscribeRegistry` 订阅必须在卸载时取消。

图元 `component` 由 `ComponentLayer` 在运行态按节点创建实例，返回设计态即卸载；`render` 扩展 Leafer group，返回清理函数。具体接法见 `skills/symbol-plugin-authoring/references/component-adapters.md`。节点 `config` 只允许有界 JSON 数据。静态 parts 提供缩略图/SVG 导出表示。

属性与界面贡献已在真实图库消费；运行动作通过 `action` emit 交给宿主。工业插件为图库宿主显式装配，内核仍无行业默认注册。编译通过不代表浏览器交互已验收。

HTML、模板、SVG、Vue 原始源码、路径及取值脚本均不设字符数上限，实时内联脚本不截断。Vue 编译只在宿主侧进行，内核保留 `html.vueSource` 或 `html.sourcePackage` 供编辑并消费 `html.source` 运行产物。多文件源码包的唯一前端数据契约与校验在 `frontend/template/source-package.mjs`：版本、入口、依赖与文件集，限定 128 文件、单文件 128 KiB、总源码 768 KiB；该新增包边界不改变旧单文件源码规则。`dependencies` 描述 Vue/ECharts 宿主运行时；`npmDependencies` 另存包名到精确版本的映射，不能覆盖 Vue/ECharts 单例。npm 编译入口是 `packages/biz/scada-symbols/frontend/graphics/symbol-source-package/index.mjs` 的 `compileSourcePackageWithNpm`，编译时解析依赖并内联运行产物，不能把 npm CDN 变成图元运行时网络能力。源码或依赖变化后必须重新编译，失败不得保存旧产物。

**不设安全边界**：图元库的定位是「作者自己的组件库」，作者 = 管理员，所以图元源码按**任意代码执行**对待（与 Vue SFC playground 一致）。预览走 `htmlLiveDocument`，`sanitizeHtmlSymbolLive` 原样返回作者正文（只保留 `htmlSymbolFragment` 的文档收敛——head 样式搬进片段、`html/body` 选择器改写到根类、`vh/vw` 折算，那是排版换算不是清洗），iframe **不设 `sandbox`**，CSP 是 `HTML_LIVE_CSP`（`*` + `'unsafe-inline' 'unsafe-eval'`，含 `connect-src`）。**不要用 `:sandbox="undefined"` 表达「不设 sandbox」**：`sandbox` 是 IFrameElement 上只读的 `DOMTokenList`，赋值 `undefined` 会落成 `sandbox="undefined"`，浏览器只打一行「invalid sandbox flag」而行属性照样生效、脚本全被拦（实测预览整块空白）。只能靠条件 `v-bind` 让这个键根本不存在。
静态快照继续使用 `sanitizeHtmlSymbol`（删脚本、删 `on*`、拒外链资源），它是「一张没有行为的图片」，画布/缩略图/SVG 导出走这条。能不能保存看 `htmlSymbolSavable()`：没有脚本的图元快照必须清洗出可见内容，**有脚本的图元快照只是缩略图兜底**，清洗失败不拦保存——否则「canvas + 脚本 + 远程图片」这类最常见图元根本存不进去。两条路径均保留 SVG 定义、渐变、滤镜和复用。
npm 包并非全部兼容，但拒绝的理由只能是「离线内联的编译模型做不到」（`require`/CommonJS、顶层 await、把远程 CSS 内联进产物），不能是安全。


## ComponentLayer 原生叠层

源码入口 `frontend/core/ComponentLayer.vue`，原生能力边界在 `frontend/core/drawable-dom.ts`，调度在 `frontend/core/useDrawableCanvas.ts`。自动探测三项 API，失败退回普通 DOM；`renderer="dom"` 强制 DOM，`continuous` 显式开启动画刷新。绘制只在 overlay 自己的 paint 事件中执行，rAF 只能请求 paint，不订阅或清空 Leafer 主画布。根节点的 `data-renderer-mode` 是请求模式，`data-renderer` 是实际路径，`paintStats()` 是诊断读数；宿主切换模式时不要复制这三份状态。

组件应由宿主构建并注册。不得把作者 HTML 移出既有 iframe sandbox，不得为本能力引入 eval 或运行时 Vue 模板编译。图元表达式、VB 取值和业务脚本引擎不属于本渲染层的替代范围。普通 DOM 回退可用 CSS transform，原生位置用绘制矩阵及几何同步。

## 源码图元请求与绘制边界

`HtmlLiveLayer` 的 `invokeApi` 是注入端口；内核只按已保存 API 标识与 JSON 变量发起请求，不接触业务鉴权或 token。`contextKey` 表示身份/租户版本：变化时重建 iframe 私有应用实例、清理 ready/位图状态并取消请求；普通 payload 更新、renderer 切换保留实例。取消、超时、卸载和旧响应的处理集中在 `html-api-bridge.ts`，不得在组件外重复安装无生命周期的全局消息处理器。

文件保存通过同一层的 `saveFile` 注入端口，宿主默认实现是 `saveHtmlBlob`。作者 `scada.saveFile(blob,name,mime?)` 只接受本节点接口下载的单次票据原Blob；自主生成的JSON/图片/表格使用 `scada.exportFile(blob,name,mime?)`。后者两侧验证真实Blob、单文件16MiB、文件名不含路径且UTF-8最多240字节，宿主限制每层4份/32MiB在途导出。完成、失败、取消、超时都释放额度，身份/运行态变化和卸载沿用桥取消机制。不得接受URL或给iframe加download权限。Promise完成表示宿主已触发保存并释放对象URL，不保证用户操作系统最终落盘。

回归在182执行：`node --experimental-strip-types --test studio/packages/common/components/canvas-kernel/tests/html-api-bridge.test.ts`，宿主 `ui/` 的 `verify-source-export.mjs` 与 `verify-host-symbol-api.mjs` 分别验证自生成文件真实字节/回收与既有下载上传。原始源码来源、生成夹具与负样本说明见 `ui/scripts/source-export/README.md`。

源码原生绘制的待验收实现位于 `source-drawable-runtime.mjs` 与 `source-drawable.ts`：opaque iframe 内部进行原生 drawElementImage，再传递 ImageBitmap 给父 canvas；父层沿用现有 frame 的 CSS 几何。不能直接把 opaque iframe 包进父 drawable 容器并宣称其内部已绘制。必须校验窗口来源、文档代数与像素预算，所有位图在合成或丢弃后关闭；不支持、超时、Teleport 等不兼容情况回退原 DOM 实例并暴露原因。默认事件驱动，持续动画由显式 continuous 配置开启。此段描述接线约束，**不代表产品路径已通过验收**，证据以 code-in-database 活动规格为准。

验证在消费仓库 `ui/` 的构建机环境运行：`bun run test:html-in-canvas:types`；`CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a bun run test:html-in-canvas:browser`。需要 headed Chromium，不用 headless 结果代替。详细 API、生命周期、回退原因和平台限制见 [完成切片](../../../docs/finished/html-in-canvas-component-layer/README.md)。
