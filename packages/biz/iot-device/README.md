# 产品与设备功能包（@zjarlin/iot-device-ui）

本包是唯一的产品与设备功能包，同时提供产品、设备、分类和采集契约。接口、模型、服务 token 只在 `shared/`；HTTP 传输契约复用 `@zjarlin/ui-kit/shared/http` 的 `RequestClient`，不在包内镜像；Cordis、HTTP、gRPC、PLC 实现在 `backend/`；Vue 页面直接注入 `shared/` 定义的服务，不能直接 import `backend/`。

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-device-ui": "file:../studio/packages/biz/iot-device"`，
「物联网 → 产品与设备」（左产品树、右设备列表，含分类维护与详情工作台）就完整可用，
不需要再引用包内任何深层文件。

包名是 `@zjarlin/iot-device-ui`，目录是 `packages/biz/iot-device`；页面 `component`
（`iot/assets/index`）与 URL 保持不变，包名变化只影响宿主依赖和元数据包身份。

## 采集边界

`shared/index.ts` 定义 `IotDeviceService`、产品/设备/分类模型、`PointRef`、
`PlcSample` 和服务 token。宿主实现通过 `@Single(token)` 注册，Vue 页面使用
`injectService(token)` 解析；前端不引入 `@deepseek-ai/cordis`、`@ui-kit/http` 或任何
`backend/*`。

`backend/local.ts`、`backend/remote.ts`、`backend/provider.ts` 是实现入口。宿主在后端装配
实现，再由宿主统一装载 Inversify/Cordis DI 与 Vue 桥接插件。业务服务不逐个调用
`app.provide()`。

`backend/di.ts` 是本包唯一的注解 provider 入口，由宿主依赖发现器显式导入；它不是源码扫描，也不需要为每个服务额外写空 Cordis 插件。`cordis-ext` 会统一 `getAll` 遍历注解 provider，再按 shared token 的服务名调用 `ctx.provide`。

前端只保留这条 DI 边界；实现可以是本地 PLC、宿主 HTTP 服务、gRPC 客户端，或宿主自己构造
的 `AcquisitionService`。

**本包只剩一个功能、一个切片、一个页面**。原来同包的其它功能都已各自成包，
装不装是明确的决定：

| 功能 | 现归属 |
| --- | --- |
| 设备遥测数据 | `@zjarlin/iot-data-ui`（`IotDeviceData/index`，无菜单锚点，只打 `/iot/device-data` 三个读接口） |
| 物联网概览 | `@zjarlin/iot-overview-ui`（`iot/home/index`，自带按需 echarts） |
| 装配工作台 / 协议接入 | `@zjarlin/iot-assembly-ui`（无菜单页面，只有详情页签 SPI） |
| 驱动插件 / 连接配置 | `@zjarlin/iot-driver-ui`（`iot/plugin/index`、`iot/plugin/detail/index`） |
| 告警配置 / 记录 / 接收人 | `@zjarlin/iot-alert-ui` |
| 规则引擎 / 数据桥接 | `@zjarlin/iot-rule-ui` |
| 维修 / 保养 / 巡检 / 抄表 | `@zjarlin/iot-workorder-ui`（历史资产，后端与菜单均已退役） |

装配能力仍**从 `iot-assembly` 取**：设备详情的七个页签（模型/组件/接入/动作/事件/实时数据/采集历史）
与产品详情的两个页签（模型/组件）都由 `@iot-assembly` 的 `installAssemblyPanels()` 注册，
本包只负责按 `panel-key` 把它们挂进详情工作台。

## 页面

一个切片、一个页面，带 `v-meta`（后端菜单 `component` 装载），
`pages.ts` 用 `import.meta.glob('./frontend/views/**/*.{vue,tsx}')` 收集，宿主不写第二份路由表：

| 页面 | 组件路径（相对包根） | 路径 | 路由记录名（`defineOptions({ name })`） |
| --- | --- | --- | --- |
| 产品与设备 | `frontend/views/iot/assets/index.vue` | `/iot/device`（包配置覆盖） | `IotAssets` |

- 唯一一条 `v-meta` 是 `parentName: '物联网'` + `name: '产品与设备'`，另外带一个
  `v-meta:id="'assets'"`。**这个 id 是历史固定值**：后端 `system_menu` 已存该行
  （身份 `@zjarlin/iot-device-ui:assets`），换成「按组件路径推导」会让菜单多出一条新行、旧行失联。
