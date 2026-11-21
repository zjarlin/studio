# 业务域页面包（biz）

`biz/` 装「换个租户/换个行业就没意义」的业务页面与特化组件：领域模型带来的字段、业务不变量、
授权口径、行业术语都写在这里。通用技术能力进 `common/`，平台自带的系统域进 `system/`；
依赖方向只有一条 `biz → system | common`。

当前二十个包，一个功能一个包，装一条依赖就整块可用：

| 包 | 页面锚点数 | 说明 |
| --- | --- | --- |
| `iot-device` | 1 | 产品与设备（左产品右设备、分类维护、详情工作台）；装配/接入能力从 `iot-assembly` 取 |
| `iot-data` | 0（1 个无锚点页面） | 设备遥测数据（单表查询 + 只读详情），无菜单锚点、按 component 直连 |
| `iot-overview` | 1 | 物联网概览 |
| `iot-assembly` | 0 | 装配工作台 + 协议接入字段编辑（不提供菜单页面，由产品详情装配） |
| `iot-driver` | 2（另 1 个无锚点页面） | 驱动插件列表/详情 + 驱动连接配置 |
| `iot-alert` | 3 | 告警配置/记录/推送人 + 实时通道 |
| `iot-rule` | 2 | 规则引擎 + 数据桥接 |
| `iot-workorder` | 14 | 工单历史资产（维修/保养/巡检/抄表），后端已退役、菜单已停用 |
| `scada-ui` | 1 | 组态装配壳：工作台、发布对话框、模块入口、页面符号适配；装它一个即得到全部组态能力 |
| `scada-runtime` | 3 | 运行态：图纸运行器、发布页、变量历史与趋势/资产过滤/安全域；「首页」「个人中心」「已发布页面」 |
| `scada-symbols` | 1 | 图元作者：源码包编译、图元编辑器、图元库与资产历史；「共享图库」页 |
| `scada-3d` | 1 | 文字生成三维：工业场景 DSL 编译与 three.js 视口；「文字生成 3D」页 |
| `scada-editor` | 0 | 画面编辑器：画布、工具条、选择检查器、属性/事件/动作面板、组合图元 |
| `scada-widgets` | 0 | 图元插件：仪表、控件、表单、图表、导航、弹窗、告警卡与工艺值组件 |
| `scada-agent` | 0 | 画布 AI 助手：编辑动作编排成画布工具（模型调用复用宿主 `page-agent`） |
| `scada-flow` | 0 | 流程画布：节点式流程的编辑与呈现 |
| `scada-fbd` | 0 | 功能块图：块模型求值引擎、连线呈现与插件定义 |
| `scada-cad` | 0 | CAD 导入：DWG/DXF 解码、几何转换与 Worker 入口 |
| `scada-host` | 0 | 组态宿主端口：请求客户端与身份注入、资产取数与轮询、发布页 API、词条 |
| `scada-kernel` | 0 | 场景模型、图元目录与纯协议；零 Vue、零 HTTP、零路由 |

组态已按功能拆成 12 个包（上表后 12 行）：依赖方向只允许向下 `scada-kernel ← scada-host ← 各功能包 ← scada-ui`，
装 `scada-ui` 仍是完整组态（装配壳，peer 依赖其余 11 个），只装 `scada-runtime` 就是运行态，只装
`scada-editor` + `scada-kernel` 是可嵌入编辑器；6 个菜单页面的 `component`、URL 与 `v-meta` 锚点逐字未变。
第 10 条门禁 `studio/scripts/feature-package-check/boundaries.mjs` 管包清单契约、跨包相对路径、伸手进别人
`frontend/*`（或历史 `src/*`）、包级成环与模板/样式引用可解析（`.vue` 的 `<style src>` / `.css` 的 `@import` 写错在构建期就是
`ENOENT`，`vue-tsc` 不报）。规格见 [Studio 组态功能包](../../docs/features/scada-feature-packages/README.md)。

