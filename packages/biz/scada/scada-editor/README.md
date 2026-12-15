# 画面编辑器功能包（@zjarlin/scada-editor）

编辑态的唯一实现：Leafer 画布、工具条、选择检查器、属性/事件/动作面板、装饰与运动编辑、
组合图元保存（`composition/`），以及对外主组件 `IndustrialLibrary.vue`。
所有「在画布上把图元摆好并保存成图纸」的行为都收敛在这里，运行态另在 `scada-runtime`。

单独成包的理由是**它是 12 个包里依赖最多的一层**：要画布（Leafer）、要图元目录（widgets）、
要图元编译器（symbols）、要 FBD 块定义与连线浮层（fbd）、要 AI 挂件（agent）、要宿主端点（host）。
把这些都塞进装配壳，任何只想「跑一张已发布画面」的宿主也会被拖上整套属性表单与 Leafer 编辑器。
反过来，编辑器本身不含页面、不含资产接口、不含运行器——它是一个可以被任意宿主摆进布局的组件。

## 目录

| 路径 | 职责 |
| --- | --- |
| `frontend/graphics/IndustrialLibrary.vue` | **对外主组件**：图库 + 画布 + 属性面板 + 工具栏 + `CanvasAgentTools`，编辑态与 `mode: 'run'` 预览共用 |
| `frontend/graphics/DrawingCanvas.vue` | Leafer 画布本体：选择、拖拽、缩放、旋转、连线、HTML 图元快照探测 |
| `frontend/graphics/DrawingToolbar.vue` `DrawingStatusBar.vue` `CanvasNavigation.vue` `PanelRail.vue` | 编辑动作的唯一可见入口：连线、复制/删除、撤销重做、适应画布、状态栏与缩放 |
| `frontend/graphics/SelectionInspector.vue` `InspectorTabs.vue` `FloatingPropertyForm.vue` `PropertyListEditor.vue` | 检查器与属性表单（浮动/CAD 布局与固定面板两种形态） |
| `frontend/graphics/ShapeProperties.vue` `ShapeInputSection.vue` `ShapeOutput.vue` `ShapeAppearanceRules.vue` `StateSwatches.vue` `VisibilityConditionEditor.vue` | 形状属性、可写输入、输出投影、外观规则、状态取色、显示条件 |
| `frontend/graphics/DecorationEditor.vue` `MotionBar.vue` `CapabilityComposer.vue` `SymbolToolbar.vue` `SourceComponentPropsEditor.vue` | 装饰件、运动参数、能力开关组合、图元工具条、组件图元的 props 编辑 |
| `frontend/graphics/EventBindingsEditor.vue` `EventBindingRow.vue` `EventActionEditor.vue` `HttpActionFields.vue` `DialogActionFields.vue` `AssetReferenceField.vue` `asset-choices.mjs` | 事件绑定与动作字段（HTTP / 画面 / 流程 / 脚本 / 弹窗 / 提示）；资产引用字段永远是下拉（候选由宿主注入；清单为空时下拉里只剩「手填标识」并提示当前租户还没有这类资产） |
| `frontend/graphics/RuntimeReadings.vue` `CanvasDataDialog.vue` | 编辑期的运行读数展示与「数据绑定」预览弹窗 |
| `frontend/graphics/useDrawingWorkspace.ts` `useDrawingInteractionEvents.ts` `useDrawingRuntimeEvents.ts` `useCanvasTheme.ts` | 工作区状态、交互事件、运行事件与主题的组合式函数 |
| `frontend/graphics/*.css` | `workbench.css`、`event-bindings.css`、`motion-bar.css`、`symbol-toolbar.css`；组态皮肤令牌 `scada-theme.css` 归 `@zjarlin/scada-widgets`（本包按别名 `@scada-widgets/graphics/scada-theme.css` 引） |
| `frontend/graphics/composition/` | 组合图元：`render-scene.mjs`（分层渲染副本与诊断）、`symbol-code.mjs`（项目图元标识：`custom_` 前缀 + 名称拼音派生，主体上限 73 位、重名加序号、落库只读不可改）、`CompositionSaveDialog.vue`（标识框 `readonly`，只收名称）、`messages.ts`，契约见该目录 README |
| `frontend/graphics/messages.ts` | 本包中英文词条 |
| `frontend/graphics/README.md` | 图库/绘图指令/scene API/形状限制的历史说明，与本文件互补 |

## 对外契约（改动前必读）

