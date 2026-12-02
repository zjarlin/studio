# 图元插件功能包（@zjarlin/scada-widgets）

画布上「可以拖进去的东西」的实现：仪表、指示灯、按钮、开关/旋钮、输入控件、导航、图表、弹窗、告警、
组合面板、页面控件与表单图元，一共 16 个 `*_PLUGIN` 清单，外加一张生产装配表 `SCADA_SYMBOL_PLUGINS`
和两个可选运行时（Vue 组件图元、ECharts 图元）。每个插件都是 canvas-kernel `CanvasPlugin` 协议的实现，
图纸里只存图元编码与参数，代码在宿主构建期打进产物。

为什么单独成包：`scada-editor`（编辑）、`scada-runtime`（运行/发布页）、`scada-symbols`（图元作者）都要
**同一批图元**。放在编辑器里，运行器就只能反向依赖编辑器；放在 kernel 里，kernel 就不再是「零业务认知」。
现在方向是单向的：`scada-widgets` 依赖 kernel 的目录与模板协议，谁要画图元就依赖它。

## 目录

| 目录 | 职责 |
| --- | --- |
| `frontend/plugins/gauge-widgets/` | 指针表、半圆表、圆环/条形/分段进度、液位、数值卡、计数器等 |
| `frontend/plugins/indicator-widgets/` | 单灯、方形、三色塔灯、六路面板、阀位指示等 |
| `frontend/plugins/button-widgets/` | 图标/状态/分段按钮、急停、步进、复位、二次确认、长按、锁存 |
| `frontend/plugins/switch-widgets/` | 拨动/方形/跷板/滑块/双联/旋钮/刻度旋钮/转换/钥匙/拨码开关 |
| `frontend/plugins/control-widgets/` | 小尺寸基础控件：按钮、开关、旋钮、指示灯、数值/趋势、页签 |
| `frontend/plugins/input-widgets/` | 文本框、下拉、单选复选、滑块、日期时间、级联、树选择、评分等 |
| `frontend/plugins/nav-widgets/` | 侧边导航、顶部菜单、面包屑、树、步骤条、页签、分页、标签栏 |
| `frontend/plugins/chart-widgets/` | 折线/面积/柱状/条形排行/堆叠/饼/环/玫瑰/占比条等 |
| `frontend/plugins/popup-widgets/` | 确认框、提示、表单弹窗、步骤弹窗、抽屉、气泡确认、通知卡 |
| `frontend/plugins/alarm-widgets/` | 报警铃、列表、表格、确认卡、等级灯柱、统计格、时段趋势 |
| `frontend/plugins/alarm-dashboard/` | 统计卡、告警信息表、设备排名、趋势柱图与整套组合看板 |
| `frontend/plugins/composite-widgets/` | 设备面板、数据表格、启动条件、事件时间轴等「一整块页面内容」 |
| `frontend/plugins/process-instruments/` | 生产插件样板：数值显示器 + 组件图元注册示例（`PROCESS_VALUE_COMPONENTS`） |
| `frontend/plugins/page-widgets/` | **唯一带 `.vue` 的一组**：分类树、筛选栏、查询栏、按钮、数据表格、资产表单、分栏/CRUD 布局。来源是自由标识（任何 `runtime_resource` 编码），见下节 |
| `frontend/plugins/form-widgets/` | 动态表单图元：资产里存 form-create 规则 JSON，值只活在运行态 formStore |
| `frontend/plugins/widget-kit.mjs` | 模板图元工具包：`property/text/color/number`、`rect/line/path/label/dot`、极坐标与弧形 |
| `frontend/plugins/widget-test-kit.mjs` | 图元测试夹具：`assertTextLayout`、`assertPaintResolved` |
| `frontend/graphics/symbol-components.mjs` | 组件图元注册表：`registerSymbolComponents` / `resolveSymbolComponent` / `listSymbolComponents` |
| `frontend/graphics/symbol-vue-runtime.mjs` | 图元里跑 Vue SFC 的运行时脚本（供隔离 iframe 使用） |
| `frontend/graphics/symbol-echarts-runtime.ts` | 图元里跑 ECharts 的运行时脚本 |
| `frontend/workspace/symbol-plugins.ts` | **生产装配清单** `SCADA_SYMBOL_PLUGINS`：16 个插件按顺序注册 |

`plugins/*/index.mjs` 导出 `*_PLUGIN` 与 `*_SYMBOLS`/`*_CODES`；新增插件必须在
`workspace/symbol-plugins.ts` 里 import 并加入数组，否则编辑器和发布页都看不到。

## 页面控件：来源是自由标识，不是固定下拉

`source` 是**文本输入**而不是 `select`。理由在内核那侧：`plugin/config.mjs` 对 `select`
做「值必须在 `options` 里」的校验，写成下拉就等于给「能当页面来源的资源」开了一份白名单 ——
加一个页面还得回来改平台。所以内置项只是提示：

| 来源 | 端点 |
| --- | --- |
| `product` / `device` | `iot-*` 专用端点（`isIotPageSource()` 判据） |
| **任何其它标识**（`system_post`、`system_tenant`……） | `runtime-crud/<code>/page` + `runtime-crud/<code>/metadata` |