本轮已把产品与设备、遥测、概览、装配、驱动、告警、规则和工单拆成独立功能包，其中产品与设备唯一归属 `iot-device`；拆分只搬目录、不改组件路径：
后端菜单 `component`、`v-meta:id`、页面 `path` 全部保持原值，所以「宿主装哪些包」是独立决定，
不会改任何一个既存 URL。门禁 `node studio/scripts/feature-package-check/cli.mjs` 会拦住
「拆了一半」的中间态（包清单契约、依赖声明、跨切片直连、悬空引用、宿主菜单可达、页面锚点与目录登记），
第十条再管组态能力包的包级边界（清单契约、跨包相对路径、深层 `src`、包级成环、模板/样式引用可解析），
第十一条管宿主验收脚本：会在裸 `node` 下加载 studio 源码（闭包里命中 `@canvas-kernel/*` / `@scada-*` 别名）的
script 必须带 `--import ./scripts/scada/register-dependencies.mjs`，否则 CI 一进 studio 模块就
`ERR_MODULE_NOT_FOUND`。

## 新业务默认在这开包，而且先只开「最小可用页面」

新业务（新的业务域、新的产线、新的行业模块）**不要**往宿主 `ui/src/pages/` 里加页面，
也不要先拆一堆 `components/`、`api/`、`stores/` 再拼。默认动作是：

> 在 `packages/biz/<feature>/` 里搓一个**能跑起来的最小可用页面包**，装一条依赖就出现在侧栏，
> 然后按真实需求往里长。

判据是「能不能只开一个包就把这件事演示给客户看」：一个页面、一个锚点、一条接口，够了就停。
页面里的交互复杂了再拆子组件、再补切片 `public.ts`；不要预先把目录结构铺满。

### 最小包长这样（5 个文件）

```
packages/biz/<feature>/
├── package.json                 # 清单：只声明 peerDependencies
├── pages.ts                     # 一行 import.meta.glob
├── README.md                    # 页面表 + 边界 + 验收命令（功能包必须有）
└── frontend/views/<域>/<切片>/
    ├── index.vue                # 唯一的页面锚点（模板最外层的 v-meta）
    └── api/<资源>.ts             # 该切片的接口封装，与页面同切片，不放 frontend/api/
```

**包根只有半边，没有 `src/` 这一层**：功能包按能力分 `shared/`（契约） / `backend/`（Cordis 插件、
router/service） / `frontend/`（页面与前端实现），**不是每个包都要凑齐**——纯前端页面包就到
`frontend/` 为止，纯后端能力包就到 `backend/` 为止（例：`common/platform-{bus,db,http}`，
连 `frontend/` 都没有）。页面一律在 `frontend/views`（本仓 47 个包已全部迁完；`permission-meta`
仍兼容历史 `src/views` 供外部项目过渡），`component` 一律相对页面目录推导，搬目录不改任何菜单 / URL。

### 功能包 DI 红线

- 具备三边的功能包固定为 `<feature>/{shared,backend,frontend}`。`shared/` 只放接口、模型、传输契约和运行时 token；`backend/` 放 HTTP、Elysia、PLC 等实现；`frontend/` 放 Vue 页面和前端适配。UI 只能依赖 `shared`，不能直接 import `backend`。
- Inversify provider 一律用 `@Component` / `@Single` / `@Provides` 注解声明，功能包从 `package.json` 导出 `./di` 作为唯一 provider 入口。`./di` 是显式 import 入口，不是源码目录扫描。
- 宿主只需让依赖发现器导入直接依赖包的 `./di`；`cordis-ext` 统一用 `getAll` 遍历注解 provider，再按 `Symbol.for(serviceName)` 或特殊 `static provide` 调用 `ctx.provide`。禁止宿主手工维护服务 import 清单、用 `import.meta.glob` 扫 provider、逐服务 `app.provide()`，或为每个 DI 服务写空 `./cordis-plugin`。
- 真正具有 Cordis 生命周期、路由或配置的功能才导出 `./cordis-plugin`；它和 `./di` 是两条不同的契约。普通服务不需要手写 Cordis 插件，页面通过 `injectService(sharedToken)` 解析服务。

`package.json`（照抄 `biz/iot-rule`）：

```json
{
  "name": "@zjarlin/<feature>-ui",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./pages.ts", "./pages": "./pages.ts", "./frontend/*": "./frontend/*" },
  "peerDependencies": {
    "vue": "^3.5.0",
    "element-plus": "^2.9.0",
    "@zjarlin/ui-kit": "workspace:*"
  }
}
```

