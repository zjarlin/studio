# 图元库与绘图命令

这是可被 Vue 3 宿主加载的组态绘图组件，无独立应用壳。`IndustrialLibrary.vue` 提供中文/英文图库、编辑画布、属性面板、撤销重做、文件导入导出与批量绘图指令。254 个原创图元的几何**不在代码里**：它们在 `iot-scada` 的迁移 `V20261117_010000__seed_industrial_symbols.sql`（PG + SQLite 两份）里种入 `iot_scada_asset`（`kind='SYMBOL'`），宿主读库后按 `catalog` 注入；画布、缩略图与 SVG 导出共用同一份路径；没有第三方素材下载或运行时网络依赖。

## 消费入口与依赖

```vue
<script setup lang="ts">
import IndustrialLibrary from './graphics/IndustrialLibrary.vue'
</script>
<template><IndustrialLibrary /></template>
```

宿主提供 Vue 3、Vue Router、Vue I18n，以及锁定到 `2.3.1` 的 `leafer-ui`、`@leafer-in/editor`、`@leafer-ui/core`、`@leafer-ui/draw`。后两项是编辑器 peer dependency。Leafer 提供 Canvas 渲染、选框、拖拽与变换；图库和场景协议不依赖图形引擎。依赖由消费工程安装，Vite `resolve.dedupe` 使共享源码解析到宿主的同一份模块。此目录是仓库源码依赖，不是 Maven 制品。

`catalog` 属性由宿主注入 `SymbolDefinition[]`（默认 `[]`；内置图元来自数据库资产，编辑器不再自带任何几何）。漏注入时引用图元的场景报 `unknownSymbol`，不会悄悄换一套内置图元画出来。图元使用统一的 128 × 128 坐标、具名端口、调色板语义和稳定的零件 ID；自定义路径是受信任源码，不从图纸导入。自定义名称由宿主 Vue I18n 的 `symbols.<code>` 和 `categories.<category>` 翻译键提供。

## 绘图指令

编辑动作的唯一可见入口是 `DrawingToolbar.vue`：连线、复制/删除对象、撤销重做、适应画布、缩放、绘图指令和基本形状。连线依次选择带端口的起点和终点图元，Escape 或「取消连线」退出。编辑态不再在属性栏、状态栏或浮动缩放控件重复提供这些动作。运行态才显示浮动缩放控件。`DrawingStatusBar.vue` 只显示对象/连线数量、连接状态和启动画面设置；工程保存由宿主工具栏读取公开的 `document()` 后提交。

工具栏的[批量连线与批量删除](./connections/)支持一对多、依次串联和筛选勾选；新增或删除一批都可一次撤销。

工具栏和侧栏不再演示过程仪表计数，也不提供水处理示例、图库总览或整图模板入口；插件的通用 `leftPanel` / `toolbar` 插槽仍可供实际业务能力使用。

`scene.mjs` 是与 Vue、DOM 无关的公开 API。类型在 `scene.d.mts`，图元类型在 `catalog.d.mts`。

```js
import { emptyScene, applyDrawingCommands, exportSceneSvg } from './scene.mjs'

// catalog 必须由宿主传入（读库得到的 SYMBOL 资产）；默认 [] 时引用图元会报 unknownSymbol。
const catalog = await fetchSymbols()

const scene = applyDrawingCommands(emptyScene(), [
  { op: 'addShape', shape: { id: 'frame', kind: 'roundedRectangle', x: 80, y: 170, width: 600, height: 230, fill: 'none' } },
  { op: 'add', node: { id: 'pump-a', symbol: 'centrifugal-pump', x: 100, y: 200, label: '输送泵', state: 'running' } },
  { op: 'add', node: { id: 'tank-a', symbol: 'vertical-tank', x: 500, y: 200, label: '储罐' } },
  { op: 'connect', id: 'pipe-a', from: { node: 'pump-a', port: 'out' }, to: { node: 'tank-a', port: 'in' } },
  { op: 'update', id: 'tank-a', patch: { scale: 1.2 } }
], catalog)
const svg = exportSceneSvg(scene, catalog)
```

- `add`：放置一个图元，默认 `scale=1`、`rotation=0`、`state=idle`。
- `resize`：改画布尺寸（`width` 320..8192 / `height` 240..8192）。它与 `add` 常在同一批里出现：
  1400×840 的整页图元放不进 1440×900 的默认画布，`validateScene` 会把落点夹回左上角
  与上一颗重叠；正确的写法是 `[resize, add]` 一次提交（落点先由
  `composition/placement.mjs` 的 `freeSpotOf` + `canvasForSpot` 算出），撤销一次就整批回退。
- `update`：只修改 `x/y/scale/rotation/label/state/binding`。
- `connect`：以图元 ID 和端口 ID 连线；节点移动、旋转与缩放后端点随之变化。
- `remove`：删除节点或连线；删除节点会一并移除其连线。

`version: 1` 增加可选 `shapes` 数组；旧图纸读取后规范化为空数组。形状类型为 `rectangle/roundedRectangle/ellipse/sector/line/polyline/polygon/bezier/text`，不占用工业符号或端口。工具栏支持点选创建和拖入定位，选中后可改位置、尺寸、缩放、旋转、填充色、描边和文本，复制、删除、撤销重做沿用同一事务。基本形状绘制在连线上方、工业符号下方。

