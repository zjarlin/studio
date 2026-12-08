# 业务域页面包（biz）

`biz/` 装「换个租户/换个行业就没意义」的业务页面与特化组件：领域模型带来的字段、业务不变量、
授权口径、行业术语都写在这里。通用技术能力进 `common/`，平台自带的系统域进 `system/`；
依赖方向只有一条 `biz → system | common`。

当前功能包，一个功能一个包，装一条依赖就整块可用。历史包 `iot-workorder` 已整包删除
（后端模块先退役，剩下的 `shared/` 契约层零引用、连测试都没有，按死代码门禁一并删掉；
需要重建工单时按新契约重写，不要从历史里捞回一份没人用的类型）。

| 包 | 页面锚点数 | 说明 |
| --- | --- | --- |
| `iot-device` | 1 | 产品与设备（左产品右设备、分类维护、详情工作台）；装配/接入能力从 `iot-assembly` 取 |
| `iot-data` | 0（1 个无锚点页面） | 设备遥测数据（单表查询 + 只读详情），无菜单锚点、按 component 直连；同包 `./standalone` 是可独立 npm 安装的形态（设备采集 SPI + 一行渲染 + 路由注册） |
| `iot-assembly` | 0 | 装配工作台 + 协议接入字段编辑（不提供菜单页面，由产品详情装配） |
| `iot-driver` | 1（另 1 个无锚点页面） | 驱动运行时（运行期 TS 驱动作者面：矩阵 + Monaco + 启停）+ 驱动连接配置 |
| `iot-alert` | 6 | 告警配置/记录/接收人、通知策略/组、规则引擎 + 实时通道与告警中心流程壳（原 `iot-rule` 2026-12 并入） |
| `scada-ui` | 1 | 组态装配壳：工作台、发布对话框、模块入口、页面符号适配；装它一个即得到全部组态能力 |
| `scada-runtime` | 3 | 运行态：图纸运行器、发布页、变量历史与趋势/资产过滤/安全域；「首页」「个人中心」「已发布页面」 |
| `scada-symbols` | 1 | 图元作者：源码包编译、图元编辑器、图元库与资产历史；「共享图库」页 |
| `scada-3d` | 1 | 文字生成三维：工业场景 DSL 编译与 three.js 视口；「文字生成 3D」页 |
| `scada-editor` | 0 | 画面编辑器：画布、工具条、选择检查器、属性/事件/动作面板、组合图元 |
| `scada-widgets` | 0 | 图元插件：仪表、控件、表单、图表、导航、弹窗、告警卡与工艺值组件 |
| `scada-agent` | 0 | 画布 AI 助手：编辑动作编排成画布工具（模型调用复用 `@zjarlin/system-agent-ui/components/page-agent`） |
| `scada-flow` | 0 | 流程画布：节点式流程的编辑与呈现 |
| `scada-fbd` | 0 | 功能块图：块模型求值引擎、连线呈现与插件定义 |
| `scada-cad` | 0 | CAD 导入：DWG/DXF 解码、几何转换与 Worker 入口 |
| `scada-host` | 0 | 组态宿主端口：请求客户端与身份注入、资产取数与轮询、发布页 API、词条 |
| `scada-kernel` | 0 | 场景模型、图元目录与纯协议；零 Vue、零 HTTP、零路由 |
| `mobile-ui` | 3 | 移动端页面（移动首页 / 编辑资料 / 我的）+ Vant 注册；目录 `mobile/` → `/mobile` |
| `database-settings` | 0 | 设置中心两个页签：配置中心（`infra_config` 的 `env` 键值）与数据库连接（`/system/database-connection`） |
| `login-ui` | 0 | 登录页展示能力：布局、品牌、背景、欢迎区与设置面板；账号表单仍在 `ui-kit` |
| `memory` | 1 | 随心记：笔记 / Wiki / 图谱 / 来源 / 凭据 / SSH / 待整理七个页签，从旧 Rust 插件迁入（见包 README） |
| `tunnel` | 1 | 隧道门户：只读展示宿主机「别名 → 内网端口 → https」登记表与三态诊断，执行面仍只有宿主机一份 |
| `file-preview` | 1 | 文件预览：11 个浏览器内渲染器 / 117 个扩展名 + 最近打开历史，从旧 Rust 插件迁入（见包 README） |
| `scada-asset` | 0 | 组态资产**后端**半边：发布页读取与运行态快照走 ts-grm 查询端口 |
| `scada-resource` | 0 | 组态素材库：SVG 图元与 GLB 模型文件 + `manifest.json`，不含代码 |