- `exports['./pages']` 是发现契约（`permission-meta/frontend/page-packages.ts` 只认这一条），缺了装上也静默不注册。
- 裸依赖只写 `peerDependencies`（`vue` / `element-plus` / `echarts`…），宿主提供；**不要在包内装第二套 Vue**。
- 要调系统接口再加 `"@zjarlin/ui-kit": "workspace:*"`，用到别的功能包能力再加对应条目——
  包内用到的每个别名都必须写进清单，否则「只装这一个包」的宿主装不起来（门禁第 3 条）。

`pages.ts`（一行，别改写法）：

```ts
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
```

> **`pages.ts` 的 glob 与页面目录必须指向同一处**，否则门禁「页面锚点没有通过 /pages 导出」会在构建期直接失败。
> 本仓不要再写 `'./src/views/**'`（历史布局，仅外部存量项目过渡用）。

页面锚点（`frontend/views/<域>/<切片>/index.vue`）：

```vue
<template>
  <ContentWrap
    v-meta="{ name: '水厂总览', parentName: '水处理' }">
    <!-- 页面内容 -->
  </ContentWrap>
</template>

<script setup lang="ts">
defineOptions({ name: 'WaterPlantIndex' })
</script>
```

`page: true` 与 `v-meta:id` 都可以省：模板最外层第一个 `v-meta` 元素就是页面锚点
（存量页面**全部**是这种隐式写法，`grep 'page: true'` 在 `*.vue` 里已经是 0 命中），
路径由文件位置推导、身份由组件路径推导；`path` 属于页面功能字段，写包根 `pages.config.json`。

锚点规则（`permission-meta/frontend/catalog/menu-extension.ts` 的硬校验）：

| 字段 | 规则 |
| --- | --- |
| 锚点位置 | **必须在模板最外层**。包一层 `<div>` 再写 `v-meta` 且没有 `page: true` 时，该文件会被当成「没有页面锚点」，**静默漏页**（采集 exit 0、无告警） |
| `page: true` | 只在锚点不在最外层时才需要（显式声明）；目录用 `directory: true` |
| `v-meta:id` | 可选。省了就用组件路径当身份（`water/plant/index` → `<包名>:water-plant`），改文件名会换身份 |
| `name` | 必填，菜单显示名 |
| `parentName` | 父目录**中文名**，不能含 `/`；只写它就会自动建虚拟目录 |
| `componentName` | **不用写**：路由记录名取同文件 `defineOptions({ name })`（宿主据此注册具名路由），读不到静态字符串时按组件路径推导。写进 `v-meta` 会告警，且与 `defineOptions` 不一致时构建失败 |
| `component` | **不要写**，由文件位置推导（页面目录 `frontend/views/` 之后去扩展名），必须被 `pages.ts` 的 glob 命中 |
| `icon` / `order` | **不要写**，以后端菜单配置为准（管理员界面的图标选择器与侧栏拖拽排序）；写了会告警，值只作为首次采集的默认值 |

**锚点只写 `parentName` + `name` 两项**——这就是全部。目录 URL 归宿主 `ui/pages.config.json`
的 `directories`（新业务先把 `水处理 → /shui-chu-li` 之类登记进去）；页面自己的 `path` /
`hidden` / `disabled` / `button` / `permission` / `keepAlive` / `alwaysShow` 归包根
`pages.config.json` 的 `pages`。两块都不写时才有推导兜底：目录取中文名拼音（需要宿主
`package.json` 声明 `pinyin-pro`，本仓 `ui/` 已有 `3.29.4`，采集器从**宿主根**解析它，
缺了在需要推导中文名时直接报错，不会退回英文），页面段取文件位置。上面的例子（文件
`frontend/views/water/plant/index.vue` + 宿主 `directories` 里 `水处理 → /shui-chu-li`）实测采集结果：

```
type1  水处理       /shui-chu-li                 directory:/shui-chu-li
type2  水厂总览     /shui-chu-li/plant           component: water/plant/index
```

页面 URL 末段取**文件位置**（`water/plant/index.vue` → `plant`，不是拼音），目录 URL 取宿主
`directories` 里登记的前缀。不写 `parentName` 时页面直接落在根级：同一文件 → `/water/plant`。

