# @zjarlin/scada-ui：可安装的组态画布模块

一个包就是一套画布：页面（`v-meta`）、工作台、图元编辑器、脚本/趋势/告警等能力、
HTTP 契约与数据库资产模型都在这里。应用壳只负责注入请求与身份，不再复制画布实现。

```
canvas-kernel   通用画布引擎（Leafer、视口、插件注册表、模板编译器；零业务认知）
scada-ui        组态画布模块（本包；页面 + 图元 + 能力 + 后端契约）
应用壳           只注入 request / identity / 菜单注册
```

## 1. 安装（Vue 3 宿主）

```ts
// main.ts
import request from '@/config/axios'
import { createCanvasModule } from '@zjarlin/scada-ui/module'

createCanvasModule({
  request,                          // 任意实现 get/post/put/delete 的客户端
  identity: () => ({
    // 必须是「被访问租户」：切换租户后画面/变量/位号都要落到新租户的数据域。
    tenantId: getVisitTenantId() || getTenantId(),
    userId: userStore.getUser?.id,
    accessToken: getAccessToken()
  }),
  identityRevision: authRevision,   // 登录/租户切换时递增的 Ref
  apiBase: import.meta.env.VITE_API_URL || '/admin-api'
})
```

- `request`、`identity` 是**唯一注入点**；包内没有第二套 axios、token store 或租户选择状态（租户由宿主顶栏的 `TenantSelect` 写会话，隔离走请求头）。
- 不传 `host` 时只取清单：`createCanvasModule().plugins`、`pagesEntry: './pages.ts'`。
- 参考实现：`@zjarlin/ui-kit/http` 提供管理端 axios 门面（`configureHttp` + `request`）；宿主 `ui/src/config/axios` 只做一次绑定。

## 2. 页面与 `v-meta` 菜单

`pages.ts` 使用 `import.meta.glob('./src/views/**/*.{vue,tsx}')` 导出全部页面：

```ts
export const pages = import.meta.glob('./src/views/**/*.{vue,tsx}')
```

每个页面在模板根节点声明 `v-meta`，写父级中文名和自己的中文名，路径与标识都由文件位置推导：

```vue
<ProjectWorkspace v-meta="{ parentName: '组态', name: '画面工作台' }" />
```

目录 URL 归**宿主应用**的 `ui/pages.config.json` `directories`（`组态 → /scada`），
不归本包的任何一页：目录属于应用的路由命名空间，URL 若由某个页面钉住，那一页随它的包下线时目录就
退回拼音、`system_menu` 旧目录行按 URL 认领不到 → 停用、挂在下面的页面全部从侧栏消失。
所以 `scada/screen/index.vue` 的锚点也只写 `parentName` + `name`；改目录前缀去改宿主的
`directories`，不要往 `.vue` 里补 `path` / `parent`。本页自己要钉 URL 时写包根
`pages.config.json` 的 `pages`（文件顶部注释有说明）。

- `iot-platform` 由 `virtual:page-catalog` + `ui/src/utils/routerHelper.ts` 自动合并菜单与路由；
- 其他 Vue 框架只要把 `pages` 映射成自己的路由表即可；
- 非 Vue 框架按「宿主菜单里这一页的 `path`」挂载同名页面组件（`path` 来自宿主 `directories` + 页面段，
或包根 `pages.config.json` 的覆盖，不在 `v-meta` 里），或把整个画布作为 Web Component 壳嵌入。
- **画面/流程/运行预览共用同一个 `ProjectWorkspace`**，不存在第二套 SVG 设计器或第二套运行渲染器。
- `PublishedPage` 运行发布快照时，`OPEN_SCREEN` 先向宿主后端解析唯一发布页，再按**已注册路由**跳转：
  只接受 `meta.pageComponent` 相同、路径末段等于目标页面标识的菜单；菜单前缀被管理员移动后仍能命中，
  不复制 `/scada/published/<code>` 拼接逻辑。未授权、未发布、歧义、无菜单都保留当前运行器并显示页内提示。

