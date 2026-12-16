# 三维场景功能包（@zjarlin/scada-3d）

「从图元或文字/二维图纸得到可编辑三维场景」：工业工艺 DSL 的编译与设备建模、3D 图元手工搭建、
2D→3D 转换桥、工艺 3D 工作台与 Three.js 视口，并支持在画面工作台内嵌。全仓三维呈现只有这一份实现。
独立「文字生成 3D」菜单入口已从宿主插件移除；旧 v1「基础几何」工作台、协议与草稿仅作历史兼容保留。

单独成包的理由是 `three` 与 WebGL：三维会命中首屏体积与渲染上下文，把它挂在编辑器或装配壳里，
每张画面都要为「可能没人打开的 3D 预览」付代价。本包是唯一 import `three` 的地方，
页面与转换桥都按需懒加载；不装本包的宿主完全不存在三维代码。

## 目录

| 路径 | 职责 |
| --- | --- |
| [三维图元工坊](frontend/graphics/industrial-symbols/README.md) | 在线制作与发布设备图元，包含参数化模板、GLB、声明式 Vue SFC、版本快照和浏览器验收 |
| `frontend/views/scada/text-to-3d/index.vue` | 工艺 3D 工作台入口与画面内嵌导出；不再有「基础几何」切换入口（旧 v1 协议仅历史兼容） |
| `frontend/views/scada/text-to-3d/industrial/compile.mjs` | 工业 DSL → Three.js 对象的确定性编译器（设备族、端口、管线、管廊层、介质色） |
| `frontend/views/scada/text-to-3d/industrial/route.mjs` | 管线走向计算：端口对角/正交点、层高、避让规则 |
| `frontend/views/scada/text-to-3d/industrial/authoring.mjs` | 3D 图元目录、默认尺寸/端口、自动落位、复制/删除与端口连线；纯函数，不依赖 Three.js |
| `frontend/views/scada/text-to-3d/industrial/IndustrialWorkbench.vue` | 工艺 3D 工作台：自然语言输入、DSL 预览、设备树、导出 JSON/GLB；`embedded` 模式接受受控 `modelValue` 并回写 `update:modelValue`，供画面工作台内嵌 |
| `frontend/views/scada/text-to-3d/industrial/IndustrialViewport.vue` | 工业场景视口（Three.js 场景、相机、灯光、选中高亮、移动/旋转手柄、端口拾取） |
| `frontend/views/scada/text-to-3d/protocol.mjs` | 历史 v1 协议（`SCENE_SCHEMA`）：校验唯一 ID、有限尺寸、路径与容量，仅兼容旧草稿/JSON/GLB |
| `frontend/views/scada/text-to-3d/geometry.mjs` | `buildScene(THREE, document)` / `disposeScene`：显式接收宿主 Three，几何可释放 |
| `frontend/views/scada/text-to-3d/Text3dWorkbench.vue` `SceneViewport.vue` | 历史 v1 兼容工作台与视口（撤销 20 步、本地草稿、GLB 导出），当前 UI 不再暴露 |
| `frontend/views/scada/text-to-3d/generation.ts` | 智能体传输：`/agent/definitions/{code}`、`/agent/structured-output`、`/agent/settings`、`/agent/models` |
| `frontend/graphics/three-bridge/bridge.mjs` | `drawingToIndustrial(drawing, catalog, options)`：2D 图元 → 工业 DSL，含默认设备族映射与尺寸覆盖 |
| `frontend/graphics/three-symbol/` | Three.js 图元三种接法（Vue 组件 / Leafer 原生节点）的实验实现与说明，见[包内 README](frontend/graphics/three-symbol/README.md) |
| `frontend/graphics/model-library/` | [GLB 目录](frontend/graphics/model-library/README.md)：从 `@zjarlin/scada-resource` 提供稳定标识、分类和搜索，供图元工坊与工业场景共用 |
| `frontend/views/scada/text-to-3d/messages.ts` | 本包中英文词条 |

## 页面

独立「文字生成 3D」菜单注册已从 `plugins/std-plugin-scada/frontend/entry/plugin.ts` 移除（runtime 中的
`mountText3d` 同步移除）。当前 `frontend/views/scada/text-to-3d/index.vue`
（`defineOptions({ name: 'ScadaTextTo3dIndex' })`）只渲染工艺 3D 工作台，作为画面工作台内嵌与复用组件。
画面锚点与 `v-meta` 保留，用于旧路由兼容；菜单由 `pages.ts` 的
`import.meta.glob('./frontend/views/**/*.{vue,tsx}')` 静态收集，`package.json` 的 `./pages` 导出是发现入口。

## 智能体与种子

| 模式 | `agentCode` | 输出 Schema |
| --- | --- | --- |
| 工艺 3D（当前） | `scadaText3dIndustrial` | `industrial_scene`（`@scada-kernel/protocol/industrial-scene-dsl.mjs` 的 `INDUSTRIAL_SCENE_SCHEMA`） |
| 历史 v1 兼容 | `scadaText3d` | `scada_scene`（`protocol.mjs` 的 `SCENE_SCHEMA`） |

当前 UI 主要使用 `scadaText3dIndustrial`，`scadaText3d` 仅保留历史兼容。
两个定义由种子迁移提供（`studio/lib/system/agent/src/main/resources/db/migration/V20261112_140000__text3d_agent_definitions.sql`，
`ON CONFLICT DO NOTHING`，不覆盖已改过的模型/提示词）。缺少 `scadaText3dIndustrial` 时页面会报「结构化输出配置不存在」。
改提示词或 Schema 先改 `.mjs`（单一事实源）再导出 SQL，不要手抄、不要只改数据库。