Agent 可使用 `addShape { shape }` 和 `updateShape { id, patch }`，删除仍用 `remove { id }`。扇形用 `startAngle/endAngle` 描述角度；多边形、折线和贝塞尔用局部坐标点集描述。白名单路径生成器 `shapePath(shape)` 同时服务 Leafer 画布与 SVG 导出。颜色仅接受 `#RRGGBB` 或 `none`；宽高为 1..8192（直线允许单轴为 0）、字号为 8..256、文本最多 2000 字符；形状与工业符号共用总量 500 的限制，ID 在形状、符号、连线间唯一。扇形使用起止角度；折线和多边形使用 2..64 / 3..64 个结构化点，贝塞尔固定为起点、两个控制点、终点。任意路径、图片形状及形状动态绑定仍待实现。

指令数组整批校验后返回新场景，不修改输入。失败抛出带 `code` 的 `DrawingError`，UI 本地化显示且保留旧图；没有 `eval`、动态脚本或设备写入。界面中的「绘图指令」消费同一协议，Agent 可生成指令后交由它校验，但尚未接入在线模型或 MCP。

## 数据、生命周期与边界

- 场景版本为 `1`，最多 500 个节点、1000 条连线；位置范围 ±8192，等比缩放 0.25～8，旋转 ±360°。导入只接受已知图元和字段，文件上限 2 MB。
- `.scada` 是用户下载的运行时图纸，包含场景 JSON；它不是编译元数据快照，不进入 Git，也不连接元数据 PostgreSQL。页面不使用 localStorage/浏览器数据库保存业务副本。离开未保存的图纸前提示。
- 独立消费仅提供文件编辑。工程消费使用 `managed`、`document`、`mode`、`saving`、`readings` 属性；监听 `change(document)`、`dirty(boolean)`、`mode(edit|run)`。宿主通过 `document()` 获取待保存的校验后文档，保存成功后调用组件 `markSaved(submittedDocument)`，避免将提交期间的新修改错误标为已保存。导入或下载文件不会清除工程的未保存状态。
- 接口取值：`binding.api = { code, path?, script?, maxAgeMillis }`，与位号/设备点位互斥（二选一数据来源）。接口取值也能直接当**租户变量**的来源（`source: "API"` + `api/path/maxAgeMillis`），这样功能块与文本图元只连变量，不必各自绑接口。`path` 只做点号与下标访问（`data.trend[0].value`）；`script` 由同一份 VB 解释器执行，可 `Count/At/KeyAt/Join/Sum` 遍历聚合，二者至少填一项、脚本优先，上限 8192 字符。运行态把响应体解析一次后按 node 逐个求值，单节点失败只影响该节点；脚本产出的变量通过 `DrawingReading.variables` 交给模板/HTML 图元按名引用。
- 宿主通过 `binding` 插槽提供设备与点位选择，`update({ binding })` 消费同一原子指令。绑定包含 `deviceId/key/unit/decimals/maxAgeMillis/runningValue/alarmValue`；清除绑定传 `undefined` 或 `null`。设备身份支持数字字符串、UUID 或中性标识，由宿主解析；点位不包含令牌、服务地址或可执行脚本。
- `runtime.mjs` 的 `drawingReadings(scene, observationsByDevice, now, variables, apiValues)` 解析采样值、质量与时间；`apiValues` 是宿主按接口绑定预取的响应快照（按节点 ID 键），解释器只消费快照、不发请求。**位号量程驱动图元填充比例**：位号工程属性声明了有效量程（上下限都是有限数且上限大于下限）且读数是数值、质量正常时，读数回传 `fillFraction`（0..1，超量程夹取）与 `rangeMin/rangeMax`；运行态画布据此在图元上画竖向刻度条并在读数区标出量程。量程缺一边、上下限相等、非数值读数或坏质量时**不给比例**，图元退回纯状态着色，不伪造刻度。`fillFraction` 是只读视图字段：`validateScene` 在保存时剥离它，设计态文档永远不会带上运行态数据。绑定位号时以**位号告警状态**（`VariableReading.alarm`）为准，位号非 NORMAL 即按 alarm 着色并回传 `alarm/alarmLevel/alarmLimit`，画面上的 `alarmValue` 只在不绑定位号（直接绑设备点位）时生效。运行态不使用设计色；未绑定、无数据、坏质量、过期或未来时间显示离线。状态按字符串精确匹配，告警值优先；空映射保持中性状态，数值保留 0。宿主负责真实采集、定时刷新与卸载停止。图库不直接发起设备命令。
- iot-platform 的 `ProjectDrawing.vue` 通过现有 SCADA 桥 `read-drawing/save-drawing` 读写原生工程画面，携带 `expectedRevision`。服务器使用同一 `scene.mjs/catalog.mjs` 验证并生成 SVG；桌面和浏览器发行构建复制这两份源码资源，不维护副本。原生 SVG 是可移植的设计导出，实时运行使用工作台运行模式。
- SVG 使用 `data-scada-id` 标记每个对象和零件。`exportSymbolSvg` 导出透明背景图元，`exportSceneSvg` 导出整张工艺图。
- `DrawingCanvas.vue` 在挂载时创建 Leafer，失活时停止，恢复时重启，卸载时销毁并释放 ResizeObserver。宿主负责路由、认证和本地化提供者。

## 验证