- 路径**不在页面里写**：`iot/assets/index` 在包根 `pages.config.json` 里覆盖成 `/iot/device`
  （`{"pages":{"iot/assets/index":{"path":"/iot/device"}}}`）。不是 `/iot/assets` 是既有约定，
  改路径等于改所有收藏与外部链接。目录 URL 由宿主 `ui/pages.config.json` 的
  `directories`（`物联网 → /iot`）钉住，机制见
  `studio/packages/common/permission-meta/frontend/catalog/page-settings.ts`
  （优先级：`v-meta` 显式值 > 包配置 > 推导）。
- 路由名来自同文件的 `defineOptions({ name: 'IotAssets' })`。`DeviceWorkspace.vue` 里也写了
  同名 `defineOptions`，那是内部编排容器，不产生第二条路由记录。
- 「设备遥测数据」已不在本包：它是 `@zjarlin/iot-data-ui` 的页面
  （`IotDeviceData/index`，无 `v-meta`、无菜单入口，只打 `/iot/device-data` 三个读接口），
  与本包零共享代码。详见该包 README。

## 目录结构

```
pages.ts                              页面入口（glob 收集，见上）
pages.config.json                     页面覆盖：iot/assets/index → /iot/device
preview.config.ts / preview-wrapper.vue / link-host-modules.mjs   单组件预览（见后文）
shared/index.ts                       产品/设备/分类模型、服务接口与采集契约（传输契约取 ui-kit）
backend/                              Cordis、HTTP/gRPC、PLC 实现
frontend/views/iot/assets/                 产品与设备切片
  index.vue                           页面锚点（v-meta：物联网 / 产品与设备 + id 'assets'）
  DeviceWorkspace.vue                 左产品树 + 右设备列表的编排容器（分类抽屉、组件库入口、详情弹窗）
  public.ts                           SPI：IotAssets / CategoryManager / ProductDetail / DeviceDetail
  category/                           CategoryManager + CategoryForm + category-source（产品/设备同一份实现）
  product/                            ProductDetail（全屏详情工作台）+ ProductForm
  device/                             DeviceDetail（七页签）+ DeviceForm
  asset-tree.mjs / .d.mts             资产树纯函数：toRows / categoryIdsOf / productTree / deviceQuery / deviceStatusTag…
  detail-workspace.css                详情工作台双滚动条修复（模块级样式，弹窗在组件作用域外）
  README.md                           切片实现说明
```

- `frontend/views/` 下只有一个切片目录 `iot/assets/`，公开入口只有 `assets/public.ts`。
- `public.ts` 的导出面只有四个组件：`IotAssets`、`CategoryManager`、`ProductDetail`、`DeviceDetail`。
  产品、设备和分类接口统一从 `shared/IotDeviceService` 注入，不在 `frontend/` 保留第二套 API。
  宿主此刻只用到一处：`ui/src/main.ts` 从 `@iot-device/views/iot/assets/public` 取 `CategoryManager`，
  注入组态画布的筛选栏图元（`workspace.categoryManager`）。`DeviceWorkspace` 打开分类抽屉、
  产品/设备详情时用的是切片内部的相对路径，不经别名。
- 分类维护不放独立页面/路由：`DeviceWorkspace` 的抽屉按 `kind` 复用同一个 `CategoryManager`。
- `asset-tree.mjs` 是纯函数模块（无 import、无副作用），但**当前没有测试文件**；
  想单测先补 `asset-tree.test.mjs`，再写进「验证」一节，不要凭空引用不存在的脚本。

## 边界与门禁

- 宿主与其它切片只能从 `views/iot/assets/public` 取能力；不得直引
  `category/CategoryManager.vue`、`product/ProductDetail.vue` 这类内部文件
  （门禁第 5 条判跨切片/跨包直连）。
- **唯一的跨包引用点**：`DeviceWorkspace.vue` 里
  `import { ComponentLibraryDrawer } from '@iot-assembly/views/iot/assembly/public'`
  （产品栏上方的「组件库」图标）。走的是对方切片公开入口，方向固定为 `iot → iot-assembly`，
  反向不允许（会成环）。本包 `peerDependencies` 里的
  `"@zjarlin/iot-assembly-ui": "workspace:*"` 就是为它声明的：宿主 `ui/package.json` 必须
  同时把 `@zjarlin/iot-assembly-ui` 写成 `file:` 依赖，否则 `discoverPagePackages` 看不到那个包，
  详情页签不会注册（别名指向 studio 源码，构建期不会报错，只会在运行期显示「未注册详情面板」—— 静默失败）。
