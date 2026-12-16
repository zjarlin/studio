# 工艺三维场景工作台（text-to-3d）

当前该目录是画面工作台内嵌/复用的工艺 3D 工作台；独立「文字生成 3D」菜单注册已从
`plugins/std-plugin-scada/frontend/entry/plugin.ts` 移除（runtime 中的 `mountText3d` 同步移除）。
旧 v1 的 `Text3dWorkbench.vue`、协议校验与 Three.js 几何构建仅作历史兼容保留，当前 UI 不再暴露。

本目录就是一个功能切片：页面、协议/几何纯函数、文案、工业场景 DSL 与智能体接口全部在这里，
不再有 `src/text3d/` 这样的平行目录（2026-11-11 迁入，门禁 `--feature-packages` 会拦住再次拆开）。

## 使用

在工艺 3D 工作台（画面内嵌或复用入口）输入自然语言，使用既有系统智能体供应商生成完整场景；独立菜单已移除。
页面通过 `/agent/models` 读取供应商模型目录，支持搜索选择或手动输入模型 ID，保存在后端智能体定义中。
“供应商设置”通过既有 `/agent/settings` 配置 Base URL 与 API Key。这是系统智能体共用配置，修改会影响其他智能体；页面明确提示此范围。
API Key 由后端加密保存，页面只读取掩码；留空保留已有密钥，保存成功清空输入，不写入场景或浏览器本地存储。保存后读取最新模型目录，失败显示真实错误。
调用已有 `/agent/structured-output`，输入为 `{agentCode, input: {request, currentScene}}`。

### 手工搭建

「工艺 3D」左侧的「3D 图元」是设备族目录，不调用模型也能从零搭建：

- 点击图元加入场景，默认尺寸、端口和落位由 `industrial/authoring.mjs` 计算；
- 选中设备后使用「移动 / 旋转」手柄，平移吸附 0.5 m、旋转吸附 5°；
- 属性面板可改名称、位号、颜色、位置、尺寸、旋转，可复制设备或删除；
- 「连线」模式显示选中设备的端口球，依次点击两个端口生成管线，方向按
  `out/both → in/both` 自动纠正；
- 删除设备会级联删除引用它的管线；撤销恢复上一次场景；
- 厂区默认 40×30 m，放不下时在左侧厂区宽/深输入框扩大后再添加。

这套目录与规则的单元测试在 `tests/authoring.test.mjs`，浏览器验收在
`ui/scripts/verify-industrial-authoring.mjs`。搭建结果仍是 `industrialScene` DSL，
不引入第二套三维文档；历史 v1 本地草稿、JSON 和 GLB 导出行为仅作兼容保留。
同一组件也以 `embedded` 受控模式嵌进画面工作台的「2D / 3D 场景视图」：此时不读写本地草稿，
每次提交回写画面的 `industrialScene`，与 2D 图纸一起保存；验收见
`ui/scripts/verify-canvas-scene-view.mjs`。

### 智能体定义由迁移种子提供

当前定义是 `platform_agent_definition` 中的 `scadaText3dIndustrial`，缺失时工作台打开会报
`结构化输出配置不存在：<agentCode>`（后端 404 包装成 200 响应体的 `code`）：

| 模式 | `agentCode` | 输出 Schema |
| --- | --- | --- |
| 工艺 3D（当前） | `scadaText3dIndustrial` | `industrial_scene`（`industrial/dsl.mjs` 的 `INDUSTRIAL_SCENE_SCHEMA`） |
| 历史 v1 兼容 | `scadaText3d` | `scada_scene`（`protocol.mjs` 的 `SCENE_SCHEMA`） |

`scadaText3d` / 基础几何仅保留历史协议、草稿、JSON 与 GLB 兼容，当前无 UI 切换入口。

种子在 `studio/lib/system/agent/src/main/resources/db/migration/V20261112_140000__text3d_agent_definitions.sql`，
`ON CONFLICT DO NOTHING`，不覆盖页面上已改过的模型/提示词/Schema。
改提示词或 Schema 时**先改这里的 `.mjs`（单一事实源），再用脚本导出 SQL**；不要手抄，也不要只改数据库——
数据库改完重装/换环境就丢。`tool_codes` 为空，两个定义都不挂工具（`scadaText3d` 仅历史兼容）。

没有新增模型代理或凭据存储。供应商或模型未配置时显示真实错误，仍可使用示例、手写指令和本地文件。

历史 v1 兼容：支持基础几何、储罐、泵和折线管道。`protocol.mjs` 给出完整 JSON Schema 与生成提示词；
`validateScene` 同时校验唯一 ID、有限尺寸、路径和容量。输出为可编辑几何，不是扩散模型生成的任意网格。
位号只作为 GLB extras 元数据保留，本功能不伪造设备实时值。

位置单位米，Y 向上，旋转单位度。所有对象提供 `id/label/kind/position/rotation/size/color/points/tag`。
非管道的 `points` 为空；管道直径取 `size[0]`，路径点相对 `position`。
`buildScene(THREE, document)` 显式接收宿主 Three，引擎创建的几何通过 `disposeScene` 释放。
导出 GLB 使用 Three 官方 GLTFExporter，不包含辅助网格、灯光或选中高亮。

历史 v1 生成的场景整体验证成功后提交，失败/取消/过期回复保留当前场景。20 步撤销；
草稿按租户和用户保存在浏览器本地。JSON 可跨端打开，GLB 可被标准 3D 软件或模型库导入。
本地草稿不构成跨用户共享链接；刷新恢复同一浏览器草稿（当前工艺 3D 画面保存走画面 `industrialScene`）。

## 验证

没有独立 CLI：协议与几何都是纯函数，直接在 Node 里 import 就能跑。

```js
import { validateScene, exampleScene } from './protocol.mjs'
import { validateIndustrialScene, INDUSTRIAL_SCENE_SCHEMA } from './industrial/dsl.mjs'

validateScene(exampleScene())            // 历史 v1 兼容：失败抛 SceneError
validateIndustrialScene({ /* DSL */ })   // 工艺场景：失败抛 IndustrialSceneError
```

浏览器侧验收随宿主构建：`cd ui && command bun run typecheck && command bun run test && command bun run build`。
`three` 由宿主提供（版本见宿主锁文件），本包不声明该依赖，几何构建显式接收 `THREE`。