在包含 Studio 子模块的宿主仓库 `ui` 执行：

```bash
bun run test:industrial-graphics
bun run typecheck:industrial-graphics
bun run typecheck
bun run build
bun run build:official
```

纯函数测试也可从 Studio 根执行 `node --test studio/packages/biz/scada-kernel/tests/scene.test.mjs`。类型检查包含图库及其宿主依赖；整合后的工作台会导入宿主路由与页面注册表，可能暴露其他页面已有的类型错误，必须分别报告，不能描述为全仓类型检查通过。

浏览器验收脚本原位于宿主的 `scripts/industrial-graphics.e2e.cjs`（该脚本已于 2026-10-31 随 iot-platform/ui 夹具清理移除），验证实际页面的拖拽、属性、连线、撤销、指令、导出导入和预览，仅使用隔离登录菜单夹具、不写入业务数据。正式运行仍由宿主后端执行认证授权。

## 工程验收

宿主的 `scripts/scada-workbench.e2e.cjs` 验证画面保存、刷新重开、点位绑定、运行状态、工具切换与离开保护。真实环境需通过 `IOT_E2E_AUTH_FILE` 指定现有账号会话，并配置 `IOT_E2E_URL`；使用隔离工程数据目录，不能覆盖用户已有工程。认证夹具用于 UI 和存储回归时必须明确标注，不能作为真实设备或部署验收证据。

`DrawingNode.eventBindings` 与 `DrawingShape.eventBindings` 共用 `events.mjs` 白名单协议和 `EventBindingsEditor.vue`。形状的 LOAD、点击、双击、按下、弹起、进入、离开与符号事件一样只发出动作意图；`IndustrialLibrary` 在进入运行态和宿主替换图纸时派发 LOAD，设计态不执行动作。形状配置随图纸序列化、复制、撤销与恢复，不能存放任意脚本。`POINTER_HOLD` 通过 `reactionMillis`（0 至 9999 毫秒）延迟派发一次；点击、双击、按下、弹起和按住支持 `equivalentKey`，键位采用 `Ctrl+Alt+Shift+Meta+KeyboardEvent.code` 的规范化组合。设计态、文本输入、自动重复、切图、失焦及卸载不会遗留动作。

动作里的资产引用（`OPEN_SCREEN.screenKey` / `RUN_FLOW.flowKey` / `RUN_SCRIPT.scriptCode`）是标识而不是自由文本：
宿主分别用 `screens` / `flows` / `scripts` 注入当前租户的同类资产，动作行据此渲染成下拉（`AssetReferenceField.vue`），
候选排序与「当前值不在清单里」的补位规则在 `asset-choices.mjs`。字段**始终是 `el-select`**：
清单为空时下拉里只剩「手填标识」一项，并提示「当前租户还没有这类资产」——不要退回裸输入框，
同一个动作行里一半下拉一半裸框，看起来就是没接线。文档里残留、但清单里已找不到的标识显示为
「已失效」并保留原值，不会因为重新保存被静默清空。
服务端保存边界仍按租户资产校验，前端不承担这一判定。

运行态事件可通过 `useDrawingRuntimeEvents({ active, context, scene, readings, dispatch })` 接入宿主。
`active` 仅在运行态且画面加载完成时返回 true；`context` 应包含租户与画面身份。
节点 `TIMER` 绑定支持 `intervalMillis`（100–86400000 毫秒，省略为 1000），同一节点多个周期绑定必须使用相同周期，统一派发一次。
节点和基本形状的 TIMER 共用配置与清理生命周期；宿主在切图、退出运行态或卸载时取消旧周期，已排队的旧回调不能再执行。

`CHANGE` 首次建立读数基线，后续仅比较值、状态、质量与告警语义，忽略采样时间刷新；坏质量或过期转换也会派发，但事件值为 undefined。
计时器在退出运行态、上下文或节点绑定改变及组件释放时清理。宿主负责取消延迟后的动作以及操作权限，不应将 undefined 当作有效设备值。


运行态动作在工作台宿主执行。设备写入、内部变量、流程和 HTTP 请求由 JVM 侧动作服务授权；HTTP 是否开放由应用宿主的精确 origin allowlist 决定。导航、提示与延迟是 UI 行为。公共画布内核不执行领域动作。

基本形状浏览器回归原在消费宿主运行：`scripts/scada-shapes.e2e.cjs` 与夹具 `canvas-plugin-fixture.html`（该脚本已于 2026-10-31 随 iot-platform/ui 夹具清理移除），验证九类形状、拖动、属性、复制删除、撤销重做、导入导出和预览；这是页面夹具验收，不代表正式租户授权与持久化已验收。

### 基本形状绑定

`DrawingShape.binding` 与 `DrawingNode.binding` 共用受限协议和宿主 `binding` 插槽，更新形状使用 `updateShape`。`drawingReadings` 同时解析两类对象，沿用质量、新鲜度与变量告警语义。托管运行态的文本形状显示格式化读数或异常状态；原设计文本不变，其他形状读数由运行栏显示。宿主必须同时纳入形状的设备归属、变量引用与导入导出校验。

验证：`node --test packages/biz/scada-kernel/frontend/graphics/*.test.mjs`（Studio 根目录；场景模型在 `scada-kernel`，绑定/动画相关的协议用例是其中的 `motion.test.mjs`）。

### 基本形状阈值属性

