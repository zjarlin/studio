# 工业工艺三维场景 DSL

这是 Text3D 的语义层：文本模型只生成工艺 DSL，几何由确定性编译器生成。
设计目标是水处理、化工、动力等流程工业的厂区与设备组态，不追求任意网格重建。

## 为什么不是直接用 glTF / USD / IFC

- glTF 是网格与材质的运行时交换格式，没有设备、端口、介质、工艺连接的概念。
- USD 与 IFC 能表达层级和几何，但作为文本模型输出过重，且模型仍要自行完成工艺约束。
- DEXPI 只覆盖 P&ID 图形与连接关系，不带三维尺寸与布置；
  IEC 62424（CAEX/AML）覆盖设备层级与自动化对象，但不定义三维几何。
- 因此本 DSL 只做三件事：**工艺拓扑、参数化设备、可编译布置**。
  需要交给外部工具时，以 glTF/GLB 作为几何出口；需要交换 P&ID 时再加 DEXPI 适配层。

## 文档结构

```json
{
  "dsl": "industrial-scene",
  "version": 1,
  "name": "水处理厂工艺场景",
  "site": { "width": 56, "depth": 34, "grid": true },
  "levels": [{ "id": "rack", "name": "管廊", "elevation": 7 }],
  "media": [{ "id": "sewage", "name": "污水", "color": "#1e88b8" }],
  "equipment": [{
    "id": "tk101",
    "type": "basin",
    "label": "TK101 调节池",
    "tag": "TK101",
    "position": [-18, 2.5, 0],
    "rotation": 0,
    "size": [9, 5, 8],
    "params": { "fill": 0.7, "wall": 0.35, "partitions": 0 },
    "ports": [
      { "id": "inlet", "medium": "sewage", "direction": "in", "at": [-4.5, 2.5, 0], "diameter": 0.5 },
      { "id": "outlet", "medium": "sewage", "direction": "out", "at": [4.5, 2.5, 0], "diameter": 0.5 }
    ],
    "binding": { "level": "tk101.level" }
  }],
  "pipelines": [{
    "id": "line-101",
    "medium": "sewage",
    "diameter": 0.4,
    "from": { "equipment": "tk101", "port": "outlet" },
    "to": { "equipment": "tk102", "port": "inlet" },
    "waypoints": [],
    "rack": 7
  }]
}
```

单位统一为米，Y 轴向上，`rotation` 为绕 Y 轴的度数。
`position` 是设备中心；`size` 是宽、高、深；端口 `at` 是设备局部坐标，随设备旋转。
`binding` 只保存变量标识，不保存采样值。运行态由宿主解析点位，不能让模型伪造在线数据。

## 设备族

| 类型 | 参数 | 端口约定 |
| --- | --- | --- |
| `basin` | `fill`、`wall`、`partitions`、`waterColor` | 池壁顶端进出水口 |
| `circular-basin` | `fill`、`wall`、`bridge`、`scraper`、`waterColor` | 切线进水、顶部出水、底部排泥 |
| `tank` | `fill`、`wall`、`waterColor` | 顶部进液、下部出液 |
| `pump` | 无 | `suction` 吸入、`discharge` 排出 |
| `blower` | 无 | `outlet` 出风 |
| `mixer` | `blades` | 无工艺端口，仅机械连接 |
| `scraper` | 无 | 无工艺端口 |
| `motor` | 无 | 无工艺端口；出轴为机械连接 |
| `valve` | `wheel` | 由管线折点表达 |

参数白名单按设备类型硬校验：`bridge`/`scraper` 只属于 `circular-basin`，`partitions` 只属于 `basin`，
`blades` 只属于 `mixer`，`wheel` 只属于 `valve`，`waterColor` 只属于 `basin`/`circular-basin`/`tank`。
写错键名直接抛 `params: <设备>.<参数>`，不会静默忽略。

新增设备族必须同时修改 `dsl.mjs` 的类型表、参数白名单与 `compile.mjs` 的构造器，并补协议与几何测试。
新增字段必须同步更新 `INDUSTRIAL_SCENE_SCHEMA`、`GENERATION_INSTRUCTIONS` 与本文档。

## 与结构化输出（strict）的约定

`INDUSTRIAL_SCENE_SCHEMA` 直接作为 OpenAI Responses 的 `text.format.schema`（`strict: true`）下发，
所以它只能使用 strict 子集，否则网关直接回 400（`invalid_json_schema`），页面只会显示「模型请求失败」：

- **每个 object 都必须写 `additionalProperties: false`**，并把 `properties` 的全部键列进 `required`；
  裸 `{ "type": "object" }`、`additionalProperties: true`、漏写 `required` 都会被拒。