页面清单（`src/views/scada/`）：

| path | 说明 |
| --- | --- |
| `/scada/screen` | 画面工作台（默认画布；租户由顶栏切换器决定） |
| `/scada/text-to-3d` | 文字生成 3D（工艺 3D DSL + 基础几何） |

包内只有这两个菜单页（另有 `/scada/symbols`「共享图库」：带 `permission` 门控的图库页）。
曾经的 `/scada/project`「组态工作台」与画面工作台渲染同一个 `ProjectWorkspace`，属于重复入口，
已删除并由宿主路由 `/scada/project → /scada/screen` 保留旧链接（query 原样带走）。
流程、运行预览、脚本、图元工坊、接口库不再单独成页，它们都是
`ProjectWorkspace` 里的工具/页签，通过 `?tool=` / `?view=` 深链接进入（`tool=drawing|flows|workshop|variables|…`）。
`capabilities/` 只保留工作台真正调用的纯逻辑切片：`asset-filter`、`query-guide`、`report-table`、`security-scope`、`trend`。

大屏统一按普通画面创建、编辑和运行，不再提供独立编辑器或入口。旧 `tool=dashboards&dash=…` 链接回到画面工作台；存量 `DASHBOARD` 协议仅为历史资产导出与引用校验保留。

## 3. 数据与 SQL（图元必须落库）

图元、画面、变量、函数、脚本、流程、大屏、控制逻辑都在**同一张资产表**：

| 表 | 作用 |
| --- | --- |
| `iot_scada_asset` | `kind` 区分 `SYMBOL` / `SCREEN` / `DASHBOARD` / `VARIABLE` / `FUNCTION` / `SCRIPT` / `FLOW` / `CONTROL_LOGIC`；`content` 存 JSON，`revision` 做乐观锁，`deleted` 做归档 |
| `iot_scada_state` | 租户级修订与布局快照（每个租户一份，主键 `tenant_id`） |
| `iot_scada_asset_change` | 资产变更历史与恢复 |
| `iot_scada_variable_runtime` / `_history` | 变量运行读数与历史 |

迁移**只维护一份**，位于后端契约模块，不在前端包内复制 SQL：

```
studio/lib/biz/iot/iot-contracts/src/main/resources/db/migration/
  V20261011_230000__scada_project_assets.sql
  V20261015_090000__scada_symbol_asset.sql
studio/lib/biz/iot/iot-contracts/src/main/resources/db/migration-sqlite/
  （同版本 SQLite 方言）
```

图元读取/保存/归档/恢复/历史全部走后台接口，前端不把图元写进 localStorage：

画面加载优先复用 `read-drawing` 响应内的 `assets`，保持图纸与资产来自同一份快照，
避免 HTTP 宿主串行下载两次完整资产集；仅未返回该字段的宿主补取 `assets`。
空数组表示有效的空资产集，不触发补取。

```
GET  /iot/scada-asset/state
GET  /iot/scada-asset/runtime
PUT  /iot/scada-asset/resource
POST /iot/scada-asset/delete-resource
POST /iot/scada-asset/restore-resource
GET  /iot/scada-asset/archived
GET  /iot/scada-asset/changes
GET  /iot/scada-asset/changes/{changeId}
POST /iot/scada-asset/preview | /runtime | /bundle
```

端点里**不再有 `projectId`**：业务「项目」维度已整体退役，隔离只靠请求头 `tenant-id` / `visit-tenant-id`。

画面/流程的读写在 `src/api/scadaApi.ts`；文本转 3D 的智能体接口在 `src/views/scada/text-to-3d/generation.ts`（该功能切片与其页面同目录）。
所有请求统一经 `configureCanvasModule({ request })` 注入的客户端。

## 4. 插件机制

`canvas-kernel` 定义 `CanvasPlugin` / `SymbolPlugin`，`scada-ui` 只装配默认工业图元：