形状可配置最多 16 条有序 `appearanceRules`，比较器为 `lt/lte/eq/gte/gt/between`，效果为填充色、描边色和隐藏。规则引用同一形状的 `binding`，消费租户变量的质量/新鲜度保护后的数值；首条匹配规则生效。颜色仅接受 `none` 或六位十六进制色，不接受脚本、表达式源码或渲染参数。坏质量、非数值、无数据和过期值均不返回效果。效果只写入运行视图，不污染持久化设计文档，服务端在保存边界再次验证。


### 基本形状几何动画

`DrawingShape.animations` 支持 `scale`、`rotation`、`x`、`y` 四个可选目标。每个目标配置 `inputMin/inputMax/outputMin/outputMax`，输入必须严格递增且在 ±1e12 内；输出可递增或递减，缩放倍数限 0.05–8，角度增量限 ±360，位移限 ±8192。缩放的 `axis` 可选 `both/x/y`；`animationOrigin` 用 0–1 的百分比坐标设置缩放与旋转共用中心。输入越界钳位到端点。形状必须有租户变量或设备点位绑定；函数计算结果通过已保存变量参与映射。

`drawingReadings` 只对有效且新鲜的数值返回 `animation`。运行视图将缩放倍数乘到设计缩放，角度与位移加到设计值；异常读数恢复设计几何。设计态、保存、导出和撤销历史继续使用原始文档。映射禁止脚本与未知字段，保存边界重复验证。当前不含动画时长或定向填充；缩放与旋转暂共用一个变换中心。

**符号图元共用同一套协议**：`DrawingNode.animations` / `animationOrigin` 与形状字段同名同语义，校验、求值（`evaluateShapeAnimations`）与渲染路径完全一致，只是节点走 `runtimeScaleX/runtimeScaleY/runtimeOrigin`，`DrawingCanvas` 的节点 Group 优先读运行态值。节点动画同样必须绑定位号或接口；接口取值脚本产出的派生变量不参与几何映射（映射只吃有效数值读数）。

顶部「动画」直接切换浮动表单的动画页，`MotionBar.vue` 在表单内提供缩放、旋转、水平/垂直位移及量程映射。也可从「可组合属性」添加动画能力。符号与基本形状共用同一协议；未绑定数据时提示先绑定且禁用添加。动画当前为数据驱动的几何映射，不含自动循环或时长时间线。

验证：`motion.test.mjs` 覆盖映射端点、越界钳位、未知目标、变换中心约束、`update` 命令白名单与符号图元协议校验（形状与节点共用同一套实现）；真实 Vue/Leafer 交互由消费宿主 `ui/scripts/verify-composable-properties.mjs` 覆盖，坏质量恢复与文档隔离在 `runtime.mjs` 层面由纯函数保证。


### 绑定文本的输出值

仅绑定租户变量或设备点位的 `text` 形状可配置 `output`。模式 `auto` 保持旧版 decimals 行为；`numeric` 支持 0–6 位小数、1–12 位整数宽度、decimal/scientific/hex/octal/binary 格式；进制格式对整数值执行转换，非整数退回十进制显示。`discrete` 对布尔值或 0/1 使用真/假文本；其他类型安全回退为原标量文本。`string` 显示字符串或标量文本。三种输出模式均支持 left/center/right 对齐；数值模式附加绑定单位，离散/字符串模式不附加。格式对象有字段、长度和枚举白名单，服务端保存时重复校验；运行格式结果只进入 `DrawingReading`，不会写回设计文档。`DrawingCanvas` 使用图元自身宽高和垂直居中显示文本。


`output.overflow` 可选 `show/hide/ellipsis`，`output.wrap` 可选 `none/normal/break`；默认保留溢出并按词换行。`autoFit` 在设计字号与 `minFontSize` 之间寻找可容纳内容的字号，最小字号保存时限定为 6–256 的整数，开启适配时不得超过设计字号。先拼接单位，再由共享 `text-fit.mjs` 排版，浏览器使用 Canvas 测量，独立测试可注入确定性测量器。运行结果 `textFontSize/textTruncated` 供渲染与提示使用，不回写图纸；`numeric/discrete` 与实际值类型不符时保留标量文本、不附加单位，并返回 `outputMismatch`。独立使用排版可调用 `fitShapeText('液位告警', { width: 120, height: 40, fontSize: 24, overflow: 'ellipsis', autoFit: true, minFontSize: 8 })`；声明入口为 `text-fit.d.mts`。验证入口为 `text-fit.test.mjs` 与 `shape-bindings.test.mjs`。


### 图形交互输入

`DrawingShape.input` 只配置值输入或滑动杆控件，不复制目标地址；目标始终取自同一图形已保存的 `binding`。`input.mjs` 的 `validateShapeInput/normalizeShapeInputValue` 负责模式、类型、方向、范围、步长、安全区、滑动距离和优先级字段白名单。运行态点击绑定图形时发出 `input` 事件，宿主负责登录用户确认和实际动作。iot-platform 的动作请求使用 `POINT/write` 作用域，并只携带画面标识、图形标识和值；服务端必须从当前租户持久化画面再次解析 binding 和 input 配置，校验安全区后复用已有装配写入/内部变量事务。不能信任前端目标地址、权限结果或 input 配置，也不要从此共享组件直接发送设备命令。

