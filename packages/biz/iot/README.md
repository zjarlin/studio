# IoT 页面包

产品与设备（单入口「左产品、右设备」）、插件/驱动、装配与运行、接入映射与 IoT 首页的唯一实现。
告警（配置/记录/接收人 + 实时通道）与规则（规则引擎 + 数据桥接）已是独立功能包：
`@zjarlin/iot-alert-ui`、`@zjarlin/iot-rule-ui`，装一条依赖即完整可用，本包不再包含它们的实现。
工单类页面（故障/维修/保养/巡检/抄表）已不在 studio 前端壳的装配范围：它们的页面文件
（`src/views/{Repair,Maintenance,Inspection,MeterReading}/`）仍留在本包、`v-meta` 也还在，
但**后端 `iot-workorder` 模块已于 2026-11-13 整体删除**（它只靠编译期生成器产出实体，
退役生成链后无法编译），线上这些地址 404 —— 本应用改走只读 Avue 资源
（见「边界与门禁」最后一条）。不要指望恢复 `studio/lib/biz/iot-workorder`。
这 13 个页面的菜单入口也已于 2026-11-13 全部退役（`v-meta` 加 `hidden` / `disabled` /
`button: false`，配套迁移 `V20261113_150000` 停抄表、`V20261113_180000` 停维修/保养/巡检），
侧栏里不再出现它们；表数据统一到「基础设施 → 数据管理」（`/infra/data`）看。

- 页面通过 [pages.ts](pages.ts) 注册，由应用壳和后端菜单 `component` 装配；
- 组件路径与后端菜单保持一致：`iot/...`（产品与设备唯一锚点是 `iot/assets/index`）；
- **一个功能一个切片**：`src/views/<切片>/` 内自带接口、表单、详情与纯函数，对外只暴露该切片的
  `public.ts`；跨切片直连内部文件会被门禁拦下；
- 包内引用统一走 `@iot/*` 别名（指向本包 `src`）；切片内部用相对路径，宿主只从 `public.ts` 取能力；
- 只被 IoT 使用的宿主件（`DetailWorkspacePanel`、`iotDriverHealth`）已随包下沉；资产树纯函数在 `views/iot/assets/asset-tree.mjs`，与本切片同处一处。

业务后端在 `studio/lib/biz/iot`，驱动 SPI 与协议实现在 `studio/lib/biz/iot/*`；前端不再维护第二套实现。

## 页面

`iot/` 下四个页面锚点带 `v-meta`，由后端菜单 `component` 装载（`pages.ts` 用
`import.meta.glob('./src/views/**/*.{vue,tsx}')` 收集，宿主不写第二份路由表）：

| 页面 | 组件路径（相对包根） | 路径（不写 `path` 时按文件位置推导） | 路由记录名（`defineOptions({ name })` 推导） |
| --- | --- | --- | --- |
| 产品与设备 | `src/views/iot/assets/index.vue` | `/iot/device` | `IotAssets` |
| 物联网概览 | `src/views/iot/home/index.vue` | `/iot/home` | `IoTHome` |
| 驱动插件 | `src/views/iot/plugin/index.vue` | `/iot/plugin` | `IoTPlugin` |
| 插件详情 | `src/views/iot/plugin/detail/index.vue` | `/iot/plugin/detail/:id` | `IoTPluginDetail`（`hidden: true`） |

四条都只写 `parentName: '物联网'`，`parent` / `path` 只在需要钉死存量 URL 的地方保留
（`home` 写 `parent: '/iot'`、`assets` 写 `path: '/iot/device'`）；四条里只有 `assets` 还带
`v-meta:id`（历史固定值，后端已存该行，不能换），其余三条的身份都由组件路径推导 —— 例如插件详情是
`@zjarlin/iot-ui:iot-plugin-detail`，路由记录名来自同文件 `defineOptions({ name: 'IoTPluginDetail' })`。
产品与设备的路径是 `/iot/device` 而不是
`/iot/assets`：锚点目录与菜单路径不同名是既有约定，改路径等于改所有收藏与外部链接。