```ts
import { createCanvasModule } from '@zjarlin/scada-ui/module'
import type { CanvasPlugin } from '@zjarlin/canvas-kernel/plugin'

const myPlugin: CanvasPlugin = {
  id: 'my-industry',
  symbols: [{ code: 'custom_valve', category: '阀门', parts: [...], properties: [...] }],
  slots: { leftPanel: MyPanel }   // 可选：工具栏、左右面板、属性页
}

createCanvasModule({ request })
// 宿主把插件继续传给 IndustrialLibrary / ProjectDrawing：
// <IndustrialLibrary :plugins="[...base, myPlugin]" />
```

- 图元定义 `parts` 与运行态共用同一份 `SymbolParts.vue`；
- `properties/events` 由插件声明，属性面板与事件映射按注册表解析；
- 冲突符号 `fail fast`，不会静默覆盖；
- 页面控件（查询栏、表格、左树右表）本身就是插件：`src/plugins/page-widgets/`；
- 组合控件（设备面板、数据表格、启动条件、趋势/仪表/状态灯等 26 个图元）是纯模板图元：`src/plugins/composite-widgets/`；
- 基础控件（按钮、拨动开关、旋钮、指示灯、数值/趋势、报警徽标、确认弹窗、页签等 14 个图元）同样走纯模板：`src/plugins/control-widgets/`，与组合控件共用 `src/plugins/widget-kit.mjs`；
- 输入控件（文本框、下拉、单选复选、滑块、日期时间、标签、上传框、级联面板、树选择、穿梭框、评分、颜色、文件拖拽、验证码、富文本壳、公式、日期范围、带单位、数字键盘、IP 输入共 67 个：列出的 20 个基础录入之外另有 47 个扩展录入——紧凑、前后缀、清除、只读、禁用、错误、必填、帮助、字数限制、行内、占位符、多选与联想、选项卡、标签云、分段滑块、双端区间、半星、卡片勾选、月份/周/时间区间、日期时间、时长、数值区间、百分比、竖向步进等）走纯模板：`src/plugins/input-widgets/`；只画外观，真实输入与提交交给 `form-widgets` 的 `dynamic-form` 或宿主表单；
- 导航图元（侧边导航、顶部菜单、面包屑、树、步骤条、页签、分页、底部标签栏、下拉菜单、页面标题栏、图标导轨、快捷宫格、折叠菜单、锚点索引共 14 个）走纯模板：`src/plugins/nav-widgets/`；当前项只由序号参数决定，跳转与展开交给 `eventBindings` 或宿主路由；
- 按钮图元（图标按钮、图标文字按钮、成功/警告/幽灵/链接/圆形、急停、双态、分段、复选、加载、工具条、悬浮球、步进、下拉、复位、计数，电源、启停、带灯、双行、胶囊、文字、描边、分体、操作卡片、二次确认、禁用、图标按钮组、长按确认、返回、关闭，图标堆叠、上下步进、播放控制组、刷新、三态切换、虚线新增、保持、命令、双联切换、打印、导出、全屏、报警确认、递交共 47 个）走纯模板：`src/plugins/button-widgets/`；与 `control-widgets` 的基础三件套互补，只画外观，动作由宿主绑定；
- 指示灯图元（圆形/方形、带标签、三色塔灯、迷你塔灯、六路指示灯面板、闪烁、状态胶囊、阀位、运行停止牌、声光报警、分段光带、状态矩阵、圆点状态，以及环形灯、双色灯、三灯横排、状态标签、计数灯牌、门磁、信号强度、电量、步骤点灯、状态图例、风机运行灯、区域状态卡共 26 个）走纯模板：`src/plugins/indicator-widgets/`；灯态只由布尔/序号/百分比参数决定，闪烁与复位动作交给 `eventBindings` 或宿主；
- 开关·旋钮图元（拨动、方形、文字拨动、跷板、滑块、双联、旋钮、刻度旋钮、转换开关、钥匙开关、拨码开关、带灯开关、限位开关、竖向滑块，小型拨钮、三联开关、四档旋钮、带标签旋钮、急停按钮、按钮开关、脚踏开关、隔离开关、摇杆、百分比拨盘、横向跷板、横条带灯开关、八位拨码、档位滑块，以及带灯旋钮、点动按钮、钥匙选择开关、十档旋钮、提升手柄、断路器、鼓形控制器、四联拨钮、竖向档位滑块、百分比旋钮、钥匙复位急停、刀开关、十字摇杆、操作开关组共 42 个）走纯模板：`src/plugins/switch-widgets/`；通断/档位/开度/方向/拨码只由布尔、序号与百分比参数决定，断路器的合闸与跳闸是两个正交参数，点击拖动、旋钮选位、摇杆推动、急停拍下与钥匙复位、断路器重投与命令下发交给 `eventBindings` 或宿主；
- 仪表·数值图元（圆形指针表、半圆表、圆环进度、条形进度、分段进度、竖直液位、数值卡片、双值对比、累计计数器、状态数值、四联仪表、差值数值、阈值刻度条、数值趋势条共 14 个）走纯模板：`src/plugins/gauge-widgets/`；读数/档位/开度只由数值与布尔参数决定，真实取数与阈值判定交给宿主 `runtime.value` 或事件绑定；
- 趋势·图表图元（折线趋势、面积趋势、双序列趋势、柱状图、条形排行、堆叠柱、饼图、环形占比、玫瑰图、占比条、雷达图、散点图、热力格、时段甘特共 14 个）走纯模板：`src/plugins/chart-widgets/`；折线顶点、柱高、扇区颜色与雷达顶点都由数值参数实时求值，采样序列与时间刻度交给宿主 `runtime.value` 或事件绑定；
- 弹窗图元（确认弹窗、提示弹窗、表单弹窗、输入弹窗、步骤弹窗、右侧抽屉、左侧抽屉、气泡确认、轻提示、通知卡片、气泡提示、右键菜单、加载遮罩、浮动小窗共 14 个）走纯模板：`src/plugins/popup-widgets/`；显隐、提交与关闭动画交给 `eventBindings` 或宿主，遮罩的半透明靠 `rgba()` 值本身（属性白名单没有 `fill-opacity`）；
- 报警图元（报警提示条、报警铃、报警列表、报警表格、报警确认卡、报警等级灯柱、报警统计格、报警时段趋势、报警详情卡、报警弹窗、报警声音提示、报警搁置卡、报警联锁卡、报警时间线共 14 个）走纯模板：`src/plugins/alarm-widgets/`；等级点亮段数、趋势柱高与状态文案配色由参数求值，确认/静音/搁置/联锁下发交给宿主或 `eventBindings`；
- 运行态表单图元走 `runtime-page-layer`，不随画布缩放；设计态、组合图元或数据弹窗的 `ComponentLayer` 只要同层含表单，宿主就传 `renderer="dom"`，即使浏览器支持 `drawElementImage` / `requestPaint` / `updateElementGeometry` 也不把真实控件移入 canvas。

