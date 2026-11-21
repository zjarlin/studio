# SCADA 功能包维护指南

## 适用场景与职责边界

- 提供 SCADA 画面、SVG 元素级绑定、流程编排和实时运行能力。
- 页面是可被 Vue 3 管理后台宿主加载的页面包，不提供登录、路由、侧栏或令牌存储。
- 设备协议不使用本包重新实现；通过 `ScadaDeviceGateway` 接宿主现有 IoT 运行时。

## 真实依赖入口

- 页面注册入口是 `packages/biz/scada-ui/pages.ts`（菜单页只有 `scada/{screen,text-to-3d}/index` 与带权限门控的 `scada/symbols/index`；`scada/project` 已退役）。
- HTTP 客户端是 `packages/biz/scada-host/src/api/scadaApi.ts`；画布插件与宿主接线是 `src/module.ts`。
- 画布设计器是 `packages/biz/scada-editor/src/graphics/DrawingCanvas.vue`，运行态读数在 `RuntimeReadings.vue` 与 `src/workspace/`。
- 后端入口是 `src/main/kotlin/site/addzero/studio/scada/ScadaFeature.kt`。
- 工业矢量图库入口是 `packages/biz/scada-editor/src/graphics/IndustrialLibrary.vue`，公开的图元与命令 API、依赖版本、最小示例、生命周期和验证命令见 [图库指南](../../../packages/biz/scada-editor/src/graphics/README.md)。支持文件编辑和宿主管理的工程编辑，公开绑定与运行采样协议。宿主注入保存、设备选择和真实采样；不要在组件内建立第二套工程或设备服务。

## 公共页面

- `scada/text-to-3d/index` 复用现有 Agent 结构化生成服务；协议、坐标单位、资源释放和 CLI 使用见 [text-to-3d/README.md](../../../packages/biz/scada-3d/src/views/scada/text-to-3d/README.md)。宿主提供 Three.js 依赖，禁止执行模型返回的代码或创建第二套模型代理。
- 工艺三维语义层是 [industrial/README.md](../../../packages/biz/scada-3d/src/views/scada/text-to-3d/industrial/README.md) 的 `industrial-scene` DSL：设备、端口、介质与管线由协议校验，几何由 `industrial/compile.mjs` 确定性生成；文本模型只产出 DSL，禁止直接输出三角网格或渲染参数。

```text
scada/screen/index
scada/text-to-3d/index
scada/symbols/index
```

「组态」目录的 URL（`/scada`）由宿主 `ui/pages.config.json` 的 `directories` 提供，不归本包任何一页：
目录是应用的路由命名空间，URL 若由某个页面钉住，那一页随它的包下线时目录就退回拼音，`system_menu` 旧目录行
按 URL 认领不到 → 停用，挂在下面的页面全部从侧栏消失。所以 `scada/screen/index` 的 `v-meta` 也只写
`parentName` + `name`；要钉某一页自己的 URL（如 `/scada/published/:code` 之类）写包根
`pages.config.json` 的 `pages`，不要往 `.vue` 里补 `path` / `parent`。`scada/project/index` 已退役 —— 它与画面工作台
是同一份 `ProjectWorkspace`，重复入口由宿主路由 `/scada/project → /scada/screen` 兜住。

流程编排、运行预览、脚本、图元工坊与接口库不再单独成页：它们是 `ProjectWorkspace`
里的工具/页签，用 `?tool=drawing|flows|workshop|variables|…` 深链接进入。

## 不可破坏的约束

- `src/main/resources/scada-runtime/script.mjs` 是共享受限解释器，浏览器通过 `@zjarlin/scada-evaluator` 直接使用同一份源码，不另建转导出文件，`assets.mjs` 从宿主提供的变量/函数定义与设备采样计算结果。宿主负责租户授权、持久化与调用频率；本包不创建租户或读取设备协议。画面绑定可引用稳定 `variableId`，宿主将 `VariableReading[]` 作为 `drawingReadings` 第四参数传入。
- 变量运行错误、坏质量与过期状态必须向依赖项传播，不能用零值填充。解释器禁止访问原型成员，限制递归、循环与字符串长度；服务端调用必须保留执行时间和内存限制。共享源码由宿主构建复制到离线资源，禁止另写一份解释器。
- 变量来源只有四种：`INTERNAL`（保存值）、`DEVICE`（设备点位）、`API`（接口取值）、`EXPRESSION`（计算）。接口变量用 `api` + `path` + `maxAgeMillis` 声明，值来自宿主预取的 `apis` 快照（按变量代码索引），解释器不发请求；`evaluateAssets` 第五参数、`previewResource` 第六参数、`previewControl` 第八参数传这份快照。质量与新鲜度与设备点位同一套：无快照 MISSING、过期 STALE、请求失败 BAD，不能用常量兜底。宿主接口与带调用逻辑的接口只能在浏览器取值，JVM 侧显式返回错误。
- `analyzeAssetReferences(assets)` 从同一语法树和画面的稳定 `variableId` 推导引用及缺失/语法错误，`traceAssetReferences(analysis, assetId)` 返回直接依赖、直接使用方和间接受影响资产 ID。分析不执行脚本，不持久化关系；传入范围必须已由宿主按租户授权。宿主负责链接、未保存修改保护和重新加载，不能把不完整的静态分析当成服务端删除授权或运行成功证明。