`priority` 当前用于确认提示并由服务端回读；由于现有设备驱动写接口尚无优先级参数，不代表 PLC 命令仲裁或抢占。验证：`input.test.mjs`、服务端 `ScadaActionServiceTest` 及应用宿主登录验收。

## 外观主题（深色 / 白天）

- 取色唯一事实源：`scada-theme.css`。`:root` 是深色基线，`.light` 是白天皮肤；两者由宿主主题类（应用 `html.light` / `html.dark`）驱动，组件不写死颜色，也不新增第二套主题开关。
- `workbench.css` 与页面控件组件全部消费 `--scada-*` 令牌；两处各自 `<style src>` 引入同一份非 scoped 主题文件（Vite 去重），因此页面控件在画布外渲染时同样拿得到令牌。
- 画布上的底色、网格、标签与图元由 Leafer 绘制，读不到 CSS 变量，取值在 `canvas-kernel/frontend/theme/canvas-theme.mjs`（`canvasPalette(theme)`、`symbolPalette(state, theme)`）。`DrawingCanvas.vue` 监听 `html` 上的类变化并重画；`CanvasSurface.vue` 的编辑态选框在挂载时按主题取一次色。
- 网格只画在页面尺寸（默认 1440×900）内；页面外的舞台留白用 `--scada-bg-canvas`，页面底色用 `--scada-canvas`，两者必须不同色，并由 `pageBorder` 画出页面边框。否则同色背景下网格会在页面边缘突然消失，看起来像漏画。
- 画面带 `backgroundImage`（CAD 底图）时，底图铺在底色之上、网格与图元之下，且**不画编辑网格**：网格横穿管道与文字会把图纸变成带坐标纸的截图。底图是 `hittable: false`，不参与选择/拖拽；需要绑定的设备另行作为图元摆放。
- 底图画面在编辑态也走 `contain`，不能沿用普通页面的 `cover`：`cover` 会按长边放大后裁掉标题栏和半张图，用户会以为导入失败。运行态本来就是 `contain`，两者一致。
- 工作台的自动适配默认用 `cover`（从左上对齐铺满可视区），避免页面四周出现大片舞台留白；用户点「适应画布」时仍按 `contain` 展示整页。网格与页面边框始终只画在页面尺寸内，不因为铺满而扩到舞台。
- 编辑态图元与形状的 `dragBounds` 固定为页面，拖动/缩放时不会进入页面外的留白；数据层 `validateScene` 同样把导入和命令更新产生的越界坐标收敛回页面，页面外不允许留下无网格的图元。
- `symbolPalette` 的第二参数缺省为深色，因此既有调用方与 SVG 导出输出不变。
- 深色/白天两份取值要同步改：`scada-theme.css` 的 `--scada-symbol-*` / `--scada-ok` / `--scada-widget-alarm` 与 `canvas-theme.mjs` 的 `SYMBOL_ACCENTS` 是同一套皮肤的两半，改一边必须改另一边。原先逐值比对两者的 `palette-sync.test.mjs` 已在 `8bc8a307` 随插件目录清理一起删除，当前没有自动门禁，只能靠评审。
- 状态色块（`StateSwatches.vue`）直接取 `symbolPalette(state, theme).accent`，因此它显示的颜色与画布实际渲染恒等；这份同源关系由 `state-swatches.test.mjs` 钉住。

验证（在 Studio 根）：`node --test studio/packages/biz/scada-kernel/tests/state-swatches.test.mjs`。

## 表单控件用 `el-*`，结构性选项保留原生语义

工作台里的每个**表单控件**都来自 Element Plus：属性面板（`SelectionInspector` +
`PanelInput` + `PropertyListEditor`）、事件绑定（`EventBindingsEditor` → `EventBindingRow` →
`EventActionEditor` → `AssetReferenceField`）、显示条件（`VisibilityConditionEditor`）、
指令弹窗（`ElDialog`）、运行态画布内浮层（`scada-editor` 的 `CanvasDataDialog`）。
不要再新增原生 `input/select/button/textarea` 当表单控件：深色皮肤下原生控件的弹层由浏览器绘制，
会掉出一块白底下拉，而且和同一面板里的组件库控件不是一套外观。

**例外是「结构性选项」**：图元卡片、画面卡片、侧栏分栏、工作区页签这类「可选中一条」的
容器保留原生按钮 —— 它们不是表单控件，换成 `el-button` 会带来错误的语义（读屏会把卡片
读成按钮）与错误的观感（比卡片小一号的圆角矩形）。这类控件只写布局与选中态，不写
`border/background` 之外的表单皮肤。

三条必须记住的约束：

1. **不要写「类 + 类型」选择器**。`.industrial-library button`、`.drawing-binding-dialog input`
   的优先级高于组件库单个类名，会把 `el-button` / `el-input__inner` 的背景、边框、内边距
   整片盖回去 —— 面板里明明挂着 `.el-button`，看起来却和原生按钮一样。确需给遗留原生控件
   写皮肤时一律排除组件库节点：`button:not([class*='el-'])`。
2. **`el-input` 是受控组件**。只传 `model-value`、不回写 `update:model-value` 时它会在每个
   `nextTick` 把原生 input 的值重置回 props（症状：敲一个字就消失）。面板统一走
   `PanelInput.vue`：它持一层草稿，默认「失焦/回车才提交」（写入会进撤销栈，逐字提交会把
   历史刷成一片），需要即时反映到画布的字段用 `immediate`。