## 5. 在线写代码 / preview.js 的原理

图元模板编辑器 = `preview.js` 的落地版本，位置在 `src/graphics/symbol-editor/`：

1. Monaco 里写 Vue 模板语法的 SVG 子集（`<path>`、`<text>`、`<image>`、`v-if`、`v-for`、插值）；
2. `canvas-kernel/src/template/symbol-template.mjs` 手写解析/求值，**不使用 `@vue/compiler-*`、不使用 `eval`、不建 iframe**；
3. 表达式只允许白名单成员访问，阻止原型链与函数调用穿透；
4. 编译产物是图元 `parts`，编辑器用 `SymbolParts.vue` 实时预览；
5. 模板里的自由变量自动成为参数（`symbolTemplateVariables`），参数面板直接生成；
6. 保存时写入 `iot_scada_asset(kind='SYMBOL')` 的 `content.template = { source, parameters }`，JVM 侧 `ScadaAssetValidation` 再校验一次；
7. 颜色只接受调色板 token（`none/body/outline/muted/accent/accentDim/warm`），`#RRGGBB` 仅预览可用。

### HTML 图元（`symbol-editor/SymbolHtmlEditor.vue`）

同一个「编辑图元」工作台的 HTML 页签（与「模板」「SVG（AI）」并列，手工部件页签已移除）：直接写 HTML + CSS，图元工坊里存 `content.html = { source, parameters, script }`。

