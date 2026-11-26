# 系统区域包

包名 `@zjarlin/system-area-ui`（历史名带 `-ui`，现在同时承载后端半边，包名保持不变以免与
`ui/package.json`、菜单 `component`、`pages.ts` 的既有接线脱钩）。

职责：地区树（行政区划）的**读取与维护**，以及地区页与 IP 查询弹窗。对应 Kotlin
`studio/lib/system/area`（`AreaController`，192 行 + 2 个 DTO + `AreaTreeTest`）。

## 后端半边（`backend/`）

| 端点 | 入参 | 语义 |
| --- | --- | --- |
| `GET /system/area/tree` | `keyword?` | 整棵树；`keyword` 命中时**保留祖先链**（地区选择器需要可挂载路径） |
| `GET /system/area/get-by-ip` | `ip`（必填） | 把 `ip` 当**地区编号**查名字；查不到 `data: null` |
| `GET /system/area/breadcrumb` | `nodeId`（必填） | `{nodeId, nodes, breadcrumbText}`，`breadcrumbText` 用 `" / "` 连接 |
| `PUT /system/area/change-parent` | `{nodeId, parentId}` | 改父级；`parentId` 为 `0`/`null` 表示置顶 |
| `PUT /system/area/move` | `{sourceId, targetId, dropType}` | `inner` = 改挂到目标下；`before`/`after` 只允许同级 |

### 目录结构（与 Kotlin `controller / service / model` 同构）

```
backend/
├── controller/area-controller.ts   # @Single(ApiController) class AreaController
├── service/area-service.ts         # @Single() class AreaService + AreaApi / AreaDbConnection
├── model/area-model.ts             # AreaNode / AreaBreadcrumb / 两个 Command
└── index.ts                        # 后端唯一出口
```

| 层 | 对应 Kotlin | 依赖方向 |
| --- | --- | --- |
| `controller/` | `controller/AreaController.kt`（`@Single class … : Controller`） | 只依赖 `service/` |
| `service/` | `AreaController.kt` 里的 `KSqlClient` 扩展函数与 `validateParentChange` | 依赖 `model/` 与平台能力 |
| `model/` | `generated/dto/{AreaChangeParentCommand,AreaMoveCommand}.kt` + `entity/Area.kt` | 谁都能 import，自己不含逻辑 |

装配由容器完成，宿主不 `new`：

```ts
// 组合根
await root.plugin(InversifyBackend)
root.di.bindInstance(GRM_DB, grm.db)      // ts-grm 的 Db；DB_CONNECTION 已不再绑定
const modules = [/* … */, root.di.get(AreaController).routeApp]

// 进程内端口（业务插件用它取地区名）
const area = root.di.get(AreaService)
```

四条硬约束（`@inject` 必须显式、`routeApp` 在构造函数里赋值、服务用自身类做 token、
可选参数标 `@unmanaged()`）见 `studio/AGENTS.md` 的「Controller 写法」。

`id` / `parentId` 在协议里**一律是十进制字符串**：Kotlin `BaseSnowflakeId` 与平台 Jackson
给 `Long` 装了 `ToStringSerializer`，`el-table-v2` 的 `expand-column-key="id"` 也按值比较。

错误文案逐字对齐 Kotlin，前端有按文案分支的历史：

- `请求参数 dropType 只能是 before、after 或 inner`
- `树节点不存在: <id>`
- `拖拽排序仅支持同级节点`
- `不能设置自己为父节点`
- `不能设置自己的子节点为父节点`
- `请求参数 <name> 不能为空` / `请求参数 <name> 格式错误`

## 与 Kotlin 的五处差异（都是缺陷修复，不是口味）

1. **只选真实存在的列。** Kotlin 的 `AREA_TREE_FETCHER = FetcherImpl.allScalarFields()` 会去选
   `create_time / update_time / updater / creator`，但
   `V1000.151668242__model_jimmer_generated.sql` 只建了 `name / parent_id / id / type`。
   实测（182 `water-treatment` JVM 容器，生产库 3662 行）`GET /admin-api/system/area/tree`
   回 `code 500`，`msg` 是 `Cannot execute SQL statement: select tb_1_.ID, tb_1_.create_time, …`。
   所以这里**显式列名**，不复制那条 SQL。**这条意味着 JVM 侧的该端点本来就是坏的**，
   TS 迁过来是「新实现可用」，不是「回归」。