- 依赖只声明 `peerDependencies`（`vue ^3.5`、`element-plus ^2.9`、`@zjarlin/iot-assembly-ui`、
  `@zjarlin/ui-kit`），不自带 `node_modules`。AG Grid 之类只被装配切片用，不在本包清单里。
- 宿主别名 `@iot-device` 指向本包 `frontend`（`ui/vite.config.ts`、`ui/tsconfig.json`、`studio/tsconfig.json`
  三份都写了）。同前缀的 `@iot-alert` / `@iot-rule` / `@iot-assembly` / `@iot-overview` /
  `@iot-driver` / `@iot-workorder` 必须全部排在 `@iot-device` 之前：字符串前缀相同时短的那条会把
  `@iot-assembly/...` 吃成 `@iot-device` 下的子路径。
- 门禁在仓库根跑一次：`node studio/scripts/feature-package-check/cli.mjs`，九条判定的口径见
  `studio/scripts/feature-package-check/README.md`（1 包清单契约、2 半成品包、3 依赖声明、
  4 平行目录、5 跨切片/跨包直连、6 悬空引用、7 宿主菜单可达、8 宿主依赖可解析、
  9 页面锚点与目录登记）。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在，不要照着翻。
- 第 9 条现在判两件事，本包都满足（最近一次实测 `EXIT=0`）：
  **A 锚点只写名字** —— `index.vue` 的 `v-meta` 只有 `parentName` + `name`（另加身份用的
  `v-meta:id="'assets'"`），`path` 在包根 `pages.config.json`；写了 `parent` / `path` /
  `hidden` / `disabled` / `button` 等页面字段，A 半直接报错并指路包配置。
  **B 共享目录登记** —— `物联网` 由 `iot-device`、`iot-alert`、`iot-driver`、`iot-overview`、
  `iot-rule` 五个包供页面，宿主 `ui/pages.config.json` 的 `directories` 已写 `物联网: '/iot'`。
  **不要再往 `.vue` 里补 `parent`**：目录 URL 现在只由宿主目录表保证，页面不再参与。

## 接口

后端路径前缀 `/iot`（管理端 `apiBase` 之后），实现在
`studio/lib/biz/iot/iot-device`（`routeKey` 见各 `*Controller.kt`），已在 `backend/module.yaml`
里通过 `//studio/lib/biz/iot` 装配。

| shared 服务方法 | 接口 |
| --- | --- |
| `IotDeviceService` 产品方法 | `/iot/product/{page,get?id,simple-list,list-by-condition,create,upsert,update,delete?id,delete-list}` |
| `IotDeviceService` 设备方法 | `/iot/device/{page,get?id,simple-list,list-by-condition,create,upsert,update,delete?id,delete-list}` |
| `IotDeviceService` 产品分类方法 | `/iot/product-category/{page,get?id,simple-list,list-by-condition,create,upsert,update,delete?id,delete-list,tree,move,change-parent}` |
| `IotDeviceService` 设备分类方法 | `/iot/device-category/{page,get?id,simple-list,list-by-condition,create,upsert,update,delete?id,delete-list,tree,move,change-parent}` |

HTTP 路由只定义在 `backend/http-service.ts`。宿主的 `cordisPlugins()` 会自动加载本包导出的 `./di`，
再由 `InversifyBridge` 收集 `@Single(IOT_DEVICE_SERVICE_TOKEN)` 实现并转成 Cordis 服务。
页面只注入共享 token；使用本地实现的宿主改为导入自己的注解入口，不同时导入 HTTP 入口。

- 详情页签的接口（模型/组件/接入/动作/事件/实时数据/采集历史）不在本包：它们由
  `@iot-assembly` 的 `installAssemblyPanels()` 注册（设备七页签、产品两页签），接口见该包 README。
  宿主没装 `iot-assembly` 或没调 `installAssemblyPanels()` 时，除「基本信息」外的页签显示「未注册详情面板」。
- `/iot/device-data` 的三个读接口不归本包：调用方在 `@zjarlin/iot-data-ui`
  （`shared/IotDeviceDataService`），Controller 仍是 `IotDeviceDataController`
  （`studio/lib/biz/iot/iot-device` 的 `generated/controller`），后端不动。