- SVG 元素身份只认 `data-scada-id`，不得改成 CSS 选择器、元素下标或 DOM 路径。
- 流程 JSON 不允许执行任意脚本；表达式解析必须留在白名单边界内。
- 设备不可读、不可写或未配置时不能返回零值或静默成功。
- 画面、流程和资产的更新必须携带 `expectedRevision` 做乐观锁。

## 基本形状

`scene.mjs` 的 `version: 1` 图纸增加可选 `shapes` 集合，旧图纸仍可读取。基本形状可通过 `binding` 插槽绑定租户变量或设备点位，`drawingReadings` 同时返回 nodes/shapes 的质量与读数；托管文本形状只在运行视图显示数值，不回写设计文本。`appearanceRules` 可引用绑定变量，以 16 条以内的有序数值比较驱动填充色、描边色或隐藏；只对 GOOD 且新鲜的数值生效，服务端重复做白名单校验。`animations` 使用同一绑定，经有限量程的线性映射计算缩放倍数、旋转增量与 X/Y 位移；缩放可限制到水平或垂直轴，`animationOrigin` 是 0–1 百分比的缩放/旋转共用中心。坏质量、过期和非数值不产生几何效果，运行结果不能回写设计文档。宿主必须校验形状的设备归属、变量引用并处理跨租户引用转换。基本形状用 `addShape/updateShape/remove` 命令，经同一事务、历史和 SVG 导出处理；几何与纯色白名单在文档边界校验，禁止透传渲染参数。详见图库指南。

绑定文本的输出配置与排版 API 见 [图库指南](../../../packages/biz/scada-editor/src/graphics/README.md)。共享 `text-fit.mjs` 的 `fitShapeText` 返回显示文本、运行字号及截断状态；不能将这些运行结果写回设计资产。类型不匹配由 `drawingReadings.outputMismatch` 暴露，宿主按需展示提示。图形交互输入配置、值归一化及事件边界也见 [图库指南](../../../packages/biz/scada-editor/src/graphics/README.md)；共享组件只发出输入意图，宿主与服务端负责用户确认、租户授权、持久化 binding 解析和设备写入，不可将客户端目标当作权威。

基本形状事件复用 `DrawingEventBinding`、`EventBindingsEditor.vue` 和 `useDrawingRuntimeEvents`，通过 `action` emit 交给宿主执行。LOAD 随运行态进入或宿主替换图纸触发，节点与形状的 TIMER 共用切图/卸载清理；不要在共享画布执行脚本或直接写设备。按住事件由 `useDrawingInteractionEvents` 在运行态根据 `reactionMillis`（0 至 9999 毫秒）派发一次；`equivalentKey` 使用稳定的 `KeyboardEvent.code` 组合并避开文本输入控件。切图、退出运行态、窗口失焦和卸载均取消在途按住计时。

## 验证

```bash
./kotlin build -m scada
node --test packages/biz/scada-kernel/src/graphics/scene.test.mjs
```

以上从 Studio 根执行。运行态脚本的三个 `.mjs` 用例（`assets.test.mjs` / `imports.test.mjs` / `control-assets.test.mjs`）
已在 `8bc8a307` 随插件目录清理一并删除；同源校验现在由 `lib/biz/scada/src/test/./ScadaRuntimeTest.kt`
与 `packages/common/online-openapi/test/*`（逐条比对两份 `validateApiContent`）承担。前端验证在消费方现有 Vue 宿主运行，当前父仓库的入口为 `ui`；不得为验证在本包新增应用壳。

## JVM 后台计算

`site.addzero.studio.scada.runtime.ScadaEvaluator.evaluate(inputJson)` 消费包含 `assets`、`observations`、`now` 的 JSON，返回变量读数数组。`NodeScadaEvaluator` 使用同一份脚本资源，不执行用户输入为 JavaScript，不持有租户身份、会话或数据库。依赖 Node 22+；宿主以 `SCADA_NODE_EXECUTABLE` 指定可执行文件，默认从 PATH 找 `node`。桌面必须传入打包的原生 Node。

解释器随 JAR 的 `scada-runtime/` 资源发布，每次计算使用独立 Node 进程、64 MiB 堆、3 秒超时，取消后回收进程和临时目录。输入/输出均限制 32 MiB，不继承数据库凭据和 NODE_OPTIONS。宿主负责周期、租约、修订校验、坏质量处理及最新值/历史持久化。验证入口是父仓 `ScadaVariableRuntimeTest` 的真实 SQLite 与 Node 测试；共享定义测试仍通过 `ui/src/runtime/assets.test.mjs` 入口运行。