组态已按功能拆成 12 个包（`scada-ui` 至 `scada-kernel`）：依赖方向只允许向下 `scada-kernel ← scada-host ← 各功能包 ← scada-ui`，
装 `scada-ui` 仍是完整组态（装配壳，peer 依赖其余 11 个），只装 `scada-runtime` 就是运行态，只装
`scada-editor` + `scada-kernel` 是可嵌入编辑器；6 个菜单页面的 `component`、URL 与 `v-meta` 锚点逐字未变。
第 10 条门禁 `studio/scripts/feature-package-check/boundaries.mjs` 管包清单契约、跨包相对路径、伸手进别人
`frontend/*`（或历史 `src/*`）、包级成环与模板/样式引用可解析（`.vue` 的 `<style src>` / `.css` 的 `@import` 写错在构建期就是
`ENOENT`，`vue-tsc` 不报）。规格见 [Studio 组态功能包](../../docs/features/scada-feature-packages/README.md)。

本轮已把产品与设备、遥测、概览、装配、驱动、告警、规则和工单拆成独立功能包，其中产品与设备唯一归属 `iot-device`；拆分只搬目录、不改组件路径：
后端菜单 `component`、`v-meta:id`、页面 `path` 全部保持原值，所以「宿主装哪些包」是独立决定，
不会改任何一个既存 URL。门禁 `node studio/scripts/feature-package-check/cli.mjs` 会拦住
「拆了一半」的中间态（包清单契约、依赖声明、跨切片直连、悬空引用、宿主菜单可达、页面锚点与目录登记，
以及把 `layout` / `mobileFooter` / `keepAlive` 这类**页面形状字段**写回 `v-meta` 而不是 `defineOptions`），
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

### 最小包长这样（4 个文件）

```
packages/biz/<feature>/
├── package.json                 # 清单：只声明 peerDependencies
├── README.md                    # 页面表 + 边界 + 验收命令（功能包必须有）
└── frontend/views/<域>/<切片>/
    ├── index.vue                # 唯一的页面锚点（模板最外层的 v-meta）
    └── api/<资源>.ts             # 该切片的接口封装，与页面同切片，不放 frontend/api/
```

**不需要 `pages.ts`**（约定优于配置）：包内只要有 `frontend/views/`，它就被当成页面包，
构建期按目录内联展开每个 `.vue`，菜单来自页面自己的 `v-meta`。想从包名直接 import 点东西时
再加 `frontend/index.ts`；想收窄「哪些文件算页面」时再写 `pages.ts` 并把 `exports['./pages']` 指过去。

**包根只有半边，没有 `src/` 这一层**：功能包按能力分 `shared/`（契约） / `backend/`（Cordis 插件、
router/service） / `frontend/`（页面与前端实现），**不是每个包都要凑齐**——纯前端页面包就到
`frontend/` 为止，纯后端能力包就到 `backend/` 为止（例：`common/platform-{bus,db,http}`，
连 `frontend/` 都没有）。页面一律在 `frontend/views`（本仓 47 个包已全部迁完；`permission-meta`
仍兼容历史 `src/views` 供外部项目过渡），`component` 一律相对页面目录推导，搬目录不改任何菜单 / URL。

### 功能包 DI 红线