需要钉死 URL（例如要和老系统地址一致、或带路径参数 `/iot/plugin/detail/:id`）时，目录段改宿主
`directories` 那一行，页面段写包根 `pages.config.json`：

```json
{ "pages": { "iot/plugin/detail/index": { "path": "/iot/plugin/detail/:id", "hidden": true } } }
```

页面的 `path` 必须落在它所属目录的前缀之下，否则报「路径 … 不在目录 … 之下」——这正是新业务最容易踩的一处。

同一中文目录名只能对应一个目录、两条页面不能推导出同一个 URL，否则构建期直接失败。

## 接入宿主：三处一起改，少一处静默漏页

| # | 文件 | 改什么 |
| --- | --- | --- |
| 1 | `ui/package.json` 的 **`dependencies`** | `"@zjarlin/<feature>-ui": "file:../studio/packages/biz/<feature>"`（不是 devDependencies） |
| 2 | `ui/vite.config.ts` 的 `resolve.alias` | `'@<feature>'` → `../studio/packages/biz/<feature>/frontend`；存在前缀重叠时长别名排前面（当前 IoT 页面别名统一使用 `@iot-*`，产品与设备为 `@iot-device`） |
| 3 | `ui/tsconfig.json` 的 `paths` | 与 alias 同步一份（Vite 的 alias 对 `vue-tsc` 不可见） |

改完在 `ui/` 跑一次 `npm i`，`node_modules/@zjarlin/<feature>-ui` 应成为指向 studio 的软链。

后端还有两步（不是前端能自动兜住的）：

- 管理员会话登录时才会把页面清单同步进 `system_menu`（`ui-kit/frontend/features/account/account.ts`
  的 `POST /system/menu/metadata/sync`）。**超管之外的普通角色不会自动拿到新菜单**，要在
  「角色管理」里勾选——`MenuCatalogService` 明确「不自动创建角色授权」。
- 应用若有「停用未支持菜单」的白名单迁移（如
  `backend/src/main/resources/db/migration/V20261031_120000__disable_unsupported_menus.sql`），
  新业务前缀不在 `NOT (... "component" LIKE 'x/%' ...)` 里就会被一并停用，需要新增一条迁移放行。

## 拆包 / 换包名：菜单与授权不会丢，三条硬约束

把功能从一个包挪到另一个包（或给包改名）时，页面里的 `v-meta` **一行都不用改**，
`system_menu` 与 `role_menu_mapping` 也不需要写 SQL 迁移：

| 菜单字段 | 由什么决定 | 换包后 |
| --- | --- | --- |
| `component` | 包内相对页面目录 `frontend/views` 的路径 | 包内路径不变就不变 |
| `path`（URL） | 宿主 `directories` 的目录前缀 + 包内相对路径 | 不变 |
| `componentName` | 同文件 `defineOptions` / 包内路径 | 不变（包名后缀不参与推导） |
| `metaId` | `<包名>:<页内身份>` | **会变**，后端按 `component` 接管原 `menu_id` |

后端 `MenuCatalogService` 的认领顺序是「强特征优先 → 弱特征唯一命中才算 → 认不准就当新菜单」：
目录按 URL、页面按 `component`、按钮按页内身份 + **同一父级**（`重置` 这类没有权限码的按钮全站有
35 个，不叠父级就会互相抢行）。换包时旧 `identity` 的元数据行被删除，管理员改过的图标 / 排序 /
名称与角色授权都留在原 `menu_id` 上。

**第一条硬约束：包内相对路径必须一比一保留。**
`frontend/views/iot/alert/config/index.vue` 搬到新包仍要是 `frontend/views/iot/alert/config/index.vue`。
顺手把 `iot/` 或 `alert/` 那一层压掉，`component` 就变了 —— 写了 `v-meta:id` 的页面能认出旧行，
但 URL 会跟着文件位置变（`/iot/alert/config` → `/alert/config`）；要把 URL 也钉死，给受影响页面在包根
`pages.config.json` 的 `pages` 里写回原 `path`（实测：只补 `id` 接管 18 行但 URL 变，
`id` + 配置里的 `path` 才完全不变）。
没写 `v-meta:id` 的（63 个业务页锚点里 58 个没写）会被当成新菜单：**旧页停用 + 角色授权全部丢失**。

