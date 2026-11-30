# 产品与设备功能包（@zjarlin/iot-device-ui）

本包是唯一的产品与设备功能包，同时提供产品、设备、分类和采集契约。接口、模型、服务 token 只在 `shared/`；HTTP 传输契约复用 `@zjarlin/http/contract` 的 `RequestClient`，不在包内镜像；API 默认实现在 `shared/api.ts`（适配器本体 `shared/http-service.ts`），Cordis、gRPC、PLC 实现在 `backend/`；Vue 页面直接注入 `shared/` 定义的服务，不能直接 import `backend/`。

一个功能一个包、一个依赖一次性组装：宿主在 `ui/package.json` 加一条
`"@zjarlin/iot-device-ui": "file:../studio/packages/biz/iot-device"`，
「物联网 → 产品与设备」（左产品树、右设备列表，含分类维护与详情工作台）就完整可用，
不需要再引用包内任何深层文件。

包名是 `@zjarlin/iot-device-ui`，目录是 `packages/biz/iot-device`；页面 `component`
（`iot/assets/index`）与 URL 保持不变，包名变化只影响宿主依赖和元数据包身份。

## 采集边界

`shared/index.ts` 定义 `IotDeviceService`、产品/设备/分类模型、`PointRef`、
`PlcSample` 和服务 token。

**服务的生命周期归插件市场 Fiber，不归 `@Single`。** `frontend/cordis-plugin.ts` 的
`apply(ctx)` 里 `ctx.di.bindInstance(IOT_DEVICE_SERVICE_TOKEN, new HttpIotDeviceService(request))`：
装 = 绑、卸 = 解绑。`shared/api.ts` 已退化为「默认实现从哪来」的导出点，不再声明 provider ——
`@Single` 是启动期全局清单，与 Fiber 无关，用它注册会让「市场里卸载」只剩标签变化。

页面用 `useService(token, { reactive: true })` 判断「服务在不在」（返回 `ComputedRef`，随装卸重算）；
不带 `reactive` 的 `useService` 只在 `setup` 读一次，卸载后仍握着失效实例。前端不引入
`@deepseek-ai/cordis`、`@zjarlin/http` 或任何 `backend/*`。

`backend/local.ts`、`backend/remote.ts`、`backend/provider.ts` 是实现入口。宿主在后端装配
实现，再由宿主统一装载 Inversify/Cordis DI 与 Vue 桥接插件。业务服务不逐个调用
`app.provide()`。

`shared/api.ts` 是本包唯一的注解 provider 入口，由宿主依赖发现器显式导入；它不是源码扫描，也不需要为每个服务额外写空 Cordis 插件。`cordis-ext` 会统一 `getAll` 遍历注解 provider，再按 shared token 的服务名调用 `ctx.provide`。

前端只保留这条 DI 边界；实现可以是本地 PLC、宿主 HTTP 服务、gRPC 客户端，或宿主自己构造
的 `AcquisitionService`。

**本包只剩一个功能、一个切片、一个页面**。原来同包的其它功能都已各自成包，
装不装是明确的决定：

| 功能 | 现归属 |
| --- | --- |
| 设备遥测数据 | `@zjarlin/iot-data-ui`（`iot-device-data/index`，无菜单锚点，只打 `/iot/device-data` 三个读接口） |
| 物联网概览 | `@zjarlin/iot-overview-ui`（`iot/home/index`，自带按需 echarts） |
| 装配工作台 / 协议接入 | `@zjarlin/iot-assembly-ui`（无菜单页面，只有详情页签 SPI） |
| 驱动插件 / 连接配置 | `@zjarlin/iot-driver-ui`（`iot/plugin/index`、`iot/plugin/detail/index`） |
| 告警配置 / 记录 / 接收人 | `@zjarlin/iot-alert-ui` |
| 规则引擎 / 数据桥接 | `@zjarlin/iot-rule-ui` |
| 维修 / 保养 / 巡检 / 抄表 | `@zjarlin/iot-workorder-ui`（历史资产，后端与菜单均已退役） |

