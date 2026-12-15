# 画布 AI 助手功能包（@zjarlin/scada-agent）

`IndustrialLibrary` 编辑态底部那个「页面助手」：把 AI/工具编排成**画布工具**——读当前画布、
按指令改 2D、把 CAD 图元映射成工业设备族、用自然语言生成三维场景。
模型调用不在这里：它复用 `@zjarlin/system-agent-ui/components/page-agent` 的 `usePageAgent`，本包只提供工具实现与界面。

单独成包的理由是**它同时依赖三维与 CAD**：`scada-3d`（DSL 校验 + 视口 + 转换桥）与 `scada-cad`
（DXF/DWG 解码）都是重依赖。若把 AI 挂件写进 `scada-editor`，每个不想开助手、不装 WASM 的宿主
都得连带下载它们；独立成包后，宿主可以只装编辑器而完全不装 AI，编辑器通过插件位检测「有没有装」。

## 目录

| 文件 | 职责 |
| --- | --- |
| `frontend/graphics/agent/CanvasAgentTools.vue` | 唯一对外组件：输入框/对话、CAD 导入入口、3D 预览、`preview_industrial_scene` 等工具注册 |
| `frontend/graphics/agent/CadImportWizard.vue` | CAD 4 步表单：选择文件 / 图幅与图层 / 识别与预览 / 确认导入；含位号映射、AI 复核与底图切换 |
| `frontend/graphics/agent/messages.ts` | 中英文词条：导入 CAD、转 3D、归档下载、助手提示等 |
| `frontend/graphics/agent/README.md` | 交互与保存语义的详细说明（3D 场景随画面保存、工具不写服务端等） |
| `frontend/graphics/agent/AGENTS.md` | 维护者须知：工具边界与不可越权项 |

## 对外契约

| 项 | 内容 |
| --- | --- |
| props | `scene`（当前 `DrawingScene`）、`catalog`（图元定义）、`selectedId`、`applyDocument(document)`（应用 2D 修改，返回是否成功）、`saveSymbols?(definitions)`（写 `custom_*` 图元到全局图库）、`recognize?(input)`（`cadRecognition` 结构化输出）、`savedScene?`（已随画面保存的三维场景，用于回填）、`savedMapping?`（已保存的「图元 → 设备族」覆盖项） |
| emits | `scene`（仅在生成/转换时上抛新场景）、`mapping`（只上抛与默认值不同的项） |
| 依赖的宿主能力 | `usePageAgent`（模型调用、工具分发、会话）、宿主请求通道 |

保存语义是三态的：**不传 = 保留服务端已有场景**、传对象 = 覆盖、传 `null` = 清空。
所以没打开过 3D 预览的宿主不会抹掉别人存好的场景。上抛前由宿主按 4 MiB 硬限拦截。

## 能力与安全边界

- DWG / DXF → **4 步表单**（文件 → 图幅与图层 → 识别与预览 → 确认导入）。默认把 P&ID 的块、设备与管道
  转成「图元 + 连线」，识别出的新 `custom_*` 图元可先写进全局图库；应用作为**一次撤销记录**，
  随后仍走宿主原有保存按钮保存 2D。第 3 步可选「请 AI 复核」，模型固定 `free`，只回填位号→设备族映射。
- 超过 500 个对象的图纸可「作为底图」：`inspectDxf` 自动识别多张标准图幅并默认选内容最多的一张，
  `renderCadSvg` 渲染成单张 SVG 写进 `DrawingScene.backgroundImage`；图幅在第 2 步选择。底图不参与选择/拖拽/对象计数，
  也不占 500 个可编辑对象上限；设备与点位仍由用户在图元库里另放。
- 画布 → `drawingToIndustrial`（`@scada-3d/graphics/three-bridge/bridge.mjs`）→ 已有工业 DSL 校验器 →
  已有 `IndustrialViewport` / Three.js 编译器。
- 自然语言 → 同一 PageAgent 的 `preview_industrial_scene` 工具 → 同一 DSL 与预览器；可继续对话修改，
  并可导出场景 JSON 或 GLB。
- AI 的 2D 命令先验证/预览、人工应用；页面变化、切运行态、请求取消后**不执行迟到工具**；
  画布版本改变后预览不得覆盖新编辑。
- 工具**从不写服务端**：产生的场景随画面保存才落库；不生成可执行代码、不生成事件绑定。
- CAD 几何不自动等同设备：位号/中文名只给出**建议映射**，用户可逐行修正；3D 仍要求明确指定 shape ID 的
  `equipmentOverrides.type`，缺尺寸时用示意尺寸并给警告，不承诺由一张二维图恢复工程精确三维。

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `peerDependencies` | 场景命令应用、SVG 导出、工业场景 DSL 校验 |
| `@zjarlin/scada-3d` | `peerDependencies` | 转换桥 `drawingToIndustrial`、设备族表、`IndustrialViewport` |
| `@zjarlin/scada-cad` | `peerDependencies` | DXF/DWG 解码与图层预览类型 |
| `@zjarlin/system-agent-ui`（`components/page-agent`） | `peerDependencies` | 模型调用与会话；未提供时 CAD 导入与直接转换仍可用 |
| `vue` `vue-i18n` | `peerDependencies` | 组件与词条 |

方向：**只能依赖 `scada-kernel` / `scada-3d` / `scada-cad` 与页面助手（`system-agent`）**。
本包不依赖 `scada-editor`（编辑器依赖本包，装法是编辑器把 `CanvasAgentTools` 挂到编辑态）。

## 边界

- 不做画布：所有 2D 修改都经 `applyDocument()` 交给编辑器，本包不直接改 Leafer 对象。
- 不做模型代理：不存 API Key、不写 Base URL、不直连供应商；凭据与设置属于宿主的智能体配置。
- 不做三维渲染：视口与编译器在 `scada-3d`，本包只做异步加载与工具接线。
- 不做 CAD 解析：解码在 `scada-cad` 的 Worker，本包只调用并展示图层。
- 不做持久化：不写 localStorage、不写数据库；归档下载由用户显式触发。
- 不承诺联网可用：未配置供应商时给出真实错误，示例与手写指令仍可用。

## 验收

本包没有独立的纯函数用例，验证由宿主浏览器脚本覆盖：

```bash
cd ui && bun run test:canvas-agent:browser
```

该脚本（`ui/scripts/verify-web.mjs`）用真实 Vue 组件、真实画布与 Playwright 真实输入驱动；
模型网络边界用确定性 SSE 夹具，不消耗真实密钥。本包目前没有 `*.test.mjs`，纯函数用例实测为 0 条；
浏览器验证（`verify-web.mjs`）需要 Playwright 与完整打包，在 182 TeamCity 执行，本地没有浏览器证据。