- 具备三边的功能包固定为 `<feature>/{shared,backend,frontend}`。`shared/` 只放接口、模型、传输契约和运行时 token；`backend/` 放 HTTP、Elysia、PLC 等实现；`frontend/` 放 Vue 页面和前端适配。UI 只能依赖 `shared`，不能直接 import `backend`。
- Inversify provider 一律用 `@Component` / `@Single` / `@Provides` 注解声明，功能包从 `package.json` 导出 `./di` 作为唯一 provider 入口。`./di` 是显式 import 入口，不是源码目录扫描。
- 宿主只需让依赖发现器导入直接依赖包的 `./di`；`cordis-ext` 统一用 `getAll` 遍历注解 provider，再按 `Symbol.for(serviceName)` 或特殊 `static provide` 调用 `ctx.provide`。禁止宿主手工维护服务 import 清单、用 `import.meta.glob` 扫 provider、逐服务 `app.provide()`，或为每个 DI 服务写空 `./cordis-plugin`。
- 真正具有 Cordis 生命周期、路由或配置的功能才导出 `./cordis-plugin`；它和 `./di` 是两条不同的契约。普通服务不需要手写 Cordis 插件，页面通过 `useService(sharedToken)` 解析服务。

`package.json`（照抄 `biz/iot-driver`）：

```json
{
  "name": "@zjarlin/<feature>-ui",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": { "./frontend/*": "./frontend/*" },
  "peerDependencies": {
    "vue": "^3.5.0",
    "element-plus": "^2.9.0",
    "@zjarlin/ui-kit": "workspace:*"
  }
}
```

- **没有必需的 `./pages` 导出**：发现契约是 `frontend/views/` 目录本身（`permission-meta/frontend/page-packages.ts`）。
  可选的 `exports['./pages']` 只用来收窄页面集合（例如只认 `views/system/*/index.vue`）。
- 裸依赖只写 `peerDependencies`（`vue` / `element-plus` / `echarts`…），宿主提供；**不要在包内装第二套 Vue**。
- 要调系统接口再加 `"@zjarlin/ui-kit": "workspace:*"`，用到别的功能包能力再加对应条目——
  包内用到的每个别名都必须写进清单，否则「只装这一个包」的宿主装不起来（门禁第 3 条）。

想收窄页面集合时才写入口（可选）：

```ts
// pages.ts —— 只在「目录里有不该算页面的文件」时才需要
export const pages = import.meta.glob('./frontend/views/system/**/index.vue')
```

> 写了就必须与页面目录一致（`exports['./pages'] = './pages.ts'`）；glob 漏掉某个锚点，
> 构建期会报「页面锚点不在所属包的页面目录里」。不写入口时，`frontend/views/**/*.{vue,tsx}`
> 全量按约定装配。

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
路径由文件位置推导、身份由组件路径推导；`path` 这类功能字段也写在这个 `v-meta` 里。

锚点规则（`permission-meta/frontend/catalog/menu-extension.ts` 的硬校验）：