装配能力仍**由 `iot-assembly` 提供**，但本包不再 import 它：设备详情的七个页签
（模型/组件/接入/动作/事件/实时数据/采集历史）与产品详情的两个页签（模型/组件）
都由它的 `installAssemblyPanels()` 注册进 `DetailWorkspacePanel/registry`，本包用
`useWorkspacePanel('iot.assembly.<section>')` 读容器决定画不画。所以「装没装装配包」
是运行期事实，不是构建期常量。

## 页面

一个切片、一个页面，带 `v-meta`（后端菜单 `component` 装载），
`pages.ts` 用 `import.meta.glob('./frontend/views/**/*.{vue,tsx}')` 收集，宿主不写第二份路由表：

| 页面 | 组件路径（相对包根） | 路径 | 路由记录名（`defineOptions({ name })`） |
| --- | --- | --- | --- |
| 产品与设备 | `frontend/views/iot/assets/index.vue` | `/iot/device`（包配置覆盖） | `IotAssets` |

- 唯一一条 `v-meta` 是 `parentName: '物联网'` + `name: '产品与设备'`，另外带一个
  `v-meta:id="'assets'"`。**这个 id 是历史固定值**：后端 `system_menu` 已存该行
  （身份 `@zjarlin/iot-device-ui:assets`），换成「按组件路径推导」会让菜单多出一条新行、旧行失联。
- 路径**写在页面锚点上**：`path: '/iot/device'`。不是 `/iot/assets` 是既有约定，
  改路径等于改所有收藏与外部链接。目录 URL 也由本页钉住（`parent: '/iot'`）——
  「物联网」有 5 个包供页面，没人钉就退回拼音、旧目录行停用、目录授权一并失效。
  字段清单见 `studio/packages/common/infra-ui/permission-meta/frontend/catalog/meta-fields.ts`。
- 路由名来自同文件的 `defineOptions({ name: 'IotAssets' })`。`DeviceWorkspace.vue` 里也写了
  同名 `defineOptions`，那是内部编排容器，不产生第二条路由记录。
- 「设备遥测数据」已不在本包：它是 `@zjarlin/iot-data-ui` 的页面
  （`iot-device-data/index`，无 `v-meta`、无菜单入口，只打 `/iot/device-data` 三个读接口），
  与本包零共享代码。详见该包 README。

## 目录结构