- 分类的 `tree` / `move` / `change-parent` 三个图操作接口只有分类维护抽屉会打；
  `move` 是拖拽换父级，`change-parent` 是表单里直接选上级。

## 行内操作约定

- 行内只常驻「编辑」「删除」两个基础动作（产品行给图标按钮，设备行给文本按钮），不得折叠进「更多」下拉。
- 物模型、连接、点位、试读（实时数据）都在「编辑」工作台里作为页签，行上不再给第二份入口；
  产品树的右键菜单与「⋯」按钮已整体移除，同一动作只在一个地方可点。
- 主次靠样式区分：危险动作 `type="danger"`，次级动作降透明度或缩小尺寸，不做「默认透明、悬停才出现」的隐形点击区。
- 操作列宽度按按钮实宽估足，不靠省略号或换行硬塞。
- 空态分两种：筛掉的和本来就没有的是两件事，前者给「清空筛选条件」，后者只说明原因并把动作留给头部唯一入口。

## 分类维护归属

- 产品分类与设备分类是同一件事（按名字分组的一棵可拖拽的树），实现只有一份：
  `views/iot/assets/category/CategoryManager.vue`（树 + 行内编辑/删除 + 批量删除 + 拖拽换父级）
  与 `views/iot/assets/category/CategoryForm.vue`（新增/修改 + 上级分类）。
- 两者的差异收在 `views/iot/assets/category/category-source.ts` 的 `CategorySource` 描述里：
  接口前缀、文案、以及产品分类独有的排序值（设备分类的元数据 `sortProperty` 为空）。
- 分类维护不再有独立页面/路由：`DeviceWorkspace` 的抽屉里按 `kind` 复用同一个 `CategoryManager`
  （筛选器旁的图标按钮是唯一入口，`aria-label` 区分产品/设备）；不得再长出第二套页面、表单或详情实现。
- 组态画布的筛选栏图元要「管理分类」时，宿主注入的是同一个 `CategoryManager`
  （`ui/src/main.ts` 的 `workspace.categoryManager`），不另写一份。

## 分类筛选约定

- 产品分类与设备分类是同一个控件：`@ui-kit/components/TreeCascader`
  （`studio/packages/common/ui-kit/frontend/components/TreeCascader`），两栏只换数据源与筛选归属，
  不得各写一份级联器；组态筛选栏图元 `page-filter-bar` 用的是同一个控件。
- 分类是树，必须用级联选择器逐级展开，不用「缩进标签」的普通下拉：后者分不清「远程IO / DI」和「DI」。
- 选中后回显完整路径（`showAllLevels` + `/` 分隔的面包屑），筛选条件与回显是同一条路径。
- `checkStrictly: true`：父分类本身可选（筛整支），`emitPath: false`：只取末级编号做筛选值。
- 「管理分类」是同一行的图标按钮，不另起一行，也不在控件内重复给入口。

## 本地单组件预览（Preview.js）

本包只声明 `peerDependencies`、不装 `node_modules`，而 Preview.js 判定「工程根」用的是
**离 .vue 最近的 package.json**（就是本包），并在**读取 `preview.config.ts` 之前**用
`require.resolve('vue', { paths: [根] })` 判断是否 Vue 3。所以缺了宿主依赖时它只会说
`No compatible workspace detected`，改配置也救不回来。三件东西一起提供才能预览：

| 文件 | 作用 |
|---|---|
| `link-host-modules.mjs` | 把 `ui/node_modules` 逐条软链进本包 `node_modules`（不安装、不写 lockfile） |
| `preview.config.ts` | 补齐宿主的 alias / AutoImport / UnoCSS / dedupe / `fs.allow` |
| `preview-wrapper.vue` | 补 `main.ts` 里只做一次的事：Element Plus、i18n、全局组件、路由、`@ui-kit` 宿主端口（含空字典/空分页请求） |

使用步骤：

```bash
# 1) 首次或 ui/node_modules 有增减后跑一次（幂等）
node studio/packages/biz/iot-device/link-host-modules.mjs
# 2) VS Code 里打开目标 .vue，点 __PREVIEW__ CodeLens，或右键「Preview.js: Preview」
```

注意事项：