| 字段 | 规则 |
| --- | --- |
| 锚点位置 | **必须在模板最外层**。包一层 `<div>` 再写 `v-meta` 且没有 `page: true` 时，该文件会被当成「没有页面锚点」，**静默漏页**（采集 exit 0、无告警） |
| `page: true` | 只在锚点不在最外层时才需要（显式声明）；目录用 `directory: true` |
| `v-meta:id` | 可选。省了就用组件路径当身份（`water/plant/index` → `<包名>:water-plant`），改文件名会换身份 |
| `name` | 必填，菜单显示名 |
| `parentName` | 父目录**中文名**，不能含 `/`；只写它就会自动建虚拟目录 |
| `parent` | 逃生口，正常不用写。目录 URL 取页面所在的**文件夹名**（`mobile/` → `/mobile`）；只有想保住历史地址或跨文件夹时才写 |
| `path` / `hidden` / `button` / `permission` | 页面在菜单树里的位置与身份，写在这一页的锚点上。~~`alwaysShow`~~ 已删除（`system_menu.always_show`，迁移 `20261217.100000`：无读侧消费者的死字段） |
| `layout`（旧名 `mobileScreen`）/ `mobileFooter` / `keepAlive` | **页面形状**：写在同一文件的 `defineOptions({ … })` 里，**不要写进 `v-meta`**（采集期为兼容存量仍读，但 `feature-package-check` 第九条会报错）。`layout: 'mobile'` = 渲染在移动业务壳（现场页），不挂后台侧栏与页签；**它只选壳，不管菜单显隐** —— 菜单显隐任何一端都只认 `hidden` |
| `componentName` | **不用写**：路由记录名取同文件 `defineOptions({ name })`（宿主据此注册具名路由），读不到静态字符串时按组件路径推导。写进 `v-meta` 会告警，且与 `defineOptions` 不一致时构建失败 |
| `component` | **不要写**，由文件位置推导（页面目录 `frontend/views/` 之后去扩展名），必须落在该包的 `frontend/views/` 内（写了 `pages.ts` 时必须被它的 glob 命中） |
| `icon` / `order` | **不要写**，以后端菜单配置为准（管理员界面的图标选择器与侧栏拖拽排序）；写了会告警，值只作为首次采集的默认值 |

**所有字段都写在页面锚点里**——没有旁路配置表。常见的就是 `parentName` + `name` 两项：

```vue
<div v-meta="{ parentName: '水处理', name: '水厂总览' }">
```

要隐藏、加权限时，加在同一个对象上（`path` 只在要覆盖 URL 时才写）：

```vue
<div v-meta="{ parentName: '水处理', name: '水厂总览', hidden: true }">
```

**URL 取文件夹名，不取中文名**：

```
frontend/views/water/plant/index.vue  + parentName: '水处理'  → 目录 /water，页面 /water/plant
frontend/views/mobile/home/index.vue  + parentName: '移动端'  → 目录 /mobile，页面 /mobile/home
```

目录段是这一组页面共用的文件夹名（`water/`），页面段是自己的文件/文件夹名（`plant`）；
ASCII 原样保留，中文才转拼音。所以改「水处理」→「水务」不改 URL，挪文件夹才改。
页面直接躺在 `views/` 根下（`overview/index.vue` 没有上级文件夹）时，目录才退回中文名拼音
（需要宿主 `package.json` 声明并真的装上 `pinyin-pro`，本仓 `ui/` 已有 `3.29.4`，
采集器从**宿主根**沿目录链找它，缺了在需要推导中文名时直接报错，不会退回英文）。

需要钉死 URL（例如要和老系统地址一致、或与文件位置不同）时，才写 `path`：

```vue
<div v-meta="{ parentName: '物联网', name: '设备中心', path: '/iot/device' }">
```

带路径参数（`/asset/:id` 这类详情页）同样写在 `path` 里。`iot-driver` 的运行期驱动页
没写 `path`：它靠目录结构推出 `driver/runtime`，拼上目录 `/iot` 就是 `/iot/driver/runtime`。

页面的 `path` 必须落在它所属目录的前缀之下，否则报「路径 … 不在目录 … 之下」。
目录要用别的地址（例如保住历史 `/Repair`）时，才在某**一页**上写 `parent: '/Repair'` ——
那是逃生口，写两处不同值会构建失败。
字段清单（含 `layout` 这类新语义）只有一处定义：`permission-meta/frontend/catalog/meta-fields.ts`（`componentOwned: true` 标出「属于 defineOptions」的那一组）。

同一中文目录名只能对应一个目录、两条页面不能推导出同一个 URL，否则构建期直接失败。

## 接入宿主：只改一处

**只有一步**：在 `ui/package.json` 的 **`dependencies`** 里加
`"@zjarlin/<feature>-ui": "workspace:*"`（不是 devDependencies），然后在**仓库根**跑一次
`bun install`。

