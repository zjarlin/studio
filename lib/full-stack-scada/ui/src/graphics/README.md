# 工业矢量图库与绘图命令

这是可被 Vue 3 宿主加载的组态绘图组件，无独立应用壳。`IndustrialLibrary.vue` 提供中文/英文图库、编辑画布、属性面板、撤销重做、文件导入导出与批量绘图指令。24 个原创图元定义在 `catalog.mjs`，画布、缩略图与 SVG 导出共用同一份路径；没有第三方素材下载或运行时网络依赖。

## 消费入口与依赖

```vue
<script setup lang="ts">
import IndustrialLibrary from './graphics/IndustrialLibrary.vue'
</script>
<template><IndustrialLibrary /></template>
```

宿主提供 Vue 3、Vue Router、Vue I18n，以及锁定到 `2.3.1` 的 `leafer-ui`、`@leafer-in/editor`、`@leafer-ui/core`、`@leafer-ui/draw`。后两项是编辑器 peer dependency。Leafer 提供 Canvas 渲染、选框、拖拽与变换；图库和场景协议不依赖图形引擎。依赖由消费工程安装，Vite `resolve.dedupe` 使共享源码解析到宿主的同一份模块。此目录是仓库源码依赖，不是 Maven 制品。

`catalog` 属性可传入 `SymbolDefinition[]`，扩充或替换默认图库。图元使用统一的 128 × 128 坐标、具名端口、调色板语义和稳定的零件 ID；自定义路径是受信任源码，不从图纸导入。自定义名称由宿主 Vue I18n 的 `symbols.<code>` 和 `categories.<category>` 翻译键提供。

## 绘图指令

`scene.mjs` 是与 Vue、DOM 无关的公开 API。类型在 `scene.d.mts`，图元类型在 `catalog.d.mts`。

```js
import { emptyScene, applyDrawingCommands, exportSceneSvg } from './scene.mjs'

const scene = applyDrawingCommands(emptyScene(), [
  { op: 'add', node: { id: 'pump-a', symbol: 'centrifugal-pump', x: 100, y: 200, label: '输送泵', state: 'running' } },
  { op: 'add', node: { id: 'tank-a', symbol: 'vertical-tank', x: 500, y: 200, label: '储罐' } },
  { op: 'connect', id: 'pipe-a', from: { node: 'pump-a', port: 'out' }, to: { node: 'tank-a', port: 'in' } },
  { op: 'update', id: 'tank-a', patch: { scale: 1.2 } }
])
const svg = exportSceneSvg(scene)
```

- `add`：放置一个图元，默认 `scale=1`、`rotation=0`、`state=idle`。
- `update`：只修改 `x/y/scale/rotation/label/state`。
- `connect`：以图元 ID 和端口 ID 连线；节点移动、旋转与缩放后端点随之变化。
- `remove`：删除节点或连线；删除节点会一并移除其连线。

指令数组整批校验后返回新场景，不修改输入。失败抛出带 `code` 的 `DrawingError`，UI 本地化显示且保留旧图；没有 `eval`、动态脚本或设备写入。界面中的「绘图指令」消费同一协议，Agent 可生成指令后交由它校验，但尚未接入在线模型或 MCP。

## 数据、生命周期与边界

- 场景版本为 `1`，最多 500 个节点、1000 条连线；位置范围 ±8192，等比缩放 0.25～8，旋转 ±360°。导入只接受已知图元和字段，文件上限 2 MB。
- `.scada` 是用户下载的运行时图纸，包含场景 JSON；它不是编译元数据快照，不进入 Git，也不连接元数据 PostgreSQL。页面不使用 localStorage/浏览器数据库保存业务副本。离开未下载的图纸前提示。
- 当前没有后端图纸持久化、实时变量绑定、控制设备或状态动画。示例与颜色均明确标注为预设预览。以后接后端时继续使用现有工程/画面权限与 `expectedRevision` 乐观锁，不能另建 sidecar。
- SVG 使用 `data-scada-id` 标记每个对象和零件。`exportSymbolSvg` 导出透明背景图元，`exportSceneSvg` 导出整张工艺图。
- `DrawingCanvas.vue` 在挂载时创建 Leafer，失活时停止，恢复时重启，卸载时销毁并释放 ResizeObserver。宿主负责路由、认证和本地化提供者。

## 验证

在包含 Studio 子模块的宿主仓库 `apps/iot-platform/ui` 执行：

```bash
corepack pnpm test:industrial-graphics
corepack pnpm typecheck:industrial-graphics
corepack pnpm typecheck
corepack pnpm build
corepack pnpm build:official
```

纯函数测试也可从 Studio 根执行 `node --test lib/full-stack-scada/ui/src/graphics/scene.test.mjs`。独立类型检查覆盖图库组件、协议类型与宿主入口，不受其他功能页面已有的类型错误影响；不能把该结果描述为全仓类型检查通过。

浏览器验收脚本位于宿主的 `scripts/industrial-graphics.e2e.cjs`，验证实际页面的拖拽、属性、连线、撤销、指令、导出导入和预览。在已启动现有宿主的情况下执行 `IOT_E2E_URL=http://127.0.0.1:5173 node scripts/industrial-graphics.e2e.cjs`。截图与导出文件写入 `IOT_E2E_OUTPUT`，默认 `/tmp/industrial-graphics`；仅使用隔离登录菜单夹具，不写入业务数据。正式运行仍由宿主后端执行认证授权。
