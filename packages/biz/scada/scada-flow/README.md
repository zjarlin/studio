# 流程画布功能包（@zjarlin/scada-flow）

「节点式流程」的编辑与呈现：左侧节点调色板（数据来源 / 数据处理 / 设备读写 / 输出四类）、
中间 Leafer 画布、右侧属性面板，加上连线、自动布局、执行与归档。它与画面图纸是两套文档，
互不嵌套；共用的只有画布底座（`@canvas-kernel/core/CanvasSurface.vue`）。

单独成包的理由是**文档类型与数据源都不同**：流程是 `FlowDocument`（节点 + 端口连线），走
`FlowApi`（list/get/save/archive/archived/restore/run），而画面是 `DrawingScene` 走资产接口。
把这些塞进同一个包会让「只编辑流程」或「只跑画面」的宿主都拿到不需要的那一半。

## 目录

| 文件 | 职责 |
| --- | --- |
| `frontend/flow/FlowEditor.vue` | 对外主组件：调色板 + 画布 + 属性面板；props `{ flowApi }`，emits `dirty` / `saving`，expose `save` / `execute` / `openFlow`。新建流程时只问**流程名称**，`code` 由名称拼音派生（见 `flow-code.mjs`），保存后不可改 |
| `frontend/flow/flow-code.mjs` | 流程标识派生：`FLOW_CODE_MAX_LENGTH = 80`（对齐后端 `PLAIN_CODE`）、`flowCodeFromName(name, taken)`（`温度联锁` → `wenDuLianSuo`，重名加序号；名称里没有可转写字母数字时返回空串，由调用方提示「请填写名称」） |
| `frontend/flow/FlowCanvas.vue` | 画布：复用 `CanvasSurface` 的 App/world/editor/缩放/坐标/生命周期，只绘制流程节点与连线 |

流程的**纯内核**不在本包，在 `@scada-kernel/flow/flow-graph.mjs`：`FLOW_NODE_CATALOG`（节点定义与字段）、
`FLOW_CATEGORIES`、`normalizeFlowDocument`、`validateFlowDocument`、`applyAutoLayout`、
以及不可变编辑操作（`createNode` / `moveNode` / `renameNode` / `updateNodeConfig` / `addConnection` /
`removeConnection` / `removeNode` / `nearestPort` / `nodeFields`）。纯函数留在 kernel，
前端与未来的 JVM 校验器才能读同一份规则。

## 对外契约

```ts
interface FlowApi {
  list(): Promise<FlowSummary[]>
  get(code: string): Promise<FlowAsset>
  save(payload: { id?: string; code: string; name: string; revision: string; document: FlowDocument }): Promise<{ id: string; revision: string }>
  archive(id: string, revision: string): Promise<void>
  archived(page: number): Promise<{ list: ArchivedFlow[]; total: number | string }>
  restore(id: string, revision: string): Promise<FlowAsset>
  run(code: string, input: Record<string, unknown>): Promise<{ outputs?: Record<string, unknown> }>
}
```

`FlowEditor` 只认这个接口，不关心宿主是桌面还是浏览器。浏览器宿主的适配实现
（打 `/iot/scada-asset/flows`）不属本包，在装配壳的 `frontend/workspace/flow-api.ts`。

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `peerDependencies` | 流程纯内核：节点目录、校验、自动布局、不可变编辑 |
| `@zjarlin/canvas-kernel` | `peerDependencies` | `CanvasSurface` 画布底座（与画面共用同一份实现） |
| `leafer-ui` | `peerDependencies`，`2.3.1` | 节点与连线绘制 |
| `element-plus` | `peerDependencies` | 调色板、属性表单、确认框 |
| `@zjarlin/ui-foundation` | `peerDependencies` | 标识派生：`value/identifier`（`uniqueIdentifier`）与 `value/name-identifier`（`identifierFromName`，拼音转写，全仓唯一实现） |
| `vue` | `peerDependencies` | 组件 |

方向：**只能依赖 `scada-kernel`、`canvas-kernel` 与 `ui-foundation`**。本包不依赖 `scada-editor` / `scada-runtime`：
流程与画面互不依赖，装配壳同时装两者。

## 边界

- 不定义节点语义：节点类型、字段、端口都在 kernel 的 `FLOW_NODE_CATALOG`；本包只渲染与编辑。
- 不做执行引擎：`execute()` 调 `flowApi.run()`，真正的求值在服务端；前端不当第二个运行时。
- 不做存储：`save` / `archive` / `restore` 全部经 `flowApi`，本包不写 URL、不读登录态。
- 不做流程图与画面互转：两者的文档结构不同，转换需要显式映射，本包不提供隐式转换。
- 不引第二套画布：必须复用 `CanvasSurface`；包内自建 App/world 视为缺陷。

## 验收

本包暂无纯函数用例（内核用例在 `scada-kernel`），验证由宿主的类型检查与浏览器路径覆盖：

```bash
cd ui && bun run typecheck && bun run test
```
