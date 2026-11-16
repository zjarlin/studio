# SCADA 画面与流程

SCADA 画面、SVG 元素级绑定、流程编排和实时运行能力。后端提供画面、流程、变量和运行日志的持久化与 HTTP/WebSocket 接口；前端页面由宿主 Vue 3 管理后台通过页面包注册。

## 页面

后端菜单 `component` 可使用：

```text
scada/screen/index
scada/text-to-3d/index
```

只有这两个菜单页（另有带权限门控的 `scada/symbols/index`「共享图库」）。
`scada/project/index` 已退役：它与画面工作台渲染同一份 `ProjectWorkspace`，属于重复入口，
宿主路由把 `/scada/project` 重定向到 `/scada/screen`（query 原样带走）。
流程编排、运行预览、脚本、图元工坊与接口库是同一份
`ProjectWorkspace` 里的工具/页签，用 `?tool=flows|dashboards|workshop|variables|…` 深链接进入，
不再各自占一条菜单。

流程编排复用宿主运行时：`studio/packages/biz/scada-flow/src/flow/` 提供基于 LeaferJS 组态画布底座的
流程编辑器（`FlowEditor.vue` + `FlowCanvas.vue`），纯逻辑内核为 `flow-graph.mjs`。
宿主注入 `flowApi` 读写流程资产（隔离由宿主上下文决定）；流程由后端宿主（iot-platform 为 JVM）解释执行，
不再依赖 sidecar 常驻进程。`get` 返回流程资产 ID 与资产修订，`save` 必须携带已有资产 ID 和预期资产修订，并返回保存后的资产 ID 与资产修订；不能用宿主聚合修订替代。
宿主还提供 `archive`、`archived` 和 `restore` 语义方法：归档走资产引用校验，恢复沿用原资产身份，重新校验流程节点、设备归属与脚本依赖；编辑器在未保存草稿存在时拒绝归档和恢复。

## 核心模型

- SVG 元素使用 `data-scada-id` 稳定标识，禁止依赖 CSS 选择器或 DOM 路径。
- `dataBindings` 把变量、设备属性或表达式映射到文本、值或可见性。
- `eventBindings` 将 `ScadaEventType` 映射到 `ScadaAction`；Leafer 图纸把它保存在每个节点上，并与插件声明的默认事件合并交给宿主。旧 SVG 编辑器仍以 `ScadaSvgElement.eventBindings` 保存，二者协议一致，画布文档结构不同。
- 流程节点首批覆盖注入、定时、条件、函数、设备读写、延迟、日志、实时输出和画面动作。
- 实时变量通过 `/scada/ws?projectKey=...` 推送。

## 设备接入

`ScadaDeviceGateway` 是设备读写边界。宿主实现该接口后，流程中的 `DEVICE_READ` 和 `DEVICE_WRITE` 节点即可接入现有 IoT 设备运行时；未配置时执行这类节点会明确失败，不会静默返回零值。

## 验证

```bash
./kotlin build -m scada
cd ui
corepack pnpm typecheck
```

## 变量与函数运行

使用边界与验证命令见 [维护指南](AGENTS.md)。宿主传入持久化资产和真实设备采样：

```js
import { evaluateAssets } from './ui/src/runtime/assets.mjs'
const values = evaluateAssets([
  { id: '1', code: 'temperature', name: '温度', kind: 'VARIABLE', content: { type: 'number', source: 'INTERNAL', value: 20 } },
  { id: '2', code: 'Scale', name: '标定', kind: 'FUNCTION', content: { params: ['x'], body: 'Scale = x * 2', returns: 'number' } },
  { id: '3', code: 'scaled', name: '标定值', kind: 'VARIABLE', content: { type: 'number', source: 'EXPRESSION', expression: 'Scale(temperature)' } }
], {}, Date.now())
```

JVM 后台复用同一解释器的 Node 进程适配、运行依赖与生命周期见 [维护指南](AGENTS.md#jvm-后台计算)。

`analyzeAssetReferences(assets)` 与 `traceAssetReferences(analysis, assetId)` 提供同一批租户资产的只读引用分析：画面按变量 ID，表达式与函数按运行时语法解析。返回直接依赖、直接使用方、间接受影响资产及无法解析的资产；局部变量、注释、字符串与内置函数不误算为资产引用。它们不执行脚本、不写关系表、不替代服务端的并发和删除校验。宿主按返回 ID 装配自己的路由。

`previewResource(draft, [4], assets, observations, Date.now())` 试算未保存变量或函数，复用同一受限解释器。函数参数以原始基本类型传入，返回值附带质量、时间和依赖变量读数；不执行无关计算变量。JVM 协议及授权边界见 [草稿试算](AGENTS.md#草稿试算)。


画面、变量与函数在租户与工程包（bundle）之间的复用使用共享 `planAssetImport`，接口、依赖闭包、显式复用、设备映射和宿主原子提交要求见 [资产复用计划](AGENTS.md#资产复用计划)。