`workspace:*` 而不是 `file:../studio/...`：根 `package.json` 与 `backend-ts/package.json` 的
`workspaces` 都是**通配模式**（覆盖 `studio/packages/*/*`），新包自动是工作区成员；`file:` 是逐文件
建链，studio 里新增的文件看不见。包带后端半边（导出 `./controllers` / `./entities` /
`./operations` 之一）也**不用**再写一次 —— 三个后端生成器取 `ui ∪ backend-ts` 的直接依赖，
前端装了就算装上。只有纯后端包（没有 `frontend/views`）才写 `backend-ts/package.json`。
生成物与依赖对不上由门禁第十七条 `checkBackendHalves` 拦下（workspaces hoist 会让
`import` 照样解析成功，症状是端点静默 404 而不是构建失败）。

装完 `node_modules/@zjarlin/<feature>-ui` 成为指向 studio 的软链，之后三条链路全部自动成立：

| 链路 | 靠什么自动成立 |
| --- | --- |
| 页面被发现、挂上路由 | `frontend/views/` 目录本身（约定优于配置），不需要 `pages.ts` |
| 菜单出现 | 页面 `v-meta` 的 `name` + `parentName`，构建期采集后由超管会话自动同步进 `system_menu` |
| 包内源码可被引用 | 包 `exports` 的 `./frontend/*`，Node 解析即可用 |

**不需要**再改 `ui/vite.config.ts` 的 `alias` 或 `ui/tsconfig.json` 的 `paths`。那两处只服务
「短别名」写法（`@iot-device/...`、`@scada/...`）—— 那是给**已存在的**包做简写，不是接新包的前提。
新包内部用相对路径、跨包用包名（`@zjarlin/<feature>-ui/frontend/xxx.vue`）即可。

后端还有两步（不是前端能自动兜住的）：

- 管理员会话登录时才会把页面清单同步进 `system_menu`（`ui-kit/frontend/features/account/account.ts`
  的 `POST /system/menu/metadata/sync`）。**超管之外的普通角色不会自动拿到新菜单**，要在
  「角色管理」里勾选——`MenuCatalogService` 明确「不自动创建角色授权」。
- **新包不需要写任何菜单迁移**。`V20261031_120000__disable_unsupported_menus.sql` 那类白名单
  只作用于**当时库里已经存在的种子行**（平台带过来的 yudao 演示菜单）；新包的菜单行是超管登录
  同步时**新插入**的，行和 `visible = true` 一起出生，撞不上那道 `UPDATE ... WHERE type = 2`。
  `V20261210_120000__delete_menu_rows_without_pages.sql` 也只删「加载时就在库里」的无主行，
  已应用的迁移不会重跑，所以同样与后加的新包无关。
  只有一种情形要补迁移：**某个种子页面本来被白名单停用、现在要重新启用**（范例
  `V20261124_100000__enable_area_menu.sql`）—— 那时得先把行改成生效值再让同步接管，
  否则同步会把「库值 ≠ 源码默认值」当成人工隐藏钉进 `overrides`（`decideOverrides()` 第三支）。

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
但 URL 会跟着文件位置变（`/iot/alert/config` → `/alert/config`）；要把 URL 也钉死，给受影响页面
在自己的 `v-meta` 里写回原 `path`（实测：只补 `id` 接管 18 行但 URL 变，
`id` + 锚点里的 `path` 才完全不变）。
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

所以一功能一包里的通用文件名必须带切片前缀（`alert-config-detail.vue`），或给那一页的
`v-meta` 写显式 `path`。

### 第三条：目录 URL 就是文件夹名