- `allOf` 被拒；`pattern`、`minimum`/`maximum`、`minItems`/`maxItems`、`enum`、`anyOf`、`$ref` 可用。
- 因此「可选」只能靠 `["<type>", "null"]` 表达。`params` 固定声明 8 个键
  （`fill`/`wall`/`partitions`/`bridge`/`scraper`/`blades`/`wheel`/`waterColor`）全部可空，
  `binding.level`/`running`/`state`、`pipeline.rack`、`site.grid` 同理。
- `validateIndustrialScene` 负责把 `null` 归一化掉（`params` 收窄成该类型的真实参数集，`binding`/`rack` 收成 `{}`/`undefined`），
  所以 Schema 无法表达「参数随 `type` 变化」这件事，最终裁决权仍在 `validateParams`。

回归用例：`node --test studio/packages/biz/scada-kernel/frontend/protocol/industrial-scene-dsl.test.mjs`
（在仓库根执行；含 strict 合规扫描与负样本，避免把不合规 Schema 写回去）。

## 校验边界

`validateIndustrialScene` 拒绝：

- 未知顶层字段、错误的 `dsl`/`version`；
- 未知设备类型、未知参数字段、非整数隔墙/叶片数；
- 重复设备 ID、重复管线 ID、重复介质 ID；
- 非有限坐标、超范围尺寸、退化端口；
- 管线引用不存在的设备或端口；
- 管线两端介质不一致，或方向不是出→入；
- 同设备同端口自环；
- 超过数量与文档大小上限。

错误码是稳定的，可直接映射到界面提示。
这些规则只保证“语义可编译”，不代表工艺计算正确；流量、停留时间、管径水力计算不在本层。

## 编译与导出

```js
import { validateIndustrialScene, INDUSTRIAL_SCENE_SCHEMA } from './dsl.mjs'
import { buildIndustrialScene, disposeIndustrialScene } from './compile.mjs'

validateIndustrialScene(document)               // 失败抛 IndustrialSceneError
const root = buildIndustrialScene(THREE, document)
disposeIndustrialScene(root)                    // 释放几何与材质
```

`INDUSTRIAL_SCENE_SCHEMA` 就是生成提示词里的 Schema；没有独立 CLI，逻辑全在 `dsl.mjs` / `compile.mjs`。

`buildIndustrialScene(THREE, document)` 返回带设备与管线命名的 `THREE.Group`，
设备 `userData` 包含 `type/label/tag/ports/binding/animation`，管线 `userData` 包含 `medium/label/diameter`。
`disposeIndustrialScene(root)` 释放几何与材质。GLB 不含网格辅助线、灯光或选中高亮。

管线自动布线规则：端口 → 竖管抬升到 `rack` → 横管 → 竖管落到目标端口。
`waypoints` 非空时按给定折点走线，不再自动插入管廊。管径取 `diameter`，颜色取介质颜色。
支托只生成在离地水平段中部，不进入池体内部。

## 与 Text3D 页面

页面默认模式是工艺 3D，生成请求的 Schema 为 `INDUSTRIAL_SCENE_SCHEMA`，几何由 `buildIndustrialScene` 构建。
v1 扁平 primitive 协议（`box/tank/pump/pipe`）作为**基础几何**模式保留，服务已有草稿与导出兼容，不能删除。

校验默认要求至少一台设备；编辑草稿（新建、读取本地草稿、编译）传 `allowEmpty: true`，
因此空场景可以保存和渲染，而模型输出与 CLI 不会用空场景覆盖工作。

## 验证

```sh
node --test studio/packages/biz/scada-kernel/frontend/protocol/industrial-scene-dsl.test.mjs
```

覆盖：strict Schema 合规扫描（含负样本）、`null` 归一化、参数白名单与类型联动、
`waterColor` 白名单、设备越界拒绝、示例场景。端口世界坐标与几何构造在 `compile.mjs`，
端上渲染验收走宿主构建。

## 页面接入

`views/scada/text-to-3d/index.vue` 提供两个模式：

- **工艺 3D**（默认）：`IndustrialWorkbench.vue` + `IndustrialViewport.vue`，使用 `scadaText3dIndustrial` 智能体，
  生成请求携带 `{request, currentScene}`，响应经 `validateIndustrialScene` 校验后整体替换场景。
- **基础几何**：保留原有 `Text3dWorkbench.vue`，继续服务已有 v1 草稿、JSON 与 GLB 兼容。

`generation.ts` 统一封装两个 Agent 的传输，只切换 `agentCode` 与校验函数；
`binding` 只作为标识写入设备 `userData`，不读取实时数据。

## 可视化验收

`buildIndustrialScene(THREE, document)` 是纯函数（显式接收 `THREE`，不读全局、不发请求），
DSL → 几何可以在 Node 里直接断言网格数量与 `userData`。端上渲染验收走宿主构建
（`cd ui && command npm run typecheck && command npm test && command npm run build`），
页面登录态下的真实 WebGL 效果不在本包里自证。