```
pages.ts                              页面入口（glob 收集，见上）
frontend/cordis-plugin.ts             市场条目 iot/device-workspace（apply 里绑定服务，装=绑/卸=解绑）
preview.config.ts / PreviewWrapper.vue / link-host-modules.mjs   单组件预览（见后文）
shared/index.ts                       产品/设备/分类模型、服务接口与采集契约（传输契约取 ui-kit）
backend/                              HTTP/gRPC/PLC 实现与 `di.ts` 导出点（不再 `@Single` 绑定）
standalone/                           无后端消费入口：createIotDeviceWorkspace / 本地服务 / 存储适配器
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

## 产品/设备标识：前端派生、后端透传

`product_key` / `device_key` 在**前端**由名称派生（表单只读回显），在**后端**（本包，
旧协议写侧）则**原样透传** —— 两侧口径不同是有意的，理由见下。

- **前端**：标识由名称派生、表单只读。派生规则只有一份 ——
  `@zjarlin/ui-foundation/value/name-identifier` 的 `identifierFromName`（中文转拼音 +
  camelCase，`1号泵` → `_1HaoBeng`）。**别在本包再写一份 `toPinyinIdentifier` 或手写字符表**：
  两套规则会生成两个不同的标识，而标识落库后无法纠正。
- **后端（本包，`backend/service/grm-asset-write.ts`）**：两列都在 `PRODUCT_TEXT` /
  `DEVICE_TEXT` 里，`create` / `createMany` / `update` 一律**照 body 原样写** ——
  不派生、不 trim、不去重；显式 `null` 落 NULL，缺键则不动这一列。

**为什么后端不跟着派生**：本包后端现在是 JVM 旧协议的**翻译层**，判据是「同一请求两端
（JVM / TS）同结果」，而 JVM 的 `create` / `update` 拿什么写什么。后端自己派生会让
「接口直调」与「表单提交」两条路给出**两个不同的键**，而键一旦落库，采集绑定、告警规则、
组态点位就集体挂空且库里看不出线索。所以宿主 `AGENTS.md` 的「标识由名称派生」在
后端一侧写成**迁移期例外**；SCADA 资产那一族的「后端拒改」**没有**跟着变。

唯一性由库上的唯一索引兜底：`device_key` 是租户内唯一
（`uk_iot_device_device_key ON (tenant_id, device_key) WHERE device_key <> ''`），
撞了就是 409/500，**不再**悄悄改成 `_1HaoBeng2`。`tests/asset-key.test.ts` 六条守住
「两列都在白名单里 / 原样透传 / 不派生 / 显式 `null` 落 NULL」。

## 边界与门禁

- 宿主与其它切片只能从 `views/iot/assets/public` 取能力；不得直引
  `category/CategoryManager.vue`、`product/ProductDetail.vue` 这类内部文件
  （门禁第 5 条判跨切片/跨包直连）。
- **与装配包之间已经没有编译期引用**：组件库入口（按钮 + 抽屉 + 打开状态）整块搬到
  `iot-assembly` 的 `ComponentLibraryTool.vue`，由它注册进工作台工具栏，本包只查表渲染
  `<component :is="tool.component">`；七个装配页签同理走 `useWorkspacePanel`
  （两者读的都是容器里的 `WorkspaceToolContribution` / `WorkspacePanelContribution` 贡献点）。
  于是 `peerDependencies` 里那条 `"@zjarlin/iot-assembly-ui"` 已经删掉 —— 留着会把
  「本包装不装得上装配包」变成假的编译期约束，而真实关系是「装了就多两个东西，卸了就少两个」。
  宿主 `ui/package.json` 仍要把 `@zjarlin/iot-assembly-ui` 写成 `file:` 依赖才能让市场发现它，
  但那是宿主的选择，不是本包的前提。（`@iot-assembly` 这个别名在 `ui/vite.config.ts` 里仍要
  排在 `@iot-device` 之前，`iot-assembly` 自己的切片内部 import 才解析得到。）
- 依赖只声明 `peerDependencies`（`vue ^3.5`、`vue-i18n`、`vue-router`、`element-plus` /
  `@element-plus/icons-vue`、`@vueuse/core`、`pinyin-pro`、`@zjarlin/ui-kit`、
  `@zjarlin/cordis-ext`、`@zjarlin/plugin-market`），不自带 `node_modules`。
  AG Grid 之类只被装配切片用，不在本包清单里；`standalone/` 只引 `system-dict` 与
  `system-permission` 的 `shared` token 类型，不引入它们的运行时实现。
- 宿主别名 `@iot-device` 指向本包 `frontend`（`ui/vite.config.ts`、`ui/tsconfig.json`、`studio/tsconfig.json`
  三份都写了）。同前缀的 `@iot-alert` / `@iot-rule` / `@iot-assembly` / `@iot-overview` /
  `@iot-driver` 必须全部排在 `@iot-device` 之前：字符串前缀相同时短的那条会把
  `@iot-assembly/...` 吃成 `@iot-device` 下的子路径。（`@iot-workorder` 已随该包退役，
  只在历史配置里出现过，不要再加回来。）
- 门禁在仓库根跑一次：`node studio/scripts/feature-package-check/cli.mjs`，九条判定的口径见
  `studio/scripts/feature-package-check/README.md`（1 包清单契约、2 半成品包、3 依赖声明、
  4 平行目录、5 跨切片/跨包直连、6 悬空引用、7 宿主菜单可达、8 宿主依赖可解析、
  9 页面锚点与目录登记）。旧文档里的
  `node scripts/shell-thin/reach.mjs --feature-packages` 已不存在，不要照着翻。
- 第 9 条判两件事，本包都满足（最近一次实测 `EXIT=0`）：
  **A 字段必须在注册表里** —— `index.vue` 的 `v-meta` 用了 `parentName` / `parent` / `name` /
  `path` / `v-meta:id`，全部登记过；拼错的键（`mobilScreen`）会在这里红。
  **B 共享目录必须有人钉 URL** —— `物联网` 由 `iot-device`、`iot-alert`、`iot-driver`、
  `iot-overview`、`iot-rule` 五个包供页面，由本包的 `iot/assets/index.vue` 里
  `parent: '/iot'` 钉住。**这个 `parent` 不要删**：删了门禁会报「目录『物联网』没人钉 URL」。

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

HTTP 路由只定义在 `backend/http-service.ts`。宿主的 `cordisPlugins()` 发现本包的
`./cordis-plugin` 入口并登记成市场条目（id `iot/device-workspace`，`defaultEnabled: true`）：

- **装上** → `apply()` 把 `HttpIotDeviceService` 绑进容器，页面取数开始走 `/admin-api/iot/*`；
- **卸掉** → Fiber 释放，绑定随之解绑，页面改口供为「未启用」（不画「还没有产品」那种假空态）。

`./di` 仍在，但它只导出实现类，不产生绑定：给「不跑市场、装完不卸」的宿主直接用。

- 详情页签的接口（模型/组件/接入/动作/事件/实时数据/采集历史）不在本包：它们由
  `@iot-assembly` 的 `installAssemblyPanels()` 注册（设备七页签、产品两页签），接口见该包 README。
  没装该包（或市场里把它卸掉）时这些页签**不渲染** —— 不是显示「未注册详情面板」：那句话是
  「有人想要这个页签但没注册」的信号，而这里的实情是「这个功能没装」，两者给的下一步不同。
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

- 产品分类与设备分类是同一个控件：`@ui-kit/components/tree-cascader`
  （`studio/packages/common/ui-kit/frontend/components/tree-cascader`），两栏只换数据源与筛选归属，
  不得各写一份级联器；组态筛选栏图元 `page-filter-bar` 用的是同一个控件。
- 分类是树，必须用级联选择器逐级展开，不用「缩进标签」的普通下拉：后者分不清「远程IO / DI」和「DI」。
- 选中后回显完整路径（`showAllLevels` + `/` 分隔的面包屑），筛选条件与回显是同一条路径。
- `checkStrictly: true`：父分类本身可选（筛整支），`emitPath: false`：只取末级编号做筛选值。
- 「管理分类」是同一行的图标按钮，不另起一行，也不在控件内重复给入口。

## 独立消费（`./standalone`）：引入即用，无需后端

同一个包既能装进宿主市场热插拔，也能被任意 Vue 3 应用直接消费 —— 页面与服务契约是同一份，
差别只在数据层由谁提供。

**怎么拿到它（现状，别写错）**：本包是 `"private": true` 的工作区包，**npm 上取不到**
（`npm view @zjarlin/iot-device-ui` 是 404）。当前只有两条路：

```bash
# A) 同仓/同工作区：bun workspaces
"@zjarlin/iot-device-ui": "workspace:*"

# B) 跨仓：bun pm pack 出 tgz，消费方以 file:vendor/<name>.tgz 依赖
cd studio/packages/biz/iot-device && bun pm pack
```

真要让外人 `npm i`，得先做一件本包没做的事：`private: false` + 把 `.vue` / `.ts` 编译成
`dist/`（宿主 Node 的类型剥离不支持 `node_modules` 下的 `.ts`，源码 exports 只在 workspace 内有效，
与 `@zjarlin/permission-meta` 是同一个约束与同一套 `bun pm pack` 接法）。在那之前，
本节其余内容说的是**装配方式**，不是「已经发布的 npm 包」。

```ts
// 最小用法：一行，数据存 localStorage
import { createIotDeviceWorkspace } from '@zjarlin/iot-device-ui/standalone'
app.use(createIotDeviceWorkspace())

// 接自己的数据库：给一个 { load, save } 就够（IndexedDB / SQLite WASM / 自己的后端都行）
app.use(
  createIotDeviceWorkspace({
    store: {
      load: () => db.get('iot-snapshot'),
      save: (snapshot) => db.put('iot-snapshot', snapshot)
    }
  })
)
```

也可以用组件形态：`<ZjarlinIotDeviceWorkspace />`（自建容器、挂两次就是两份互不干扰的数据）。

| 选项 | 缺省 | 说明 |
|---|---|---|
| `store` | `localStorage` | `{ load(): Promise<IotDeviceSnapshot>, save(s): Promise<void> }` |
| `initial` | 内置演示数据 | 快照**首次种子**；不是「永远这份数据」（用内存存储会让「保存成功、刷新丢了」） |
| `storageKey` | `zjarlin:iot-device` | 仅在用默认 `localStorage` 适配器时生效 |
| `service` | — | 整体替换数据实现，给了就不再使用 `store` / `initial` |
| `dict` | 内置 `common_status` 启用/停用 | `(dictType) => { label, value, colorType? }[]` |
| `translate` / `mobile` | 共享壳中文词表 / 桌面版式 | 文案兜底与视口假设 |

它自带一个**只服务于本功能**的容器，把 `HOST_DICT` / `HOST_I18N` / `HOST_PERMISSION` /
`HOST_VIEWPORT` / `UploadFileApi` 绑成能跑的最小实现 —— 消费方**不需要**先装
`@zjarlin/cordis-ext`、`system-dict`、`system-permission`。上传在独立形态下会明确报错
（「独立模式未配置文件上传」），不会毫无反应。

验收：`ui/scripts/verify-iot-device-standalone.mjs`（6 项断言：一行入口渲染完整功能、
零后端请求、读路径真的走服务、搜索真的过滤、写路径落进同一份存储、控制台干净）。

## 本地单组件预览（Preview.js）

本包只声明 `peerDependencies`、不装 `node_modules`，而 Preview.js 判定「工程根」用的是
**离 .vue 最近的 package.json**（就是本包），并在**读取 `preview.config.ts` 之前**用
`require.resolve('vue', { paths: [根] })` 判断是否 Vue 3。所以缺了宿主依赖时它只会说
`No compatible workspace detected`，改配置也救不回来。三件东西一起提供才能预览：

| 文件 | 作用 |
|---|---|
| `link-host-modules.mjs` | 把 `ui/node_modules` 逐条软链进本包 `node_modules`（不安装、不写 lockfile） |
| `preview.config.ts` | 补齐宿主的 alias / AutoImport / UnoCSS / dedupe / `fs.allow` |
| `PreviewWrapper.vue` | 补 `main.ts` 里只做一次的事：Element Plus、i18n、全局组件、路由、`@ui-kit` 宿主端口（含空字典/空分页请求） |

使用步骤：

```bash
# 1) 首次或 ui/node_modules 有增减后跑一次（幂等）
node studio/packages/biz/iot-device/link-host-modules.mjs
# 2) VS Code 里打开目标 .vue，点 __PREVIEW__ CodeLens，或右键「Preview.js: Preview」
```

注意事项：

- `preview.config.ts` 的 alias 与宿主同顺序带了 `@iot-assembly`（排在 `@iot-device` 之前），
  因为预览同时充当 out-of-tree 的 `iot-assembly` 组件的宿主，它自己的切片内部 import 走这个别名。
  但预览**不执行** `installAssemblyPanels()`，所以「组件库」按钮与七个装配页签都不出现
  —— 那与「市场里没装装配包」是同一种状态，不是坏了。要连页签一起预览，去 `biz/iot-assembly` 开预览。
- 软链形态的 `node_modules` 靠 `studio/.gitignore` 的 `**/node_modules`（**不带尾斜杠**）忽略；
  写成 `**/node_modules/` 匹配不到软链，`git status` 会冒出一条 `?? packages/biz/iot-device/node_modules`。
- **不要**把整个 `ui/node_modules` 软链过来：`ui/node_modules/@zjarlin/iot-device-ui` 指回本包，
  会形成软链环，Preview.js 的文件观察器报 `ELOOP: too many symbolic links`。
  脚本对每个条目先 `realpathSync` 解一层，解不开的（宿主里本身是坏自指软链）跳过并告警。
- 预览没有后端：`PreviewWrapper.vue` 注入的请求实现统一返回空分页，页面显示「暂无数据」属正常。
- Preview.js 面板自身的 monaco 编辑器会报 `Failed to parse URL from /monaco-editor/min/...`，
  那是扩展 Pro 客户端（外层 shell 页）的噪声，与被预览页面无关。
- 页面已不写 `v-hasPermi`（本仓 2026-11-16 全部改成 `v-if="$hasPermi([...])"`），预览 wrapper 里给
  `$hasPermi` / `$hasRole` 和 `hasPermi` / `hasRole` 指令都是空实现（恒定放行），所以权限相关页面在预览里
  显示的是「全放行」效果。指令那两条只剩给外部复制进来的页面兜底。

## 验证

```bash
# 类型（宿主侧，含页面包）
cd ui && bun run typecheck