包内还有一类**不带 `v-meta` 的页面**（Studio 生成后固化为源码，不再被生成器覆盖）：
`src/views/IotDeviceData/index.vue`（设备遥测数据，接口 `/iot/device-data/*`）与
`src/views/IotDriverBinding/index.vue`（连接配置，接口 `/iot/driver-binding/*`）。
它们不是菜单锚点、不在上表里，当前也没有菜单入口（菜单目录里找不到这两个 component，
页面只能按 component 直连）；**不要顺手给它们补 `v-meta`** —— page-catalog 会把
`v-meta` 采集进菜单声明，等于凭空多出两项菜单。

工单类页面 `src/views/{Repair,Maintenance,Inspection,MeterReading}/` 仍带 `v-meta`
（`/Repair/repair-task`、`/Maintenance/*`、`/inspection/*`、`/MeterReading/incoming`），
但它们需要的 `studio/lib/biz/iot-workorder` 后端**已经删除**（2026-11-13 退役生成链时整包移除），
`backend/src/main/resources/db/migration/V20261113_100000__runtime_maintenance_resources.sql`
的实测记录是「生产上这些地址全部 404」。这些页面现在是历史资产：新功能一律走
`runtime_resource` 只读 Avue 资源，不要再往这些 `v-meta` 页面上加逻辑。

这 13 个页面（`MeterReading/incoming` 一处 + `Repair` / `Maintenance` / `Inspection` 三组 12 处）
**已在菜单层全部退役**：每个页面 `v-meta` 追加 `hidden: true, disabled: true, button: false`
—— 三个缺一不可，只写 `hidden` 会留下「侧栏看不见、直链还能进」的半退役页面，
不写 `button: false` 会让下次同步把按钮权限重新声明回来。配套迁移：

- `V20261113_150000__retire_meter_reading_menu.sql`：目录「抄表管理」+ 页面 + 11 条按钮；
- `V20261113_180000__retire_repair_maintenance_inspection_menus.sql`：3 个目录
  （`/Repair`、`/Maintenance`、`/inspection`）+ 12 个页面（含 3 条 `visible=false` 的详情页）
  + 50 条按钮权限。

两份迁移都把 `status=0 / visible=false` 同时钉进 `system_menu_metadata` 的 `overrides`
（优先级高于声明默认值）：**只删数据库行没有用**，超管下一次登录触发
`/system/menu/metadata/sync` 时会按源码声明把行重新 upsert 回来（默认 `status=1 / visible=1`）；
目录行没有自己的 `v-meta`（由子页面 `parentName` 推导，默认恒为 1/true），只能靠 `overrides` 停。
SQLite 版在同名 `migration-sqlite/` 目录。恢复路径见
[`docs/features/avue-metadata-crud/`](../../../docs/features/avue-metadata-crud/README.md)。

## 目录结构

```
pages.ts                         页面入口（import.meta.glob('./src/views/**')）
preview.config.ts / preview-wrapper.vue / scripts/link-host-modules.mjs   单组件预览（见后文）
src/views/iot/assets/            产品与设备：页面锚点 + api/ + category/ + product/ + device/ + public.ts
src/views/iot/assembly/          装配工作台：页签面板 + 向导 + 物模型/连接/映射 + install.ts + public.ts
src/views/iot/ingestion/         协议接入字段编辑：Schema 表单 + 预览 + useIngestionConfiguration + public.ts
src/views/iot/plugin/            驱动插件列表与详情（api.ts / driver-api.ts / driver-health.ts）
src/views/iot/home/              物联网概览（api/statistics.ts）
src/views/iot/utils/constants.ts 注入 KEY
src/views/{Repair,Maintenance,Inspection,MeterReading}/   工单类页面（历史资产：后端 iot-workorder 已删除、菜单入口已退役，线上 404）
src/views/{IotDeviceData,IotDriverBinding}/               生成后固化的单表 CRUD 页
src/api/iot/{equipment,work-order}/                       工单/设备的基础接口
src/components/DetailWorkspacePanel/                      详情页签注册表（宿主装一次）
src/features/device-category/                             设备分类模型与固定分类 composable
```