标识不合法时 `shared/page-source.mjs` 的 `normalizePageSource()` 回落到默认，
不会静默打到错端点。

### 读走登记、写走业务端点（`writePath`）

`runtime-crud` 只会写「裸表」。`/system/user` 要算密码摘要、`/system/dept` 要维护
`leaf_flag`、`/system/tenant` 一次 `update` 连带六张表 —— 让 `runtime-crud` 再写一遍
就是第二条写路径。所以权限节点上有一个 `writePath` 属性（`kind: 'json'`）：

```jsonc
{ "create": "/system/post/create",
  "update": "/system/post/update",
  "remove": "/system/post/delete?id={id}" }
```

三个键都可留空，留空的仍走 `runtime-crud/<code>/{create,update,delete}`。只认站内
绝对路径，`{id}` 由行主键替换。形状校验在 `page-widgets.mjs` 的
`normalizeSourceWritePath()` —— 这里**不能** import `shared/page-source.mjs`：
本包的 `.mjs` 要给 sidecar 与桌面共用，跨包依赖会把它们拖进来。

典型的完整链路（登记 → 画布）：

```
runtime_resource 里一条登记
  ├─ option.column         → 表格列 / 表单字段 / 必填 / 只读 / 查询字段（画布不用手抄）
  ├─ option.writePath      → 写侧打哪个业务端点
  └─ permissions.read      → 读侧要有一个真实 REST 权限码，否则 403
```

### 表格列能力

`columns` 是 `list`，每项除 `key` / `label` / `width` / `emptyText` 外还有：

| 配置 | 作用 |
| --- | --- |
| `type: 'selection' \| 'expand'` | 功能列（多选、展开行）；`key` 仍必填，但 `columnKeyOf()` 会把它排除在行归一化取值之外 |
| `options` | 枚举列把机器值翻成人话（`{value, label}` 列表） |
| `sortable` | 排序**交后端**（`orderBy` / `orderDirection`，见 `resolveSortQuery`）；前端只排当前页会骗人 |
| `switchAction` + `switchOn` / `switchOff` | 内联开关列，声明动作名才渲染开关，否则按普通文本列 |
| `switchDisabledFrom` | 该字段为真时开关不可点（「已归档的行不许再改状态」这类单向规则写在列上） |

行内动作（`actions`）另有 `permission`（逗号分隔，任一命中即可，判定在渲染层的
`checkPermi`，配置层只存原文）与 `confirm`（二次确认文案）。


## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/canvas-kernel` | 源码直引 | 插件协议、模板渲染 `renderSymbolTemplate`、图元目录实体 |
| `vue` | `peerDependencies` | 组件图元与 `page-widgets` 的 `.vue` |
| `element-plus` `@element-plus/icons-vue` | `peerDependencies` | 页面控件与表单控件 |
| `@form-create/element-ui` | `peerDependencies` | 动态表单图元的规则渲染 |
| `echarts` | `peerDependencies` | 图表图元；`symbol-echarts-runtime` 只注册用到的图表与组件 |
| `leafer-ui` | `peerDependencies` | `process-instruments` 样板里直接用 Leafer 图元做示例 |
| `@zjarlin/ui-kit` | 仅在 page-widgets 里用 `@ui-kit/components` | 卡片/内容容器 |

方向：**只依赖 `canvas-kernel` 与公共 UI，不能依赖 `scada-editor` / `scada-symbols` / `scada-runtime`**。
当前 `scada-widgets` 源码里没有任何 `@scada-*` 别名。图元不认识编辑器命令、不认识资产接口。

## 边界

- 图元只声明 `parts`/`template`/`properties`，不写后端 URL、不读登录态：取数与动作都是「上抛请求」给宿主。
- 组件图元（Vue/ECharts）在资产里**只存组件键**，实现由宿主构建期注册；没注册的宿主自动退回静态 parts，
  不白屏、不报错。
- 不做编辑器：选择、拖拽、撤销、属性面板都在 `scada-editor`；本包只提供「长什么样、有哪些参数」。
- 不做图元作者：源码编辑器、模板编译、图元库列表在 `scada-symbols`。
- 不持有运行态：`data:value` 之类的参数由画布在运行态注入，图元本身无状态机。

## 验收

```bash
cd /path/to/<repo>
# 本机可直接跑的纯模型用例（无 @canvas-kernel 别名依赖的两个）
node --test studio/packages/biz/scada-widgets/tests/form-widgets.test.mjs \
           studio/packages/biz/scada-widgets/tests/page-filter-bar.test.mjs

# 其余 14 个 *.test.mjs 走 `@canvas-kernel/template` 别名，本机未装 studio 依赖会报
# Cannot find package '@canvas-kernel/template'；在 182 上由 ui/package.json 的
# test:*:model 脚本逐个跑（test:widget-contract:model 等）。
```

最近一次本地实测：整包 `# tests 216 / pass 216 / fail 0`，入口：

```bash
cd ui && node scripts/scada/run-tests.mjs '../studio/packages/biz/scada-widgets/tests/**/*.test.mjs'
```

全量类型检查与生产打包在 182 TeamCity 执行。