3. **`el-select` 的空串表示未选**。候选项里补 `value=""` 的占位项，`model-value` 也要收敛成
   `''`；不要用 `undefined`，否则会显示上一项的残留文本。
4. **面板控件统一组件库 `small` 尺寸**。`el-select` / `el-button` 都写 `size="small"`，
   `PanelInput` 也默认走 `small`（要更大的地方显式传 `size`）。少写一个的后果不是报错，而是
   同一个动作行里并排出现 24px 下拉、32px 输入框、24px 按钮——看上去又像「没接组件库」。
   `verify-inspector-controls.mjs` 有一条断言量同一行三种控件的高度差（≤2px，组件库自身
   small 口径是输入框 22~24px、下拉与按钮 24px）。

浮层（`el-dialog` / `el-select` 下拉 / 画布内浮层）会 teleport 到 body 或挂在画布组件层里，
拿不到工作台根节点的 `--el-*` 映射。**新增浮层时把它的根类名加进 `scada-theme.css`**
里那份选择器列表（`.scada-select-popper` / `.command-dialog` / `.drawing-binding-dialog` /
`.canvas-data-panel`），而不是在组件内部逐个控件覆盖。画布内浮层（`CanvasDataDialog`）
还要带 `--scada-*` 的深色基线兜底：它可能被单独挂载（夹具、组件文档、宿主只嵌
`DrawingCanvas`），此时拿不到全局主题，不留兜底会变成一片透明。

资产引用（切换画面 / 运行流程 / 运行脚本）走 `AssetReferenceField.vue`：宿主通过
`IndustrialLibrary` 的 `screens` / `flows` / `scripts` 注入当前租户的候选，作者不必猜标识。
字段永远是下拉；清单为空时下拉里只剩显式的「手填标识」一项，选了才出现输入框并说明
「当前租户还没有这类资产」。刚建好的资产可能还没进候选，所以手填这条路必须保留；
取值仍由服务端按租户校验。

`plain` 变体（`删除事件` / `删除动作`）的底与描边走 `--el-color-<kind>-light-N` 这类浅色阶，
深色面板下会掉出亮底按钮。`scada-theme.css` 里那份 `--el-*` 映射已把 danger / primary 的
-9/-8/-7/-5/-3 档接到 `--scada-*`，新增 `plain` 按钮时确认它落在映射根节点之下。
候选项整理逻辑在 `asset-choices.mjs`（去重、排序、把文档里残留的旧标识补成「已失效」项，
不静默改掉用户没动过的引用）。

## 页面设计器工作区（IDE/CAD 布局）

`IndustrialLibrary` 在传入 `initialCategory` 时进入页面设计器模式，合入 micro-admin 的画布体验但复用同一套画布与图元协议：

- 外壳只保留工作台顶栏，工具切换与标题行不再挤占画布；
- 图元库是工作区第一行的横向工具条（左侧分类下拉与搜索**上下堆叠**、与右侧**两行折行**的图元卡片逐行对齐，超过两行纵向滚动），画布独占其下整宽；图元条可收成一行摘要。这里曾经是单行横滚：`页面` 分类有 10 个控件，最后两个恰好是「查询分页表格」`page-crud-layout` 与「左树右表」`page-split-layout`，1600 视口下落在 x=1501 / x=1605 被推出右边界，而滚动条只有 4px 高 —— 于是「高阶布局图元根本不在调色板里」成了必然误判。折行上限 86px（两行 40px 卡片 + 间距），不挤占画布高度（实测画布 y/h 不变）；`ui/scripts/verify-composed-pages.mjs` 逐卡片量矩形守这条，不看滚动条。属性以画布内非模态浮动表单呈现，未选中时隐藏；关闭后再次单击同一对象可重开。图元条、折叠轨道、画布缩放、工具条、状态栏与运行态读数分别由 `SymbolToolbar.vue`、`PanelRail.vue`、`CanvasNavigation.vue`、`DrawingToolbar.vue`、`DrawingStatusBar.vue`、`RuntimeReadings.vue` 承担，`IndustrialLibrary.vue` 只保留工作区编排与属性表单；
- 设计态单击图元打开浮动表单，顶部「可组合属性 / 颜色 / 动画 / 元素属性 / 空间位置」始终可操作；图元的状态（idle/running/alarm/offline）是「换哪一档强调色」，落在**颜色**页首行，与工具条共用 `StateSwatches.vue`（色值取 `symbolPalette(state, theme)`，切主题同步变化），不再出现在「元素属性」里；同页的「启用覆盖颜色」开启后会顶掉状态色（`decoration.color` 覆盖 `accent`），运行态则由点位读数改写 `state`；`CanvasSurface` 支持 Ctrl/⌘ + 滚轮按指针锚点缩放、Alt + 左键或中键拖拽平移，浏览器监听与清理集中在 `useCanvasViewport.ts`；
- 缩放计算在 `canvas-kernel/frontend/core/viewport.mjs`，纯函数由 `viewport.test.mjs` 覆盖；不引入第二套画布或第二份图纸数据。


## 可组合属性与浮动表单

`FloatingPropertyForm.vue` 是无遮罩、无焦点陷阱的浮动表单，支持标题拖动、方向键移动和 Esc 关闭，随容器尺寸夹取位置。选择其它对象刷新同一表单；删除、取消选中、进入运行态会关闭。属性撤销/重做保留仍存在的选中对象。宿主的 binding、inspector 和 rightPanel 贡献继续在表单内呈现。