## 手工搭建

「工艺 3D」工作台左侧列出 12 个 3D 图元（设备族）。点击图元会按 `authoring.mjs`
生成唯一标识、默认尺寸、默认端口和合法落位；选中设备后可用 Three.js
`TransformControls` 移动/旋转，也可以直接改属性面板。连线模式会显示当前设备端口球，
依次点击两个端口即生成管线，方向按 `out/both → in/both` 自动纠正。

自动落位只保证「不越界、不重叠」，不替代工艺排布；厂区尺寸可在左侧输入框调整。
设备删除会级联删除引用它的管线；复制使用 `<原标识>-copy<序号>`，保留端口与参数。
历史 v1 独立页的编辑仍写入浏览器本地草稿，可下载 JSON 或导出 GLB，不触发后端保存；
该路径仅作旧草稿/JSON/GLB 兼容保留，当前菜单不再提供独立入口。

## 画面内嵌

画面工作台只在新建空白画面、首次保存前显示「场景视图 2D / 3D」。重开纯 3D 画面直接进入
`IndustrialWorkbench` 的 `embedded` 模式。混合画面可通过 `sceneView=3d` 打开已保存的 3D 场景：

- 宿主传入 `modelValue: IndustrialScene | undefined`，工作台只展示 3D 图元、视口、属性、
  连线、撤销与绘图指令，不渲染自然语言生成、示例、本地草稿和文件下载；
- 每次提交发出 `update:modelValue` 纯 JSON 快照，宿主写入画面 `industrialScene`，
  与 2D 的 `document` 一起走同一个保存动作；宿主回填时按 JSON 同值比较，不会重置选中与历史；
- 2D 编辑器由 `ProjectDrawing` 保持挂载、只用 `v-show` 隐藏；3D 工作台按需异步加载，
  `three` 不进入未打开 3D 的首屏路径。

验收：`ui/scripts/verify-canvas-scene-view.mjs`，覆盖新建时切换、WebGL 像素、2D 保留、
同画面保存与回填、旧链接纠正及桌面和手机运行视口。

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `peerDependencies` | 工业场景 DSL 校验、设备族表、场景类型 |
| `@zjarlin/scada-host` | `peerDependencies` | `EDEN_CLIENT` 注入与身份，智能体接口统一经此 |
| `three` | `peerDependencies`，`0.187.0` | 唯一使用 Three.js 的包；几何通过 `disposeScene` 释放 |
| `@zjarlin/scada-resource` | `peerDependencies` | GLB 素材与 `specs/targets.json`；按 `?url` 与 `?raw` 取用，不复制名单 |
| `vue` `vue-i18n` | `peerDependencies` | 页面、工作台与词条 |

方向：**只能依赖 `scada-kernel` 与 `scada-host`**。本包不依赖 `scada-editor`；编辑器与 `scada-agent`
依赖本包的转换桥与视口，方向是单向的。

## 边界

- 不做 CAD 解析：DXF/DWG 在 `scada-cad`；本包只接收已是图元数据的 `DrawingScene`。
- 不做设备参数编辑 UI：设备族与参数由 DSL 校验器定义，超范围即报错，不静默修正。
- 不做实时值：位号只作为 GLB extras 元数据保留，不伪造设备实时读数。
- 不做任意网格生成：设备使用参数化几何、声明式组合或随包交付的 GLB。
- 不做扩散/文生图：只调用宿主的结构化输出接口。
- 不引第二个 Three 实例：`buildScene(THREE, document)` 显式接收宿主 Three，禁止包内自建副本。
- 不做素材编辑：图元引用只读 GLB。素材由 `tools/blender` 程序化生成，改形状改那份脚本，
  不在浏览器里改网格并回写。

## 验收

```bash
cd /path/to/<repo>
node --test studio/packages/biz/scada-3d/tests/bridge.test.mjs \
           studio/packages/biz/scada-3d/tests/compile.test.mjs
```

本机最近一次实测：`bridge.test.mjs` = `# pass 18 / fail 0`（2D 图元 → 设备族映射、尺寸覆盖、
布局与告警），`industrial/compile.test.mjs` = `# tests 5 / pass 5 / fail 0`（DSL → 几何的确定性编译）。
两条命令在本机直接可跑，其余验证在 182 TeamCity 的消费仓库执行：

```bash
cd ui && bun run typecheck && bun run test
```

CAD 图纸 → 2D 图元组态 → 3D 工艺场景的端到端浏览器验收在
`ui/scripts/verify-cad-3d.mjs`（`bun run test:cad-3d:browser`）：真实
`CadImportWizard` 识别位号、`CanvasAgentTools` 转 3D、`IndustrialWorkbench`
接住同一份场景，并验证随画面保存/回填。证据在 `ui/artifacts/cad-3d/`。

浏览器验证由 `ui/scripts/verify-web.mjs`（画布与 AI 挂件）与页面手工路径覆盖。
本包 2 个测试文件 2026-11-21 本地实测 `# tests 24 / pass 24 / fail 0`；2026-12-13 本机以
Chromium 159 + SwiftShader 跑通 CAD → 3D 浏览器链路（6/6）。Playwright 自带 Chromium
缺 `libglib-2.0.so.0` 的环境仍应在 182 TeamCity 复跑。