2. **`ip` 按 32 位整数校验。** 表里 `id` 是 PostgreSQL `integer`；Kotlin 的
   `val ip: Long by call.queryParameters` 会一路打到 `findById`，越界值是 500。这里提前判，
   得到 400 `请求参数 ip 格式错误`。
3. **面包屑对不存在的 `nodeId` 返回空链**（`nodes: []`、`breadcrumbText: ""`），与 Kotlin 的
   `buildAreaBreadcrumb` 一致；父链成环时按 `visited` 截断而不是死循环。
4. **`before`/`after` 接受但不写库**：`system_area` 没有排序列，Kotlin 也只做同级校验后
   `respond(true)`。语义保留、不新增迁移列。
5. **`parent_id = 0` 在 `0` 号节点真实存在时按普通父级处理。** 种子
   `V20250625_001__crud_base_system_area.sql` 里 `id = 0` 就是「全球」，248 个国家都以它为父；
   Kotlin 又同时把 `parentId == 0L` 当「无父级」，于是每行国家既挂在「全球」下、又作为独立根
   出现（`AreaTreeTest` 把这份重复断言成了 `listOf(0L, 1L, 2L)`）。页面用
   `el-table-v2` + `expand-column-key="id"`，重复 id 让展开状态不可预测，且 3662 行会把
   248 个国家在顶层再列一遍。TS 侧规则：`0` 是本表真实节点时它就是普通父级；表里没有 `0`
   时保留旧语义（单测两条分支都钉住）。182 PG 真库实测 `roots=1` / `nodeCount=3662` /
   `uniqueIds=3662`。

## 前端半边（`frontend/`）

| 页面 | 组件路径 | 后端 component |
| --- | --- | --- |
| 地区管理（列表页） | [frontend/views/system/area/index.vue](frontend/views/system/area/index.vue) | `system/area/index` |
| 地区/IP 查询（表单弹窗） | [frontend/views/system/area/AreaForm.vue](frontend/views/system/area/AreaForm.vue) | 无（由列表页引用） |

- 列表页只写 `v-meta="{ parentName: '系统管理', name: '地区管理' }"`：路由记录名 `SystemArea` 由同文件
  `defineOptions({ name })` 推导，路径按文件位置推导（`system/area/index.vue` → `/system/area`），
  用 `el-table-v2` 渲染树表（`getAreaTree()` 一次性取整棵树，前端不分页）。
- 页头唯一的动作按钮文案是「IP 查询」，打开 `AreaForm` 弹窗：填入 IP 调用 `getAreaByIp(ip)`
  回填结果，**不写库**，是只读查询而不是地区增删改。
- 列表页没有新增/编辑/删除入口，地区数据不在这个页面维护。

接口来自 `@ui-kit/system-services/system/area`：`getAreaTree()` → `GET /system/area/tree`，
`getAreaByIp(ip)` → `GET /system/area/get-by-ip`。

## 装配方式

页面由后端菜单的 `component` 字段（`system/area/index`）解析到本包页面；宿主只安装本包依赖，
不写第二份路由表。后端半边由宿主显式装配：

```ts
import { AreaController } from '@zjarlin/system-area-ui/backend'
new LegacyHttpApplication({ ..., modules: [root.di.get(AreaController).routeApp] })
```

本应用（`ui`）当前**没有**安装 `@zjarlin/system-area-ui`，平台种子的「地区管理」菜单也在
`V20261031_120000__disable_unsupported_menus.sql` 里被停用；需要时先加依赖，再用迁移把菜单
`status/visible` 打开。

## 验证

构建与测试需要宿主 workspace 依赖；在 182 执行：

```bash
# 后端半边（含方言占位符、错误文案、树/面包屑/移动分支）
# 本包自己没有 node_modules：tsc 与 bun 都借宿主 workspace 的那一份。
cd /w/studio/packages/system/system-area
../../../../backend-ts/node_modules/.bin/tsc --noEmit -p tsconfig.json
cd /w/backend-ts && bun142 test ../studio/packages/system/system-area/tests

# 前端侧
cd ui && npm run typecheck
```

真库验收不只是「各跑一次」，已经跑过的清单见仓库
`docs/features/ts-backend-migration/migration-ledger.md` 的「2026-11-23 于 182 取得
「已验证」的 `system/area`」：PG 的 `tree` / `get-by-ip` / `breadcrumb` / `change-parent` /
`move` 五个端点，以及 SQLite 空库跑满 79 条迁移后的同组调用。
本包单测用的是记录连接，只能证明分支与文案，**不能**证明 SQL 能执行 —— 那部分证据只在台账里。