# 功能包门禁（仓库根）：最近一次实测 EXIT=0
node studio/scripts/feature-package-check/cli.mjs
```

182 上另跑（本地可跑静态门禁与类型检查；需要页面目录扫描与真实菜单的部分在 182）：

```bash
cd ui && bun run test:catalog   # 跑共享的 page-catalog 扫描器测试（permission-meta + 导航鉴权）
```

`test:catalog` 跑的是**扫描器本身**的用例（`studio/packages/common/infra-ui/permission-meta/test/page-catalog.test.ts`
与 `ui-kit` 的 `access.test.ts`），不是本包的锚点快照：它能证明「`v-meta` + 包配置」的解析规则没坏，
不能证明本包这两条页面的名字/路径没被人改过。要后者只能看 diff 与 182 上的实际菜单。

- 用例在 `backend/tests/`（DI 装配）与 `tests/`（分类树投影、标识透传），都用 Bun runner：

  ```bash
  cd studio/packages/biz/iot/iot-device && bun test backend/tests tests
  # 实测 50 pass / 0 fail（含 asset-key.test.ts 六条：标识列只透传、不派生、显式 null 落 NULL）
  ```

  `asset-tree.mjs` 仍没有测试文件，别凭空引用它的用例。
- `ui/scripts/verify-retired-route.mjs` 的夹具菜单里有 `iot/assets/index`，但它验的是
  **宿主兜底路由**（旧收藏进来不落 404 卡片，需要 `ui/dist`，在 182 跑），
  不是「产品与设备」这个页面本身。不要拿它的通过当本包的界面证据。
- 界面验收在 182 流水线部署后做：产品与设备能建产品/设备并维护分类树（新建、改名、拖拽换父级、
  批量删除）、设备详情能进七个页签、筛选命中 0 与「真的没有」两种空态给出不同提示、
  组件库抽屉能打开。（设备遥测数据的界面验收在 `@zjarlin/iot-data-ui`，不在本包。）
- 本包的 `frontend/views/**` 与 `backend/**` 不在 `ui/tsconfig.json` 的 include 内（它只覆盖
  `ui/src`），`studio/tsconfig.json` 也明确 exclude 了 `packages/biz/iot-device`，所以
  `ui` 的 `bun run typecheck` **不检查本包源码**。要覆盖本包，跑夹具的 tsconfig（它们从
  `standalone/` 与 `views/**` 逐级 import 进来）：

  ```bash
  cd ui
  bun x --no-install vue-tsc --noEmit -p scripts/iot-device-standalone/tsconfig.json   # 覆盖 standalone/ 与页面
  bun x --no-install vue-tsc --noEmit -p scripts/iot-hotplug/tsconfig.json            # 覆盖热插拔夹具涉及的全部源码
  ```

  这两条是**目前唯一会真的检查本包类型**的命令，改完必须跑。历史上正因为两边都排除，
  `DeviceWorkspace.vue` 里一个不存在的 `TreeRow` 类型能一直不报错。
- 浏览器验收（本地即可跑，不需要 182；下面两条也是 182 流水线的构建步骤）：

  ```bash
  cd ui
  bun run test:iot-hotplug:browser            # 热插拔：装卸真的改变行为，7 项
  bun run test:iot-device-standalone:browser  # 独立消费：一行入口 + 零后端请求，6 项
  ```

  `verify-iot-hotplug.mjs` 的已知边界：`virtual:page-catalog` 是**构建期**产物，卸载后菜单路由
  仍然存在，点进去看到的是「未启用」而不是 403。路由是 URL 层的事，与装卸无关。
- 界面结论只能来自 182 上的部署产物；本地那两条**浏览器夹具**证明的是「这个包装/卸/独立挂载
  的行为正确」，不是「线上页面已经这样」。门禁（`feature-package-check`、
  `frontend-architecture-check`）是纯静态判定，同样不代替界面验收。