- `preview.config.ts` 的 alias 与宿主同顺序带了 `@iot-assembly`（排在 `@iot-device` 之前），
  所以 `DeviceWorkspace.vue` 里那行 `@iot-assembly/views/iot/assembly/public` 能解析，
  组件库抽屉可以打开。但预览**不执行** `installAssemblyPanels()`，产品/设备详情的
  装配页签仍是「未注册详情面板」—— 要连页签一起预览，去 `biz/iot-assembly` 目录开预览。
- 软链形态的 `node_modules` 靠 `studio/.gitignore` 的 `**/node_modules`（**不带尾斜杠**）忽略；
  写成 `**/node_modules/` 匹配不到软链，`git status` 会冒出一条 `?? packages/biz/iot-device/node_modules`。
- **不要**把整个 `ui/node_modules` 软链过来：`ui/node_modules/@zjarlin/iot-device-ui` 指回本包，
  会形成软链环，Preview.js 的文件观察器报 `ELOOP: too many symbolic links`。
  脚本对每个条目先 `realpathSync` 解一层，解不开的（宿主里本身是坏自指软链）跳过并告警。
- 预览没有后端：`preview-wrapper.vue` 注入的请求实现统一返回空分页，页面显示「暂无数据」属正常。
- Preview.js 面板自身的 monaco 编辑器会报 `Failed to parse URL from /monaco-editor/min/...`，
  那是扩展 Pro 客户端（外层 shell 页）的噪声，与被预览页面无关。
- 页面已不写 `v-hasPermi`（本仓 2026-11-16 全部改成 `v-if="$hasPermi([...])"`），预览 wrapper 里给
  `$hasPermi` / `$hasRole` 和 `hasPermi` / `hasRole` 指令都是空实现（恒定放行），所以权限相关页面在预览里
  显示的是「全放行」效果。指令那两条只剩给外部复制进来的页面兜底。

## 验证

```bash
# 类型（宿主侧，含页面包）
cd ui && npm run typecheck

# 功能包门禁（仓库根）：最近一次实测 EXIT=0
node studio/scripts/feature-package-check/cli.mjs
```

182 上另跑（本地可跑静态门禁与类型检查；需要页面目录扫描与真实菜单的部分在 182）：

```bash
cd ui && npm run test:catalog   # 跑共享的 page-catalog 扫描器测试（permission-meta + 导航鉴权）
```

`test:catalog` 跑的是**扫描器本身**的用例（`studio/packages/common/permission-meta/test/page-catalog.test.ts`
与 `ui-kit` 的 `access.test.ts`），不是本包的锚点快照：它能证明「`v-meta` + 包配置」的解析规则没坏，
不能证明本包这两条页面的名字/路径没被人改过。要后者只能看 diff 与 182 上的实际菜单。

- 本包**没有 `*.test.mjs`**：纯函数只有 `views/iot/assets/asset-tree.mjs`，当前没有测试文件，
  所以「能单测」只是设计上的可能，不是现状。补测试后在这里写命令，不要凭空引用。
- `ui/scripts/verify-retired-route.mjs` 的夹具菜单里有 `iot/assets/index`，但它验的是
  **宿主兜底路由**（旧收藏进来不落 404 卡片，需要 `ui/dist`，在 182 跑），
  不是「产品与设备」这个页面本身。不要拿它的通过当本包的界面证据。
- 界面验收在 182 流水线部署后做：产品与设备能建产品/设备并维护分类树（新建、改名、拖拽换父级、
  批量删除）、设备详情能进七个页签、筛选命中 0 与「真的没有」两种空态给出不同提示、
  组件库抽屉能打开。（设备遥测数据的界面验收在 `@zjarlin/iot-data-ui`，不在本包。）
- 本包的 `frontend/views/**` 与 `backend/**` 都不在任何 tsconfig 的 include 内（`ui/tsconfig.json`
  只覆盖 `ui/src`，`studio/tsconfig.json` 明确 exclude 了 `packages/biz/iot-device`），所以
  `npm run typecheck` 不检查本包源码。改本包时先按 `docs/features/frontend-layering` 的约定自检，
  再把 `ui` 下的 `npm run typecheck` 当回归跑——它绿不代表本包通过了类型检查。
- 界面结论只能来自 182 上的部署产物，本包也没有浏览器端自动化脚本；不要在这里写成「已验收」。
  门禁（`feature-package-check`、`frontend-architecture-check`）是纯静态判定，不代替界面验收。
