# 三维场景功能包（@zjarlin/scada-3d）

「从文字或二维图纸得到可编辑三维场景」：工业工艺 DSL 的编译与设备建模、2D→3D 转换桥、
基础几何工作台、Three.js 视口，以及「文字生成 3D」页面。全仓三维呈现只有这一份实现。

单独成包的理由是 `three` 与 WebGL：三维会命中首屏体积与渲染上下文，把它挂在编辑器或装配壳里，
每张画面都要为「可能没人打开的 3D 预览」付代价。本包是唯一 import `three` 的地方，
页面与转换桥都按需懒加载；不装本包的宿主完全不存在三维代码。

## 目录

| 路径 | 职责 |
| --- | --- |
| `frontend/views/scada/text-to-3d/index.vue` | 「文字生成 3D」页面：默认「工艺 3D」，radio 切「基础几何」（兼容旧 v1 草稿与 GLB） |
| `frontend/views/scada/text-to-3d/industrial/compile.mjs` | 工业 DSL → Three.js 对象的确定性编译器（设备族、端口、管线、管廊层、介质色） |
| `frontend/views/scada/text-to-3d/industrial/route.mjs` | 管线走向计算：端口对角/正交点、层高、避让规则 |
| `frontend/views/scada/text-to-3d/industrial/IndustrialWorkbench.vue` | 工艺 3D 工作台：自然语言输入、DSL 预览、设备树、导出 JSON/GLB |
| `frontend/views/scada/text-to-3d/industrial/IndustrialViewport.vue` | 工业场景视口（Three.js 场景、相机、灯光、选中高亮） |
| `frontend/views/scada/text-to-3d/protocol.mjs` | 基础几何 `SCENE_SCHEMA`：校验唯一 ID、有限尺寸、路径与容量 |
| `frontend/views/scada/text-to-3d/geometry.mjs` | `buildScene(THREE, document)` / `disposeScene`：显式接收宿主 Three，几何可释放 |
| `frontend/views/scada/text-to-3d/Text3dWorkbench.vue` `SceneViewport.vue` | 基础几何工作台与视口（撤销 20 步、本地草稿、GLB 导出） |
| `frontend/views/scada/text-to-3d/generation.ts` | 智能体传输：`/agent/definitions/{code}`、`/agent/structured-output`、`/agent/settings`、`/agent/models` |
| `frontend/graphics/three-bridge/bridge.mjs` | `drawingToIndustrial(drawing, catalog, options)`：2D 图元 → 工业 DSL，含默认设备族映射与尺寸覆盖 |
| `frontend/graphics/three-symbol/` | Three.js 图元三种接法（Vue 组件 / Leafer 原生节点）的实验实现与说明，见[包内 README](frontend/graphics/three-symbol/README.md) |
| `frontend/graphics/model-library/` | GLB 素材预览：`GLTFLoader` 载入 `@zjarlin/scada-resource` 的实体模型，只读看点/材质/包围盒；图元工坊「模型素材」页签的正文（[README](frontend/graphics/model-library/README.md)） |
| `frontend/views/scada/text-to-3d/messages.ts` | 本包中英文词条 |

## 页面

| 页面 | 组件路径 | `v-meta` |
| --- | --- | --- |
| 文字生成 3D | `frontend/views/scada/text-to-3d/index.vue`（`defineOptions({ name: 'ScadaTextTo3dIndex' })`） | `parentName: '组态'`、`name: '文字生成 3D'` |

页面锚点只写 `parentName` + `name`（纯推导：URL 段取文件位置 `text-to-3d`，没有任何显式覆盖）。
「组态」目录的 URL 取文件夹名（本页在 `scada/` 下 → `/scada`）。
菜单由 `pages.ts` 的
`import.meta.glob('./frontend/views/**/*.{vue,tsx}')` 静态收集，`package.json` 的 `./pages` 导出是发现入口。

## 智能体与种子

| 模式 | `agentCode` | 输出 Schema |
| --- | --- | --- |
| 工艺 3D | `scadaText3dIndustrial` | `industrial_scene`（`@scada-kernel/protocol/industrial-scene-dsl.mjs` 的 `INDUSTRIAL_SCENE_SCHEMA`） |
| 基础几何 | `scadaText3d` | `scada_scene`（`protocol.mjs` 的 `SCENE_SCHEMA`） |

两个定义由种子迁移提供（`studio/lib/system/agent/src/main/resources/db/migration/V20261112_140000__text3d_agent_definitions.sql`，
`ON CONFLICT DO NOTHING`，不覆盖已改过的模型/提示词）。缺任一条页面会报「结构化输出配置不存在」。
改提示词或 Schema 先改 `.mjs`（单一事实源）再导出 SQL，不要手抄、不要只改数据库。

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `peerDependencies` | 工业场景 DSL 校验、设备族表、场景类型 |
| `@zjarlin/scada-host` | `peerDependencies` | `canvasRequest` 与身份，智能体接口统一经此 |
| `three` | `peerDependencies`，`0.186.1` | 唯一使用 Three.js 的包；几何通过 `disposeScene` 释放 |
| `@zjarlin/scada-resource` | `peerDependencies` | GLB 素材与 `specs/targets.json`；按 `?url` 与 `?raw` 取用，不复制名单 |
| `vue` `vue-i18n` | `peerDependencies` | 页面、工作台与词条 |

方向：**只能依赖 `scada-kernel` 与 `scada-host`**。本包不依赖 `scada-editor`；编辑器与 `scada-agent`
依赖本包的转换桥与视口，方向是单向的。

## 边界

- 不做 CAD 解析：DXF/DWG 在 `scada-cad`；本包只接收已是图元数据的 `DrawingScene`。
- 不做设备参数编辑 UI：设备族与参数由 DSL 校验器定义，超范围即报错，不静默修正。
- 不做实时值：位号只作为 GLB extras 元数据保留，不伪造设备实时读数。
- 不做任意网格生成：输出是参数化几何，不是扩散模型产出的任意网格。
- 不做扩散/文生图：只调用宿主的结构化输出接口。
- 不引第二个 Three 实例：`buildScene(THREE, document)` 显式接收宿主 Three，禁止包内自建副本。
- 不做素材编辑：模型素材库只读。素材由 `tools/blender` 程序化生成，改形状改那份脚本，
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

浏览器验证由 `ui/scripts/verify-web.mjs`（画布与 AI 挂件）与页面手工路径覆盖。
本包 2 个测试文件 2026-11-21 本地实测 `# tests 24 / pass 24 / fail 0`，但本地没有浏览器证据：
Playwright 的 Chromium 缺 `libglib-2.0.so.0`，浏览器验证在 182 TeamCity 执行。