## 草稿试算

`previewResource(resource, arguments, assets, observations, now, apiValues)` 临时替换目标定义，只计算它及依赖变量，返回 value/quality/sampledAt/message/inputs；`apiValues` 是宿主按 `content.api`/`content.path` 预取的接口读数。参数仅接受有限数值、布尔或最多 16384 字符的文本，按值传递而非拼入脚本；变量不接受参数。`evaluateAssets` 可选第四参数为目标变量代码数组、第五参数为接口读数快照，省略时仍计算所有变量。JVM `ScadaEvaluator` 输入设置 `action="preview"`、`resource`、`arguments`，其余字段不变，返回试算对象。宿主负责草稿身份和修订、租户授权、设备采样与并发限制；试算不得保存资产、运行状态、最新值或历史。


## 历史大屏资产兼容

前端大屏独立编辑器已退役，统一使用普通 `SCREEN` 画面。历史 `DASHBOARD` 资产仍保留租户修订、归档、引用校验与工程包导出能力；schema 与指令的唯一事实源是 `src/main/resources/scada-runtime/dashboard.mjs`，随 JAR 发布并被 `ScadaEvaluator` 一并复制。不要恢复独立大屏页面或浏览器专用渲染器。

- 后端 JVM 侧在 `ScadaAssetValidation.kt` 校验画布、组件、矩形与绑定，`ScadaAssetStore.kt` 单独限制每租户 200 个大屏并校验变量归属与设备归属；`references(asset, target)` 保证仍被大屏引用的变量不能归档。
- 侧边工作线程在保存前调用同一份 `validateResource`，因此 JS 与 JVM 的校验必须同时更新。
- `SCREEN_REF` 组件只保存画面代码 `viewId` 与摆放；保存前必须确认该画面存在，画面被大屏引用时不得删除。运行态由宿主用 `drawingReadings` 解析被引用画面的节点状态。
- 未绑定、无数据、坏质量、过期一律显示离线，不使用零值或设计色。

## 资产复用计划

`scada-runtime/imports.mjs` 的 `planAssetImport(sourceState, targetState, input, targetDeviceIds)` 为宿主已授权的两份资产状态计算只读计划；JVM `ScadaEvaluator` 输入 action="plan-import"，字段为 source/target/request/targetDevices。模块选择 views/variables/functions/scripts/flows/dashboards 自动带入传递依赖（流程带入脚本及其位号、函数，大屏带入画面与变量），复用同标识兼容资源需明确传入 reuseIds；设备变量、画面与大屏直接设备绑定及流程设备读写节点使用 bindings 显式映射。

返回 assets/items/conflicts/bindings/accepted/layout。assets 暂保留来源身份，宿主必须在原子提交时重新分配身份并映射画面与大屏的 variableId；大屏 SCREEN_REF 使用画面代码，不需要身份改写。本包不创建数据库记录或执行用户函数。宿主必须校验双方权限、映射设备归属、预览及提交修订、容量和请求大小，并且不复制运行配置与历史。存在冲突时不得部分导入。该脚本的 Node 用例已随 `8bc8a307` 删除，现由 JVM 侧 `ScadaAssetPreviewTest` / `ScadaRuntimeTest` 覆盖。

## 图纸运行态事件

`packages/biz/scada-editor/src/graphics/useDrawingRuntimeEvents.ts` 是运行态周期与读数变化的公共入口；最小配置、周期限制与清理语义见图库 README。宿主传入 `drawingReadings` 已解析的读数、当前租户/画面 context、运行态 active 和 dispatch，禁止直接将原始采样当作有效事件值。加载画面时停用 active；离开画面后宿主的异步动作必须检查上下文再继续执行。

## 控制逻辑点值试算

控制文档的 `fbd.tags` 与 `sfc.tags` 声明可携带 `variableId`，绑定同租户 `VARIABLE` 的稳定身份；`value` 保留为本地试算值，试算只有未绑定标签使用它。引用分析、保存、归档保护及跨租户引入都消费该绑定，引入后宿主重映射身份。

`controlInputs(resource, assets, mode)` 返回当前图所需的传递变量依赖；`previewControl(resource, assets, observations, now, mode, state, singleStep)` 复用变量求值、FBD/SFC 内核，返回 value/quality/sampledAt/inputs。JVM 解释器 action `control-devices` 返回需要采样的设备身份，action `control-preview` 返回试算结果。宿主必须校验租户上下文、保存资产及预期修订、设备归属，禁止用草稿替代保存定义；state 仅为当前图的临时步状态，不持久化也不触发设备动作。坏质量、缺失或过期返回空结果及实际质量，不能退回常量。验证从父仓运行 `./studio/kotlin test -m iot --include-classes='*ScadaAssetPreviewTest'`（原 `control-assets.test.mjs` 已随 `8bc8a307` 删除）。