`IndustrialLibrary` 的 props：`plugins`、`catalog`、`document`、`documentKey`、`managed`、`mode`、
`saving`、`readings`、`highlightNode`、`pageData`、`initialCategory`、`layout`（`auto` / `standard` / `cad`）、
`fill`、`runtimeState`、`formValues`、`connected`、`startupViewName`、`apiAssets`、`screens`、`flows`、
`scripts`、`industrialScene`、`industrialMapping`、`componentRenderer`（`auto` / `dom`）、
`sceneView`（`2d` / `3d`，只用于隐藏 2D 顶栏动作并让键盘不再删除隐藏画布里的对象）；emits：`assets`、`action`、`input`、`event`、`save`、`dirty`、`change`、`mode`、
`request`、`startup`、`industrial-scene`、`industrial-mapping`；expose：`markSaved`、`dispatch`、
`document`、`dirty`、`openDrawing`、`downloadDrawing`、`exportDrawingSvg`。

宿主拿 `document()` 后自己提交保存；本包**不直接调资产接口**，也不认识宿主工具栏。

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `peerDependencies` | 场景、目录、运行读数、事件与装饰校验（本包引用最多） |
| `@zjarlin/scada-widgets` | `peerDependencies` | 图元插件协议与内置图元 |
| `@zjarlin/scada-symbols` | `peerDependencies` | 图元编辑器弹窗与图库列表 |
| `@zjarlin/scada-fbd` | `peerDependencies` | `FBD_PLUGIN` 块定义与 `DataConnections` 浮层 |
| `@zjarlin/scada-host` | `peerDependencies` | 资产端点、登录身份、词条 |
| `@zjarlin/scada-agent` | `peerDependencies` | 画布 AI 挂件（`CanvasAgentTools`） |
| `@zjarlin/canvas-kernel` | `peerDependencies` | 画布引擎与插件契约 |
| `@zjarlin/ui-kit` | `peerDependencies` | 面板与卡片组件 |
| `@zjarlin/ui-foundation` | `peerDependencies` | 标识派生：`value/identifier`（`uniqueIdentifier`）与 `value/name-identifier`（`identifierFromName`，拼音转写，唯一实现处）；`composition/symbol-code.mjs` 用它把组合图元名称转成 `custom_*` 标识 |
| `leafer-ui` | `peerDependencies`，`2.3.1` | Canvas 渲染、选框、拖拽与变换；版本钉死，宿主 Vite 需 dedupe |
| `vue` `vue-i18n` `vue-router` `element-plus` | `peerDependencies` | 界面、词条、路由快照与控件 |

方向：**只能依赖上面这些**。`scada-editor` 不被 `scada-kernel` / `scada-widgets` / `scada-symbols` 反向依赖；
`scada-runtime` 与 `scada-ui` 可以依赖本包，反过来不行。

## 边界

- 不做页面与菜单：没有 `frontend/views`，不声明 `v-meta`；页面在 `scada-ui` / `scada-runtime` / `scada-symbols`。
- 不做运行器：`mode: 'run'` 只是把同一组件切到只读展示，正式运行在 `scada-runtime/ProjectDrawing.vue`。
- 不做图元作者：源码编辑器、模板编译、图库管理在 `scada-symbols`；本包只打开它的弹窗。
- 不做请求与保存：所有读写经上层注入；本包不写后端 URL、不拼租户头。
- 不做三维：3D 预览与生成在 `scada-3d`；本包只接收 `industrialScene` / `industrialMapping` 并随图纸上抛。
- 不建第二套设计器：全仓只有一个 `DrawingCanvas`；出现第二个 SVG 设计器即视为缺陷。

## 验收

```bash
cd /path/to/<repo>
node --test studio/packages/biz/scada-editor/tests/render-scene.test.mjs
```

本机最近一次实测：`# tests 7 / pass 7 / fail 0`。

以下验证需要宿主完整依赖与浏览器，在 182 TeamCity 的消费仓库执行：

| 内容 | 命令 |
| --- | --- |
| 类型检查与全量前端测试 | `cd ui && bun run typecheck && bun run test` |
| 画布 + AI 挂件浏览器验证 | `cd ui && bun run test:canvas-agent:browser`（`scripts/verify-web.mjs`，Playwright 驱动系统 Chrome） |
| 画布表单状态 | `cd ui && bun run verify:canvas-form-state` |
| FBD 同画布计算 | `cd ui && bun run verify:fbd` |
| 数据绑定 | `cd ui && bun run test:data-binding && bun run verify:data-binding` |