1. 新建图元默认空白，直接粘贴 HTML 即可；整段网页也可以：只保留 head 里的 `<style>` 与 `<body>` 内容，`html`/`body`/`:root` 会改写到图元根元素，`vh/vw` 折算成百分比，`<meta>`/`<title>` 等文档外壳不会落进片段（`htmlSymbolFragment`）。
   **整段网页带宽度型 `@media` 时**按 1440×900 桌面设计视口排版（`<div class="scada-html-page" data-scada-page="1440x900">`），再等比 contain 缩放居中到图元尺寸；`@media` 在清洗阶段按设计视口静态求值，`vh/vw` 折算成设计像素。否则 128px 的盒子会命中 `max-width:660px` 移动端分支，整页只剩左上角一块——这就是「设计态空白 / 点运行后裁切」的根因。判据只看宽度型 `@media`，不看 `vh/vw`，所以「内联 SVG 包一层 `<html><body>`」的伪文档不会被缩小。
2. 源码用 `{{ 表达式 }}` 取值，`value / state / label / quality / fillFraction` 由运行期直接注入，不生成参数；可写三元、比较、算术与白名单函数 `Abs/Round/Fixed/Int/Min/Max/Len/Upper/Lower/Trim/FormatTime`，其它自由变量自动成为参数，与模板模式共用同一份参数表控件；
3. 「取值脚本」页签一行一个 `name = 表达式`，按顺序执行、可引用前面的结果，结果直接用于 HTML 插值；脚本复用同一套白名单表达式（不执行任意 JS，也不执行 HTML 里的 `<script>`），资产存 `content.html.script`；
4. `canvas-kernel/src/template/html-symbol.mjs` 负责求值与白名单清洗：丢弃 `script/iframe/object/form/input/…`、`on*` 事件属性、`javascript:` 与远程 URL，拒绝 `@import` 和外链 `url()`；HTML 命名实体（`&nbsp;` 等）转成数字引用，否则 SVG/XML 解析失败、快照整张空白；
5. 编辑期用无脚本沙箱 iframe（`HtmlSymbolStage.vue`）所见即所得排版，避免图元的全局样式污染工作台；该预览与画布快照注入同一份 `htmlSymbolPageStyle()` 几何，两边量出来的是同一张纸；
6. 画布不引入第二套 DOM 叠层：把排版结果包成 `foreignObject` SVG 快照（`htmlSymbolDataUrl`），交给 Leafer `Image` 绘制，选择/拖拽/缩放/旋转/导出全部沿用现有图元路径；
   `DrawingCanvas.vue` 用离屏 `Image` 探测每个快照 URL（按 URL 缓存、多节点共享结果），`naturalWidth=0` 的坏图**退回实时沙箱 iframe**并 `console.warn`，不再静默变白；
   实时 iframe 也按 1440×900 设计视口真开框（`htmlSymbolLiveViewport` → `HtmlLiveLayer.vue` / `HtmlSymbolStage.vue` 外层 `translate+scale`），否则页面脚本里的 `matchMedia`/`innerWidth` 会判成手机、自己把 `viewBox` 裁成局部区域——这是「点运行后裁切」的第二层根因；