`capabilities.mjs` 的六种装饰器（颜色、动画、背景、边框、阴影、透明度）只生成各自拥有字段的补丁，经 `update` / `updateShape` 命令应用，不修改图元定义、不另存能力开关列表。配置存在即表示已添加；重复添加保留原值，移除不影响其它能力。动画沿用 `animations` / `animationOrigin`，静态装饰沿用 `decoration`。

`decoration.color` 只接受六位十六进制色。它覆盖符号调色板的 `accent/accentDim` 或形状填充，保留原填充以便移除恢复；启用时优先于形状填充（含运行态阈值填充）。图片、作者写死的色值和自定义 Vue 组件不自动着色。`enabled:false` 仅关闭背景/边框/阴影外框，颜色与透明度仍作用于本体。SVG 导出与画布共用颜色求值。后端保存校验同样接受该字段并拒绝非法色值。

模型测试：`capabilities.test.mjs`、`decoration.test.mjs`、`motion.test.mjs`。消费宿主的 `ui/scripts/composable-properties/` 挂载真实编辑器，`verify-composable-properties.mjs` 验证真实输入、撤销、重载、主题/尺寸与区域像素；在构建机 `ui/` 执行 `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a bun run verify:composable-properties`。

## 图元编辑器（`symbol-editor/`）

图元编辑的唯一实现，宿主只负责资产读写、权限与保存：

- 四种模式：**静态**、**源码（模板 / HTML / SVG / Vue）**、**图表**、**组件**。
  源码页按根级结构识别格式，支持 BOM、XML 声明、注释与 Markdown 围栏；HTML 内嵌 SVG 不误判。
  **模板不再是独立页签**：图元模板的语法本来就是 Vue 模板的基础图形子集，与 HTML / SVG / Vue 同处一个
  Monaco 编辑器，另开一个入口只会让同一段源码有两个编辑位置。识别判据是模板**专有**写法
  （`v-if` / `v-for` / `:attr` / `{{ }}` / 调色板 token），标准 SVG 的十六进制色值不会被判成模板。
- SVG 转为原生 parts 并映射到状态调色板；源码保存在 `content.svg.source`，重新打开仍在统一源码页。原生解析器不支持的 `use / filter / mask` 等仍明确报错。
- Vue 支持 JavaScript 的 `<script setup>`、普通 `<script>`、`<template>` 和 CSS/scoped 样式，使用宿主 Vue SFC 编译器预编译；仅支持 Vue 静态导入。TypeScript、外部依赖、预处理器与 CSS Modules 显式报错。`content.html.vueSource` 保存原始 SFC，`content.html.source` 保存可离线执行的产物。编译器按需加载，无 eval。设计态与运行态都在 iframe 中显示，设计态把指针交给画布；运行值通过 props 更新。静态 SVG 导出不执行 Vue。

- 模板里的自由变量自动成为参数（`symbolTemplateVariables`），编辑器据此生成参数表；参数只影响设计期的部件生成，不是运行期绑定。
- 源码页固定「左代码右预览」分屏：左侧 Monaco、右侧放大预览与参数表，窄屏（<900px）退化为上下堆叠；
  两种布局都复用同一个 `SymbolParts.vue`，不另写渲染。模板方言的预览同样走 `SymbolParts` ——
  页签里看到的几何就是落库后画布上的几何。
- **Monaco 下载期间不是死区**：编辑器是 `import('./monaco-setup')` 的独立 chunk（编辑器内核 +
  HTML/CSS/TS 四个 worker，压缩后仍几兆），从打开源码页到能敲字之间有一段空窗。超过 150ms
  就亮出一个同尺寸的纯文本输入面（`editor-busy.css` 的圆环 + 「编辑器加载中…可以先在这里粘贴源码」），
  它接住输入与粘贴并即时 `v-model` 回写，编辑器就绪后以**用户已经输入的那份**建 model，
  焦点与光标接着走。缓存命中（几十毫秒）时不闪加载态 —— 每次打开都闪一下比不显示更像故障。
  临时输入面是非受控的（不绑 `:value`）：受控绑定会在中文输入法组词期间把候选串写断。
  同一个圆环也被「正在编译并预览…」复用，一处只有一份转速与尺寸。
- 渲染统一走 `SymbolParts.vue`；编辑预览、图库缩略图与运行态不再各写一份 SVG 模板。
- 模板源码与参数随资产 `content.template` 保存；手工改过部件后不再保留旧模板，避免配方与图形对不上。五种配方在 `content` 里互斥（`template` / `html` / `svg` / `chart` / `component` 五选一），落库前由共享校验复核。

### HTML 图元的 Vue 风格指令（编辑期编译）

`canvas-kernel/template/html-directives.mjs` 把 `v-if / v-else-if / v-else / v-for / v-show / :attr / v-bind / <template>` 在**编辑期**编译成纯 HTML 字符串，再交给既有 `foreignObject` 快照管线。表达式仍走 `expression.mjs` 白名单；`@click` 会明确报错并提示改用组件图元。这条 HTML 指令解释路径与完整 Vue SFC 的预编译路径独立：前者不执行脚本、能算静态快照，后者是自包含 ES Module 在实时 iframe（不设 sandbox）里跑。两条路径都不再以安全为由限制作者代码。

