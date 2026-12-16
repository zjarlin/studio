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
| `circular-basin` | `fill`、`wall`、`bridge`、`scraper`、`waterColor` | 图元默认 `inlet`/`outlet`；切线进水与排泥口按工艺补 |
| `tank` | `fill`、`wall`、`waterColor` | 顶部进液、下部出液 |
| `pump` | 无 | `suction` 吸入、`discharge` 排出 |
| `blower` | 无 | 图元默认 `inlet`/`outlet`；只需出风时删掉 inlet |
| `mixer` | `blades` | 无工艺端口，仅机械连接 |
| `scraper` | 无 | 无工艺端口 |
| `motor` | 无 | 无工艺端口；出轴为机械连接 |
| `valve` | `wheel` | 图元默认 `inlet`/`outlet`；复杂管件仍可由管线折点表达 |

参数白名单按设备类型硬校验：`bridge`/`scraper` 只属于 `circular-basin`，`partitions` 只属于 `basin`，
`blades` 只属于 `mixer`，`wheel` 只属于 `valve`，`waterColor` 只属于 `basin`/`circular-basin`/`tank`。
写错键名直接抛 `params: <设备>.<参数>`，不会静默忽略。

上表的“端口约定”是工艺语义；`authoring.mjs` 给新图元的默认口是**可连线的简化起点**，
不替代工艺设计。需要切线进水、排泥、多介质支路或额外仪表口时，仍在 JSON 里扩展 `ports`；
DSL 只要求端口坐标、介质、方向与管径合法，不把某台设备的口数写死。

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

回归用例：`node --test studio/packages/biz/scada-kernel/tests/industrial-scene-dsl.test.mjs`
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

## 与工艺 3D 工作台

当前工作台只提供工艺 3D，生成请求的 Schema 为 `INDUSTRIAL_SCENE_SCHEMA`，几何由 `buildIndustrialScene` 构建。
v1 扁平 primitive 协议（`box/tank/pump/pipe`）与 `Text3dWorkbench.vue` 作为历史兼容底层保留，服务已有草稿、JSON 与 GLB 兼容；
当前 UI 已无「基础几何」切换入口，不能删除。

校验默认要求至少一台设备；编辑草稿（新建、读取本地草稿、编译）传 `allowEmpty: true`，
因此空场景可以保存和渲染，而模型输出与 CLI 不会用空场景覆盖工作。

## 验证

```sh
node --test studio/packages/biz/scada-kernel/tests/industrial-scene-dsl.test.mjs
node --test studio/packages/biz/scada/scada-3d/tests/authoring.test.mjs
cd ui && CHROMIUM_PATH=/nix/store/…/bin/chromium bun run test:industrial-authoring:browser
```

覆盖：strict Schema 合规扫描（含负样本）、`null` 归一化、参数白名单与类型联动、
`waterColor` 白名单、设备越界拒绝、示例场景；另覆盖 12 个图元的默认落位、端口方向纠正、
复制/删除/撤销与浏览器里的真实 WebGL 出图和刷新恢复。端口世界坐标与几何构造在 `compile.mjs`。

## 页面接入

`views/scada/text-to-3d/index.vue` 当前只提供工艺 3D：

- **工艺 3D**：`IndustrialWorkbench.vue` + `IndustrialViewport.vue`，使用 `scadaText3dIndustrial` 智能体，
  生成请求携带 `{request, currentScene}`，响应经 `validateIndustrialScene` 校验后整体替换场景；
  左侧「3D 图元」用 `authoring.mjs` 从零放置设备，视口提供移动/旋转手柄和端口连线。
- **历史 v1 兼容**：`Text3dWorkbench.vue` 仍保留在底层，继续服务已有 v1 草稿、JSON 与 GLB 兼容；
  当前 UI 不再暴露切换入口。

画面工作台复用同一个 `IndustrialWorkbench`，以 `embedded` + `modelValue` 受控挂载：
不显示生成/示例/下载区域，也不读写工作台本地草稿；用户每次提交，场景以纯 JSON 快照
回写 `ProjectDrawing` 的 `industrialScene`，再由同一个「保存」与 2D 图纸一起提交。
2D 编辑器在 3D 视图下保持挂载，切回时不丢未保存节点。

`generation.ts` 仍统一封装两套 Agent 的传输，只切换 `agentCode` 与校验函数；
当前工作台使用 `scadaText3dIndustrial`，`scadaText3d` 仅作历史 v1 兼容。
`binding` 只作为标识写入设备 `userData`，不读取实时数据。

手工搭建的落位、默认端口、复制与连线规则在 `authoring.mjs`，单测为
`tests/authoring.test.mjs`；工作台示例页浏览器验收为 `ui/scripts/verify-industrial-authoring.mjs`，
画面内 2D/3D 切换为 `ui/scripts/verify-canvas-scene-view.mjs`。

## 可视化验收

![CAD 导入后的 3D 工作台](docs/cad-workbench.png)

`ui/scripts/fixtures/cad-3d.dxf` 是合成图纸，识别出 P0101 离心泵、V0101 储罐和一条管线。
[场景 JSON](docs/cad-scene.industrial.json) 取自画面保存请求，尺寸为示意值。宿主开发服务下打开
`/scripts/industrial-authoring/index.html?scene=cad` 可直接操作这份示例；不带参数进入工作台示例页。
示例页只在内存中编辑，不读取或覆盖历史 v1 草稿。

- 图元库用当前 Three.js 渲染器一次生成 12 张缩略图，复用同一张图集。每台设备的材质独立，选择不会让同色设备一起高亮。
- 适应视图根据厂区、设备、管线及标签的投影边界取景，选中设备的标签优先。标签和网格可单独隐藏，不进入 GLB。
- [手机视图](docs/cad-mobile.png) 默认收起图元库，属性和图元面板轮流覆盖画布。切换显示选项不会把画面标为已修改。

2026-12-14 验证：在 `ui` 下执行 `node scripts/scada/run-tests.mjs '../studio/packages/biz/scada/scada-3d/tests/**/*.test.mjs' '../studio/packages/biz/scada/scada-cad/tests/**/*.test.mjs'`，82 项通过（退出 0）。
Playwright 通过 CDP 连接 182 TeamCity 代理主机的独立 Chromium 151（SwiftShader），运行
`scripts/verify-cad-3d.mjs` 8 项、`scripts/verify-canvas-scene-view.mjs` 6 项、`scripts/verify-industrial-authoring.mjs` 11 项，均退出 0。
检查包含 1440×1000 和 390×844 下的 WebGL 像素、相机操作、图元编辑、2D/3D 切换和保存回填。
宿主使用测试数据，未运行 TeamCity 发布流水线或登录态生产验收。