7. 取色走 CSS 变量 `--sym-body/outline/muted/accent/accent-dim/warm`，随主题与节点状态换色；
8. `template` 与 `html` 二选一，同时写会在共享校验与 JVM `validateSymbolHtml` 两处被拒绝。
9. 图元源码编辑器合并 HTML / SVG / Vue 并自动识别；源码、路径及取值脚本不设字符上限。Vue SFC 按需预编译并在现有隔离 iframe 执行，原始源码随资产保存；可静态导入 `vue` 与完整 `echarts` 浏览器运行时，后者只由实际使用它的图元按需加载。保存仍受单条资产 4 MiB 总字节边界约束。

脚本能力（在线编辑 + 沙箱试算）在工作台的「脚本」工具里，纯逻辑在 `src/runtime/script.mjs` 与
`src/runtime/html-script-engine.mjs`（与 `lib/biz/scada` 共用同一份解释器，无 DOM/网络），
保存走资产接口，真正的执行仍由 JVM `RUN_SCRIPT` 读取已保存脚本完成——前端不成为第二个执行引擎。

## 6. 验证

```bash
# 纯逻辑与模板/图元编辑器（在 studio 根执行）
node --test packages/biz/scada-ui/src/graphics/symbol-editor/*.test.mjs \
           packages/common/canvas-kernel/src/template/*.test.mjs

# 全量前端测试 + 类型 + 构建（在 ui 执行；npm 被别名为 bun 的机器要写 command npm）
cd ui && command npm run typecheck && command npm test && command npm run build
```

### 工作台集合导航

工作台移除左侧画面树，顶部「画面 / 图元工坊 / 接口库」切换各自的卡片矩阵。编辑画面时再次点击「画面」返回矩阵；新建、搜索、回收站与画面管理动作集中在矩阵页。旧工具深链接继续可用，未保存确认仍由工作台统一处理。三类集合复用 `@ui-kit/components/CardMatrix` 与 `ContentCard`，图元预览与画布保持同源。

画面矩阵直接读取已保存图纸生成 SVG 缩略图，复用画布导出与图元目录；每次返回矩阵读取最新资产。加载失败单卡显示重试，不影响其他画面；没有图形的空白画面展示空画布。插件使用其静态 parts，预览不启动运行事件或实时数据轮询。

### 业务数据与设备时序绑定

选中图元后点击「数据绑定」，使用居中弹窗配置，取消不修改图纸。
- 业务数据：沿用 Avue 的资源/字段中文元数据，选择资源、记录和字段；也可绑定列表或记录总数。
- 设备数据：保留最新值/变量/接口绑定，增加「设备历史时序」，按设备、点位和最近一小时/一天/一周选择，最多读取最近 100 个样本。
- 勾选「运行时点击图元」后，点击展示图元可在画布的 `ComponentLayer` 中打开数据弹窗，查看数值、列表或历史曲线与质量明细；关闭按钮和 Escape 关闭。沿用画布的原生 drawable canvas 能力探测与降级路径。

图纸只保存 `binding.source` 的资源编码、记录主键、字段或设备/点位与时间范围，不保存数据副本、地址或凭据。运行时复用宿主请求通道及服务端租户/权限检查；每轮相同请求去重，失败替换旧值。列表当前上限 100 条，总数不受该上限影响。新增两类来源只读，输入控件不能将它们作为写入目标。

验证由宿主 182 TeamCity 执行：`npm run test:data-binding`、`vue-tsc --noEmit -p scripts/data-binding/tsconfig.json`、`npm run verify:data-binding`。浏览器用接口契约夹具验证真实选择/点击、保存恢复、权限失败及画布弹窗，不等同于线上业务数据联调。

## 同画布 FBD 数据计算

组态图元负责显示，功能块使用 BaklavaJS 核心与引擎求值，共用现有画布。通过 FBD 分类添加节点和工具栏「数据连线」配置计算；运行态隐藏计算节点与数据线。协议、限制和验证入口见 [FBD 切片](src/graphics/fbd/README.md) 与 [Agent 指南](src/graphics/fbd/AGENTS.md)。