### 图元取值脚本（与脚本资产同一套解释器）

源码页的 HTML「取值脚本」编辑区与 SCRIPT 资产、画面接口取值脚本共用 `lib/biz/scada/src/main/resources/scada-runtime/script.mjs`：VB 风格、无 `eval`、有步数上限。可用 `Count/At/KeyAt/Join/Sum` 与数组下标（`data.list[0].v`，越界返回 `null`），因此「从接口取列表再遍历聚合」不需要另写 JS。

`canvas-kernel` 保持零业务依赖：只暴露 `setHtmlScriptEngine(engine)` 注入点（`engine` 需提供 `evaluate(script, scope)` 与 `locals(script)`），由 `scada-ui/frontend/module.ts` 在模块导入时接线。`symbol-html-model.mjs` 判断「哪些标识符该进参数表」也走引擎的 `locals()`，不在前端另写一套遍历规则。

### 组件图元（`content.component = { key }`）

资产只保存组件键（字母开头、≤64 字符），组件实现属于应用：

```ts
// 应用侧注册（宿主构建期打进包，不随资产分发）
registerSymbolComponents({ 'process-value-display': ProcessValueDisplay })
```

- `SymbolComponentEditor.vue` 是工作台第 4 个页签，列出 `listSymbolComponents()` 能解析的键并实时预览真实组件；
- `DrawingCanvas.vue` 的 `mountedNodes` 有两条来源：插件图元的 `component`（真实组件挂在插件定义上）与资产里的 `component.key`（走 `resolveSymbolComponent`）；两条路径设计态也挂载，只是不接指针事件；
- 宿主没注册该键时安静回退到 `parts`，不白屏、不报错；`ScadaAssetValidation.kt` 只校验键形状与「不能同时写模板/HTML/SVG/图表」。
- `SVG_SYMBOL_PROMPT` 导出固定规格（`SVG_SYMBOL_PROMPT`）：128 见方、只用基础图形、颜色语义、线条粗细。换任何模型都能照着产出可直接导入的图元。
- 颜色沿用图元库的调色板 token（`none/body/outline/muted/accent/accentDim/warm`），不接受任意色值，落库前由共享校验复核。

验证（Studio 根）：`node --test packages/biz/scada-symbols/frontend/graphics/symbol-editor/*.test.mjs`。

## 图元库（`symbol-library/`）

图元库的唯一实现，宿主只传入资产数组与禁用态（租户身份走请求头，不再有 `projectId` 入参）：

- `ProjectSymbolLibrary.vue` 只做布局与事件转发；`use-symbol-library.ts` 负责导入、编辑、保存、历史恢复、归档、回收站分页与切换租户时的旧响应丢弃。
- `SymbolLibraryList.vue` 只展示图元缩略图与「编辑 / 归档」，缩略图走 `SymbolPreview.vue` → `SymbolParts.vue`，不复制 SVG 渲染。**没有独立的「绘制」入口**：编辑即绘制。
- `SymbolLibraryCard.vue` 在 `page` 变体（工坊网格）里**整张卡片可点**：点预览图、点名称、点分类副标题都会打开同一个 `SymbolEditorDialog`。早先只有右下角 10px 的「编辑」小字能点，而预览图占了卡片上半部分 —— 用户点卡片毫无反应。实现上不给卡片再套一层 `role="button"` 容器（里面已有两个真按钮，会形成嵌套可聚焦控件），而是把 `@click` 挂在卡片根元素上；动作区自己 `@click.stop`，点「归档」只弹确认框。`inline` 变体（画布侧栏 22px 一行）不整卡可点：那里点名称是想选中，不是想改图元。
- `SymbolEditorDialog.vue` 是唯一编辑入口：元数据（标识/名称/分类）、`SymbolDraftEditor.vue` 的四种模式、以及折叠的引用关系与变更历史都在同一个对话框里，一次保存同时提交元数据与内容。
- `SymbolRecycleDialog.vue` 只做分页列表与恢复事件。
- HTTP 统一走 `scada-host/frontend/api/scadaApi.ts` 的 `saveScadaAsset/archiveScadaAsset/restoreScadaAsset/getArchivedScadaAssets/getAssetChanges/getAssetChange`，组件内不直接拼 `/iot/scada-asset/*`。
- 变更历史与引用关系是共享展示件（`asset-history/`），画面/变量/函数资源面板也消费同一份，不再在宿主复制。

验证（Studio 根）：`node --test packages/biz/scada-symbols/frontend/graphics/symbol-editor/*.test.mjs`；浏览器行为测试在 `ui` 根执行 `bun run test:symbol-library:browser`（真实挂载本目录 SFC，夹具写入证据到 `ui/artifacts/symbol-library/`）。

## 页面对话、CAD 与 3D

编辑态挂载 [CanvasAgentTools](agent/README.md)，提供 DXF 导入、预览确认与撤销、工业 3D 转换及来源归档。底部对话使用公共 PageAgent；文生 3D 复用现有工业 DSL 和预览器。
宿主 provide `DRAWING_ACTION_HOST` 时，CAD 导入、转 3D 与「将画面保存为图元」Teleport 到工作台顶栏，不再各占画布上方一行；没有该槽（独立挂载、页面设计器探针）时留在原位。