- 有公开入口的只有三个切片：`assets/`、`assembly/`、`ingestion/` 各有 `public.ts`；
  `home/` 与 `plugin/` 只有页面锚点（详情页由菜单或直链进入），`utils/` 只有注入 KEY 常量。
- `src/api/` 与 `src/features/` 是**包内共享**的基础设施（工单/设备接口、分类模型），
  只服务工单类页面与 `device-category`；`views/iot/assets/api/` 里那份才是产品与设备自己的接口。
- `components/DetailWorkspacePanel/registry.ts` 是唯一注册表：生成器的 `CUSTOM_PANEL` 页签
  按 `componentKey` 查找，未注册就显示明确错误，元数据不能指定任意源码路径。

## 边界与门禁

- 宿主只从各切片的 `public.ts` 取能力：`views/iot/assets/public.ts`（`IotAssets`、
  `CategoryManager`、`ProductDetail`、`DeviceDetail` 与四个 `*Api` 命名空间）、
  `views/iot/assembly/public.ts`（`installAssemblyPanels()`、`ComponentLibraryDrawer`、文案包）、
  `views/iot/ingestion/public.ts`（`ProtocolIngestionPanel`、文案包）。
- 跨切片直连内部文件、包内出现「只服务单个切片却放在 `src/api` / `src/features` 的平行目录」、
  依赖没写进 `peerDependencies`、相对路径搬家后没改 —— 都由门禁判定，
  在仓库根跑 `node studio/scripts/feature-package-check/cli.mjs`（非 0 即断构建）。
  旧文档里的 `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在，那条命令现在只会
  `MODULE_NOT_FOUND`。
- 依赖只用别名：`@iot` 指向本包 `src`（`ui/vite.config.ts`、`ui/tsconfig.json`），
  前缀相同的 `@iot-alert` / `@iot-rule` 必须排在 `@iot` 之前，否则 `@iot-alert/...` 会被 `@iot` 吃掉。
  包清单只有 `peerDependencies`（含 `ag-grid-community` / `ag-grid-vue3` 固定 `32.3.9`），
  不自带 `node_modules`。
- **告警/规则的边界**：本包不 import `@iot-alert/*`、`@iot-rule/*`，也不再提供告警或规则页面；
  `ProductDetail` / `DeviceDetail` 的页签只来自本包的装配切片，告警与规则各自独立演进。
  实时告警提醒是告警包的事（`AlarmNotificationHost` 挂在宿主 `Layout`），IoT 页面不重复挂一份。
- 工单类页面在本应用**永久不可用**：`studio/lib/biz/iot-workorder` 已随生成链退役整包删除，
  这些地址线上 404；本应用改为 `runtime_resource` 只读 Avue 资源
  （`backend/src/main/resources/db/migration/V20261113_100000__runtime_maintenance_resources.sql`
  登记 6 条只读资源：`iot_malfunction`、`iot_work_order`、`iot_maintenance_plan`、
  `iot_maintenance_task`、`iot_repair_task`、`iot_patrol_task`）。
  读这两类页面时先看 `backend/module.yaml` 有没有对应模块，不要先怀疑前端路由。

## 接口

后端路径前缀 `/iot`（管理端 `apiBase` 之后），一线实现分散在
`studio/lib/biz/iot/{iot-device,iot-rule,iot-alarm,...}` 与各 `impl-iot-*` 协议模块。

| 前端文件 | 接口 |
| --- | --- |
| `views/iot/assets/api/product.ts` | `/iot/product/{page,get,simple-list,list-by-condition,create,upsert,update,delete,delete-list}` |
| `views/iot/assets/api/device.ts` | `/iot/device/{page,get,simple-list,list-by-condition,create,upsert,update,delete,delete-list}` |
| `views/iot/assets/api/{product,device}-category.ts` | `/iot/{product,device}-category/{page,get,simple-list,list-by-condition,create,upsert,update,delete,delete-list,tree,move,change-parent}` |
| `views/iot/home/api/statistics.ts` | `GET /iot/statistics/get-summary`、`GET /iot/statistics/get-log-summary` |
| `views/iot/plugin/api.ts` | `/iot/plugin-config/{page,get,create,update,delete,update-status,reload,enable-uploaded,upload-files,artifact-list}` |
| `views/iot/plugin/driver-api.ts` | `/iot/driver/{list,capability-list,capability-group-list,rest-endpoint-list,test,match}` |
| `views/iot/assembly/*` | 按对象聚合 `/iot/{product,device}/assembly`（`useAssembly.ts` 的 `prefix`）、`/iot/component`、`/iot/component/models`、`/iot/component/protocols` |
| `views/iot/ingestion/useIngestionConfiguration.ts` | 读 `GET /iot/driver/capabilities`、`/iot/thing-model/page`、`/iot/driver-binding/page`、`/iot/thing-binding/page`、`/iot/ingestion/{connection-schema,binding-schema}`；写 `/iot/driver-binding/{create,update,delete}` 与 `/iot/thing-binding/{create,update,delete}`（先删映射再删连接） |
| `src/api/iot/equipment/*` | `/iot/device-category/*`（含 `breadcrumb` / `tree-list` / `getDeviCecategoryList`）、`/iot/device-command/{getByDeviceId,sendCommand}`、`/iot/device-data/getByDeviceId`、`/iot/device-event/getByDeviceId`、`/iot/home/statusCount` |
| `src/api/iot/work-order/*` | `/iot/{patrol-plan,patrol-point,patrol-route,patrol-task,work-order}/*`、`/iot-repair-task/*`（**后端未装配**） |
| `views/IotDeviceData/IotDeviceDataApi.ts` | `/iot/device-data/{page,get,list-by-condition}` |
| `views/IotDriverBinding/IotDriverBindingApi.ts` | `/iot/driver-binding/{page,get,simple-list,list-by-condition}` |

装配与接入的协议/驱动目录一律来自运行时接口，不读协议数据库字典，也不在包内维护第二份驱动清单。

## 验证

```bash
# 纯函数单测（装配切片：连接校验、实例作用域、物模型迁移）
cd studio/packages/biz/iot && node --test \
  src/views/iot/assembly/connection/connectionValidation.test.mjs \
  src/views/iot/assembly/access/instanceScope.test.mjs \
  src/views/iot/assembly/thing-model/modelTransfer.test.mjs

# 类型（宿主侧，含页面包）
cd ui && npm run typecheck

# 功能包门禁（仓库根）：包清单契约 / 半成品包 / 依赖声明 / 平行目录 / 跨切片 / 悬空引用
node studio/scripts/feature-package-check/cli.mjs
```

本机只编辑与轻量检查，**不构建、不安装**；界面验收在 182 流水线部署后做：
产品与设备能建产品/设备并维护分类树、设备详情能进「模型/组件/接入/动作/事件/实时数据/采集历史」
七个页签、驱动插件能上传与重载、物联网概览数字与后端 `get-summary` 一致。

## 行内操作约定

- 行内只常驻「编辑」「删除」两个基础动作（产品行给图标按钮，设备行给文本按钮），不得折叠进「更多」下拉。
- 物模型、连接、点位、试读（实时数据）都在「编辑」工作台里作为页签，行上不再给第二份入口；产品树的右键菜单与「⋯」按钮已整体移除，同一动作只在一个地方可点。
- 主次靠样式区分：危险动作 `type="danger"`，次级动作降透明度或缩小尺寸，不做「默认透明、悬停才出现」的隐形点击区。
- 操作列宽度按按钮实宽估足，不靠省略号或换行硬塞。

## 分类维护归属

- 产品分类与设备分类是同一件事（按名字分组的一棵可拖拽的树），实现只有一份： `views/iot/assets/category/CategoryManager.vue`（树 + 行内编辑/删除 + 批量删除 + 拖拽换父级）与 `views/iot/assets/category/CategoryForm.vue`（新增/修改 + 上级分类）。
- 两者的差异收在 `views/iot/assets/category/category-source.ts` 的 `CategorySource` 描述里：接口前缀、文案、以及产品分类独有的排序值（设备分类的元数据 `sortProperty` 为空）。
- 分类维护不再有独立页面/路由：`AssetsWorkspace` 的抽屉里按 `kind` 复用同一个 `CategoryManager`（产品树筛选旁的图标按钮是唯一入口）；不得再长出第二套页面、表单或详情实现。
- 行级动作与产品树一致：编辑、删除是常驻可见的图标按钮，不折叠进「更多」。

## 分类筛选约定

- 产品分类与设备分类是同一个控件：`@ui-kit/components/TreeCascader`（`studio/packages/common/ui-kit/src/components/TreeCascader`），
  两栏只换数据源与筛选归属，不得各写一份级联器；组态筛选栏图元 `page-filter-bar` 用的是同一个控件。
- 分类是树，必须用级联选择器逐级展开，不用「缩进标签」的普通下拉：后者分不清「远程IO / DI」和「DI」。
- 选中后回显完整路径（`showAllLevels` + `/` 分隔的面包屑），筛选条件与回显是同一条路径。
- `checkStrictly: true`：父分类本身可选（筛整支），`emitPath: false`：只取末级编号做筛选值。
- 「管理分类」是同一行的图标按钮（`aria-label` 说明是产品还是设备），不另起一行，也不在控件内重复给入口。

## 本地单组件预览（Preview.js）

本包只声明 `peerDependencies`、不装 `node_modules`，而 Preview.js 判定「工程根」用的是
**离 .vue 最近的 package.json**（就是本包），并在**读取 `preview.config.ts` 之前**用
`require.resolve('vue', { paths: [根] })` 判断是否 Vue 3。所以缺了宿主依赖时它只会说
`No compatible workspace detected`，改配置也救不回来。三件东西一起提供才能预览：

| 文件 | 作用 |
|---|---|
| `scripts/link-host-modules.mjs` | 把 `ui/node_modules` 逐条软链进本包 `node_modules`（不安装、不写 lockfile） |
| `preview.config.ts` | 补齐宿主的 alias / AutoImport / UnoCSS / dedupe / `fs.allow` |
| `preview-wrapper.vue` | 补 `main.ts` 里只做一次的事：Element Plus、i18n、全局组件、路由、`@ui-kit` 宿主端口 |

使用步骤：

```bash
# 1) 首次或 ui/node_modules 有增减后跑一次（幂等）
node studio/packages/biz/iot/scripts/link-host-modules.mjs
# 2) VS Code 里打开目标 .vue，点 __PREVIEW__ CodeLens，或右键「Preview.js: Preview」
```

注意事项：

- 软链形态的 `node_modules` 靠 `studio/.gitignore` 的 `**/node_modules`（**不带尾斜杠**）忽略；
  写成 `**/node_modules/` 匹配不到软链，`git status` 会冒出一条 `?? packages/biz/iot/node_modules`。
- **不要**把整个 `ui/node_modules` 软链过来：`ui/node_modules/@zjarlin/iot-ui` 指回本包，
  会形成软链环，Preview.js 的文件观察器报 `ELOOP: too many symbolic links`。
  脚本对每个条目先 `realpathSync` 解一层，解不开的（宿主里本身是坏自指软链）跳过并告警。
- 预览没有后端：`preview-wrapper.vue` 注入的请求实现统一返回空分页，页面显示「暂无数据」属正常。
- Preview.js 面板自身的 monaco 编辑器会报 `Failed to parse URL from /monaco-editor/min/...`，
  那是扩展 Pro 客户端（外层 shell 页）的噪声，与被预览页面无关。
- 预览不执行宿主构建插件，所以 `v-hasPermi` / `v-hasRole` 不会降级成 `v-if`（wrapper 里给了空实现），
  权限相关页面在预览里显示的是「全放行」效果。
