# Canvas Kernel Agent 使用指南

## 职责边界

本模块是 Vue 3 + LeaferJS 的通用画布内核。它负责 App/world/editor 生命周期、坐标与缩放、图元注册、属性/事件/界面贡献、插件生命周期和纯函数自动布局；不认识行业位号、流程节点、表单字段、项目权限或持久化协议。

业务域应在独立插件或宿主适配层中消费内核。禁止在 `core/`、`layout/`、`plugin/registry.mjs` 中加入行业分支，也禁止执行插件字符串脚本或 `eval`。

## 真实依赖入口

- Vue 3 与 LeaferJS 依赖由消费方前端宿主提供。
- 公共入口是 `ui/src/index.ts`；仓库内可直接按源码路径导入。
- `package.json` 仅声明源码 exports，当前没有外部 npm 发布坐标。
- 工业图元只是 `plugin/industrial-symbols.mjs` 的内置示例，不是内核默认行为。

## 最小使用

```ts
import {
  CanvasSurface,
  registerPlugins,
  resolveSymbol,
  layoutDag
} from '@zjarlin/canvas-kernel'
import { INDUSTRIAL_SYMBOLS_PLUGIN } from '@zjarlin/canvas-kernel/plugins/industrial-symbols'

registerPlugins(INDUSTRIAL_SYMBOLS_PLUGIN)
const pump = resolveSymbol('centrifugal-pump')
const layout = layoutDag({ nodes: [{ id: 'a' }], edges: [] })
```

`CanvasSurface` 的 `editing=true` 是设计态，不派发图元事件；`editing=false` 是运行态，原生点击、双击、按下、抬起、进入和离开统一通过 `event` emit 输出。宿主负责根据节点业务数据和插件事件贡献解释事件结果。

## 生命周期与错误

- `registerPlugins` 先完成整批校验与冲突检查，再注册并依次调用 `setup`。
- 任一 `setup` 抛错时回滚本批注册；`unregisterPlugin` 与 `clearRegistry` 调用 `dispose`。
- 插件 id、图元 id、属性 key、事件 id 冲突均 fail fast；详细问题由 `validateCanvasPlugin` 返回中文列表。
- 自动布局输入有环时抛错，不返回半成品。

## 新增插件

读取 `skills/symbol-plugin-authoring/SKILL.md`，按契约创建模块后运行：

```bash
node packages/common/canvas-kernel/skills/symbol-plugin-authoring/scripts/validate-plugin.mjs <plugin-module.mjs>
```

## 验证

从父仓 `ui` 执行前端编译：

```bash
corepack pnpm exec vue-tsc --noEmit -p tsconfig.canvas-kernel.json
NODE_OPTIONS=--max-old-space-size=8192 corepack pnpm exec vite build --mode development
```

定向类型配置覆盖内核、图形消费者与宿主插件清单，不载入全局组件注册声明；全应用类型检查仍是独立验收项。纯函数最终统一验收入口由父仓测试脚本收集；模块维护阶段至少保证消费方编译通过。图元模板（`src/template/`）与其余纯函数一样禁止引入 DOM/Leafer/`eval`，只为 catalog 生成 `parts`。

## 数据注入与请求上抛

- `SymbolPlugin.component` 默认只在运行态挂载；声明 `previewComponent: true` 后设计态也挂载，用于页面级控件的所见即所得预览（设计态不接指针事件，节点选择与拖拽仍归 Leafer 编辑器）。
- 宿主通过 `DrawingCanvas`/`IndustrialLibrary` 的 `pageData` 属性按节点 ID 注入数据；`ComponentLayer` 把数据挂到子组件的 `data` 属性上，并给出 `data-component-node`、`data-component-symbol` 定位钩子。
- 控件子组件抛出 `request` 事件（`NodeDataRequest`：`{ nodeId, kind, params }`）后，`ComponentLayer` → `DrawingCanvas` → `IndustrialLibrary` 逐层上抛给宿主；内核只转发，不访问网络、不执行动作。鉴权、取数、错误提示与变更动作均由宿主负责。

## 宿主消费与第三方组件

`IndustrialLibrary` 的 `plugins` prop 是现有图库编辑器的装配入口。多个实例共用注册表，`acquirePlugins` 引用计数在最后一个消费者卸载时释放其安装的插件。外部直接注册的插件仍由外部管理；`subscribeRegistry` 订阅必须在卸载时取消。

图元 `component` 由 `ComponentLayer` 在运行态按节点创建实例，返回设计态即卸载；`render` 扩展 Leafer group，返回清理函数。具体接法见 `skills/symbol-plugin-authoring/references/component-adapters.md`。节点 `config` 只允许有界 JSON 数据。静态 parts 提供缩略图/SVG 导出表示。

属性与界面贡献已在真实图库消费；运行动作通过 `action` emit 交给宿主。工业插件为图库宿主显式装配，内核仍无行业默认注册。编译通过不代表浏览器交互已验收。