实测（`iot-alert` 三个页面整包搬走）：只换包名 → 接管 18 行（页面 3 / 按钮 15）、失败 0、新建 0；
换包名 + 压平 `iot/` 前缀 → 接管 0、新建 7（页面 1 / 按钮 6）。

要改包内布局就分两步：先换包（路径不动，登录一次看同步结果），再单独改路径并为受影响页面补 `v-meta:id`。
**不要再给按钮写权限码来「帮着认领」**：同一页里同文案的按钮（两个 tab 各一个「编辑」）仍然会撞，
身份只由页内身份 + 父级决定，权限码是属性不是名字。

### 第二条：`component` 是全局键，`frontend/views/index.vue` 不能跨包复用

`component`（页面在 `frontend/views` 下的相对路径）不只是「包内坐标」——它同时是宿主的页面装配键
（`page-catalog-plugin.ts` 的 `pages[component]`）与后端菜单的唯一识别特征。所以两个包都写
`frontend/views/index.vue` 时：

```
Error: 页面路径重复: index (@zjarlin/rule-ui)        ← 构建期，宿主 pages 映射键撞车
```

即使各写一个 `v-meta:id` 也救不了：`component` 不参与 `id`，`pages` 映射仍然同一格
（实测 `@x/alert-ui:index` 与 `@x/rule-ui:index` 两个 metaId 不同、component 相同，后端
`validateCatalog` 的「菜单组件重复」直接 400）。

结论：**「一功能一包 + 每个包一个 `frontend/views/index.vue`」这个最自然的理想形态，当前不支持。**
页面要落在包内带名字的切片目录里：

```
packages/biz/iot-alert/frontend/views/iot/alert/config/index.vue     ✅ component = iot/alert/config
packages/biz/alert/frontend/views/index.vue                     ❌ 两个这样的包必然相撞
```

这也正是第 4/5 条门禁与 `frontend/views/<切片>/**` 契约的既定写法：`<切片>` 那一段是 `component`
命名空间的一部分，不是可有可无的目录层级。

### 第二条之二：页面文件名要带切片前缀（`detail.vue` 跨包撞车）

页面 URL 默认按「文件位置剥掉父目录段」推导，而剥离是按**段数**做的（不看段名）。于是两个包
各写 `frontend/views/<切片>/detail.vue`、又都挂在同一个目录下时：

```
Error: 页面路径重复：「告警详情」与「记录详情」都指向 /iot/detail   ← 构建期硬失败
```

实测：`alert/config/index` + `alert/detail` 与 `record/index` + `record/detail` 两个包同时安装，
逼得只能改名或写 `path`；改成 `alert/alert-config-detail.vue` + `record/record-detail.vue`
（文件名带切片前缀）就通过。存量 `Repair/assign/index` 与 `Inspection/task/index` 不撞，
靠的也正是包内第一段 `Repair` / `Inspection` 区分。

所以一功能一包里的通用文件名必须带切片前缀（`alert-config-detail.vue`），或在包根
`pages.config.json` 的 `pages` 里给那一页写 `path`。

### 第三条：目录 URL 归宿主应用，不归任何页面包

目录（`parentName: '系统管理'`）的 URL 有两条来源，优先级从高到低：

1. 宿主 `ui/pages.config.json` 的 `directories`：`{ "系统管理": "/system" }`；
2. 没登记时按中文名拼音（`/xi-tong-guan-li`）。

**为什么不能由某个页面用 `parent` 钉住目录**（早先的写法，现已不用）：目录属于**应用的路由命名空间**，
不归任何页面包。URL 一旦由某一页决定，那一页所属的包不在部署里，目录就退回拼音 ——
`system_menu` 里旧目录行按 URL 认领不到 → 停用，`role_menu_mapping` 上的目录授权一并失效，
挂在它下面的页面全部从侧栏消失（页面行本身还在，等包装回来才认回去）。

收进宿主 `directories` 之后，拆包 / 缺包只影响「那个包的页面」，目录 URL 原地不动。当前 9 个
中文目录都已登记，其中 4 个是跨包共享的：

| 目录 | URL（宿主 `directories`） | 共享方 | 页面 / 按钮 |
| --- | --- | --- | --- |
| 系统管理 | `/system` | 10 个包 | 26 / 153 |
| 基础设施 | `/infra` | 4 个包 | 6 / 31 |
| 物联网 | `/iot` | 5 个包 | 9 / 53 |
| 示例 | `/demo` | 1 个包 | 1 / 1 |