目录（`parentName: '系统管理'`）的 URL 不再由人钉，而是**从文件位置推出来**：页面都放在
`frontend/views/<文件夹>/…` 里，那个文件夹名就是目录段 —— `system/` → `/system`，`iot/` → `/iot`，
`mobile/` → `/mobile`。深度取「最浅那一页的文件夹链减一层」，所以同一目录里页面深浅不一也能算对
（`iot/assets/index.vue` 与 `iot/alert/config/index.vue` → 目录都是 `/iot`）。

于是新页面只需要 `{ name, parentName }`：**URL 由目录结构承担，页面不写 `path` / `parent`**。
改中文菜单名不改 URL（不会出现「改个名目录就被停用、授权遗失」），要改 URL 就挪文件夹。

`parent` 只剩逃生口：想保住历史地址（`/Repair`、`/m`）或一个中文目录确实跨两棵文件夹树时才写，
写在一页上、整组跟着走；写两处不同值采集器直接报冲突并点名两个文件。

门禁第 9 条现在的判据是：由 ≥2 个包供页面的目录，如果那些页面**分布在不同顶层文件夹**里
（推不出唯一 URL），就要求有人写 `parent`；同文件夹则放行。夹具回归在
`studio/scripts/feature-package-check/tests/index.test.mjs`。

不要用 `v-meta="{ directory: true, name: '系统管理', path: '/system' }"` 这种「独立目录 stub」
去声明目录：同一个中文名已经被页面的 `parentName` 隐式声明过，两处声明会直接报
「目录声明冲突：同一个中文名只能对应一个目录」。

## 边界

- 包内**禁止** `@/`（那是宿主别名）、禁止 `admin-shell:` 前缀、禁止引用别的切片的内部文件——
  跨切片只认对端 `public.ts`（门禁第 5 条）。
- 与业务数据源无关的通用组件不下沉到 `biz/`，那是 `common/*` 的事；`biz/` 里只放业务特化，
  需要「字典下拉」「字典标签」这类通用件时用 `common/ui-kit` 组件 + 本包薄包装，不复制模板。
- 一个功能一个包、一个切片自带接口与子组件：不要出现 `<页面目录上层>/api/<域>/<切片>` 与
  `frontend/views/<域>/<切片>`（历史包是 `src/api` + `src/views`）各放一半（门禁第 4 条的典型坏法）。
- 页面目录里**只有一个**文件做页面锚点；子组件、表单、详情页若也要独立路由，
  各自 `index.vue`/`detail.vue` + 自己的锚点（`parentName` + `name` + 需要的 `hidden` 等字段）。

## 什么时候不要开页面包

- 表已存在、只要列表/查询/增删改 → 写 `runtime_resource` 的 Avue `option`，不写页面
  （见 `studio/AGENTS.md`「元数据优先」）。
- 只是一段被宿主或多个包复用的能力（请求、画布、编辑器）→ 能力包，放 `common/*`，不要 `frontend/views/`。
- 纯后端领域逻辑 → `studio/lib/biz/<feature>`，前端不因为「配套」而先建空包。

## 验收（门禁与单测本地可跑，生产打包在 182 流水线）

```bash
# 仓库根
node studio/scripts/feature-package-check/cli.mjs     # 九条：包清单/半成品/依赖/平行目录/跨切片/悬空引用/宿主菜单可达/依赖可解析/页面锚点与目录登记
#   （末一条同时拦「页面形状字段写在 v-meta 里」：layout / mobileScreen / mobileFooter / keepAlive 必须进 defineOptions）
bash studio/scripts/verify-submodule-pin.sh

# 菜单采集（不需要构建，确认新页面进了 catalog）
cd ui && node -e "
const c = require('./dist/menu-catalog.json');
console.log(c.menus.filter(m => m.type === 2).map(m => m.component + '  ' + m.path).join('\n'))"
```

`dist/menu-catalog.json` 是上一次构建的产物；改完锚点要重新构建（182）才会更新，
但构建期若锚点违规（路径不在目录之下、目录重名、页面没被 glob 命中、路径重复）会直接失败，
不会带着坏锚点产出。