实测（真实快照，只把某一个包从依赖里去掉）——改动**之前**（目录 URL 由某一页的 `parent` 钉住）：

```
不装 system-user → 系统管理 滑到 /xi-tong-guan-li，旧目录停用，4 个页面退成散页
不装 system-file → 基础设施 滑到 /ji-chu-she-shi，旧目录停用，2 个页面退成散页
不装 iot（大包） → 物联网 滑到 /wu-lian-wang，连带 Repair/inspection/Maintenance/MeterReading 四个目录一起停用
```

改动**之后**（目录 URL 归宿主 `directories`）：318 个菜单项 URL 差异 **0**；17 个包逐个去掉重算，
目录 URL 一个都没变，只剩「那个包的页面和独占目录一起消失」这一种预期结果。

**新建中文目录时，先在宿主 `ui/pages.config.json` 的 `directories` 里登记 `"<中文名>": "/<前缀>"`**，
再由页面用 `parentName` 挂上去；页面不写 `parent` / `path`。`feature-package-check` 第 9 条会拦下
「由 ≥2 个包供页面、却没在 `directories` 登记」的目录，以及任何在页面锚点里写 `parent` / `path` /
`hidden` 之类功能字段的页面（夹具回归在 `studio/scripts/feature-package-check/index.test.mjs`）。

注意 `v-meta="{ directory: true, name: '系统管理', path: '/system' }"` 这种「独立目录 stub」
也不要用：同一个中文名已经被页面的 `parentName` 隐式声明过，两处声明会直接报
「目录声明冲突：同一个中文名只能对应一个目录」。目录 URL 只在宿主 `directories` 里收敛。

## 边界

- 包内**禁止** `@/`（那是宿主别名）、禁止 `admin-shell:` 前缀、禁止引用别的切片的内部文件——
  跨切片只认对端 `public.ts`（门禁第 5 条）。
- 与业务数据源无关的通用组件不下沉到 `biz/`，那是 `common/*` 的事；`biz/` 里只放业务特化，
  需要「字典下拉」「字典标签」这类通用件时用 `common/ui-kit` 组件 + 本包薄包装，不复制模板。
- 一个功能一个包、一个切片自带接口与子组件：不要出现 `<页面目录上层>/api/<域>/<切片>` 与
  `frontend/views/<域>/<切片>`（历史包是 `src/api` + `src/views`）各放一半（门禁第 4 条的典型坏法）。
- 页面目录里**只有一个**文件做页面锚点；子组件、表单、详情页若也要独立路由，
  各自 `index.vue`/`detail.vue` + 自己的锚点（只写 `parentName` + `name`），
  不进侧栏这类开关写包根 `pages.config.json` 的 `pages`（`hidden: true`）。

## 什么时候不要开页面包

- 表已存在、只要列表/查询/增删改 → 写 `runtime_resource` 的 Avue `option`，不写页面
  （见 `studio/AGENTS.md`「元数据优先」）。
- 只是一段被宿主或多个包复用的能力（请求、画布、编辑器）→ 能力包，放 `common/*`，不要 `pages.ts`。
- 纯后端领域逻辑 → `studio/lib/biz/<feature>`，前端不因为「配套」而先建空包。

## 验收（门禁与单测本地可跑，生产打包在 182 流水线）

```bash
# 仓库根
node studio/scripts/feature-package-check/cli.mjs     # 九条：包清单/半成品/依赖/平行目录/跨切片/悬空引用/宿主菜单可达/依赖可解析/页面锚点与目录登记
bash studio/scripts/verify-submodule-pin.sh

# 菜单采集（不需要构建，确认新页面进了 catalog）
cd ui && node -e "
const c = require('./dist/menu-catalog.json');
console.log(c.menus.filter(m => m.type === 2).map(m => m.component + '  ' + m.path).join('\n'))"
```

`dist/menu-catalog.json` 是上一次构建的产物；改完锚点要重新构建（182）才会更新，
但构建期若锚点违规（路径不在目录之下、目录重名、页面没被 glob 命中、路径重复）会直接失败，
不会带着坏锚点产出。
