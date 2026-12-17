# 租户管理页面包

包名 `@zjarlin/system-tenant-ui`：租户管理、租户套餐两个页面，外加顶栏全局租户切换器。
页面通过 [pages.ts](pages.ts) 注册，由应用壳后端菜单装配；公共约束见 [系统 UI 指南](../../../AGENTS.md)。

## 页面

| 页面 | 列表组件 | 表单组件 | 路由 | 路由记录名（`defineOptions({ name })` 推导） |
| --- | --- | --- | --- | --- |
| 租户管理 | [tenant/index.vue](frontend/views/system/tenant/index.vue) | [TenantForm.vue](frontend/views/system/tenant/TenantForm.vue) | `/system/tenant` | `SystemTenant` |
| 租户套餐 | [tenantPackage/index.vue](frontend/views/system/tenant-package/index.vue) | [TenantPackageForm.vue](frontend/views/system/tenant-package/TenantPackageForm.vue) | `/system/tenantPackage` | `SystemTenantPackage` |

- 两个页面都只写 `v-meta="{ parentName: '系统管理', name: '租户管理' }"`（套餐页同理）：
  页面段按文件位置推导（`system/tenant/index.vue` → `/system/tenant`），`page: true` / `path` /
  `hidden` 这些字段一个都不用写。目录 URL 由 `system-user` 的 `system/user/index.vue` 里
  页面都在 `system/` 文件夹下，`parent` 不需要写、本包不参与。表单是列表页内的弹窗，不是独立路由。
- 租户列表用 `@zjarlin/ui-foundation/file/download` 导出 Excel，表单用 `@zjarlin/ui-foundation/enum/constants` 取状态枚举。
- 租户套餐表单额外依赖 `@zjarlin/system-user-ui/shared` 的 `MenuService`（`getSimpleMenusList()` 拉菜单树）
  与 `@zjarlin/tree-kit/shared`（把菜单树转成 `el-tree` 可用的节点结构）。
- 另有 [TenantSelect.vue](frontend/components/TenantSelect.vue)（顶栏全局租户切换），通过
  [layout-plugin.ts](frontend/layout-plugin.ts) 自动注册到 `@zjarlin/layout` 顶栏扩展契约（壳实现归 `std-studio` 底座）；宿主不再手工 import 或传参。
  `frontend/components/messages.ts` 是它的中文词条。

## 接口

| 用途 | 前端子路径 | 后端 `routeKey` |
| --- | --- | --- |
| 租户 CRUD + 导出 | 本包 `shared` 的 `TenantService` | `/system/tenant` |
| 租户下拉（切换器） | 本包 `shared` 的 `TenantService` 的 `getTenantList()` | `GET /system/tenant/simple-list` |
| 租户套餐 CRUD | 本包 `shared` 的 `TenantPackageService` | `/system/tenant-package` |
| 套餐可选菜单树 | `@zjarlin/system-user-ui/shared` 的 `MenuService` | `/system/menu` |

Kotlin 基准在 `studio/lib/system/tenant`（`TenantController` / `TenantPackageController`）；菜单树在
`studio/lib/system/user` 的 `SystemMenuController`。租户模块的 `enabledOperations` 含 `SIMPLE_LIST`，
所以 `/simple-list` 可用。

## 后端半边（已迁到 TS）

`./backend` 导出本包自己的旧协议实现，宿主 `backend-ts` 只负责装配：

| 导出 | 承担 |
| --- | --- |
| `TenantReadService` | `/system/tenant` 的四个读端点：六个别名、`page`、`get`、`POST list-by-condition` |
| `TenantPackageReadService` | `/system/tenant-package` 的同四个读端点 |
| `TenantSiteService` | `/system/tenant/get-by-website`（**匿名**，登录页按域名找租户） |
| `OwnerTenantService` | 启动期解析宿主租户（`.env` 显式值 → 管理员账号的 `tenant_id` → 最小租户号），不进 REST 面 |
| `tenantRouteApp` / `tenantPackageRouteApp` | 两条 `routeKey` 的路由（`defineRouteApp` 内部就是 `new Elysia`） |
| `SYSTEM_TENANT_ENTITIES` | `system_tenant` / `system_tenant_package` 两张表的实体声明 |

两个 Controller 在 Kotlin 侧都是**纯** `CrudController<T>`（无 `ServiceImpl` 覆盖、无树能力、
契约 `tree` 是 `null`），所以这里复刻的是平台通用实现 `PersistentCrudOperations` 的可观测行为 ——
与 `system-post` 同形、与角色/部门不同。

**零手写 SQL**：`TenantDbConnection` 只收 `dialect` / `manager` / `transaction`（连 `query` 都不给），
读写全走 `repoOf` + `QueryBuilder`。`websites` / `menuIds` 的「有序、含重复」等值是共享层
（`@zjarlin/system-api/backend`）的 `jsonArray` 谓词：PG 两侧 `::jsonb`、sql.js 走 `json_each`
编的规范签名。

写侧五个端点（`create` / `upsert` / `update` / `delete` / `delete-list`）**没迁**：它们要
`lowcode_runtime_contract` 的校验、`DraftInterceptor` 的审计列填充与逻辑删除语义，TS 侧这套 SPI
还没建。这五条在路由表里是 `reserved`（匿名 401、带令牌 404），不注册会让匿名探测拿到 404、
把「哪些端点还没迁」泄露出去。三个 Excel 端点**完全不注册**：两个契约的 `excel` 都是 `null`，
JVM 上四个方法全 404（与岗位相反，岗位的 Excel 全开）。

```bash
cd studio/packages/system/system-tenant
bun test tests                 # 68 pass / 321 expect()
bun x tsc --noEmit -p tsconfig.json
```

响应形状、键序与四条「按源码写就会错」的口径（`contactUser` 22 个标量、`menuIds` 是字符串数组、
字典查不到时整个键消失、`contactUserId` 条件走原列而视图取关联 id）见
[`shared/index.ts`](shared/index.ts) 与 [`backend/tenant-read.ts`](backend/tenant-read.ts) 的文件头。

## 全局租户切换（已实现：`frontend/components/TenantSelect.vue`）

租户是**唯一的数据隔离维度**，没有「业务项目」这一层 —— 天津北玻、水处理厂各自就是一个租户。
因此顶栏只有一个租户选择器，切换后整页按新租户重建，不存在「先切租户再切项目」的两级结构。

实现要点：

1. 会话端口：会话实现是 `@zjarlin/system-auth/session`的
   `setVisitTenantId(id)`，它走 `writeSession()` 使 `sessionRevision++`；
   读侧 `getVisitTenantId()` 缺省回落 `tenantId`。经 `@ui-kit/host` 暴露给本包，本包不自己存状态
   （组件注释写明：真相源始终是宿主会话，否则刷新页面、跨标签页切换后两处会不一致）。
2. 数据源：本包 `shared` 的 `TenantService` 的 `getTenantList()` 打 `GET /system/tenant/simple-list`
   （后端 `TenantController` 的 `enabledOperations` 含 `SIMPLE_LIST`）。
3. 传输：传输层 `visit-tenant-id` 头已经接通，切换器只是写这个值。
4. 权限：跨租户代访问要求登录主体持有 `GET:/system/tenant/**` 或 `*:*`
   （`studio/lib/common/web/web-runtime/.../Security.kt` 的 `TENANT_VISIT_PERMISSION`）；
   不满足时选择器整体不渲染（`visible` 计算属性同时判 `checkPermi` 与 `checkRole(['super_admin'])`）。
5. 落点：`AdminLayout` 的顶栏 `header-actions`，受 `route.meta.public` 控制不显示在登录页。
6. 词条：走 `@zjarlin/i18n/host` 的 `createTranslator()`，包内不直接 import `vue-i18n`，缺失词条回落到本包文案。
7. 加载态语义：`loading` 只允许表示**一条租户都还没拿到**，刷新期间必须沿用已有列表
   （`computed(() => busy.value && tenants.value.length === 0)`）。`busy` 只用于挡并发，不直接接到 `ElSelect`。

### `loading` 不能当「正在刷新」用（2026-11-21 线上故障）

Element Plus 的 `select2.mjs` 里 `loading` 为真时先隐藏整个选项列表
（`v-show` 条件 `states.options.size > 0 && !loading`），再走
`$slots.loading && loading ? 渲染 loading 插槽 : loading || filteredOptionsCount === 0 ? 渲染 empty 插槽`。
也就是说 `loading = true` 的那一刻，缓存里的选项会从屏幕上消失：有 loading 插槽时看到「正在加载」，
没有时直接就是 `empty` 插槽的「没有可切换的租户」。

线上症状正是这个：顶栏输入框写着「天津北玻」（说明列表早就取到过），点开下拉却只剩
「没有可切换的租户」。同期 `/admin-api/system/tenant/simple-list` 在 182 上偶发
5913ms / 9011ms / 19897ms / 24136ms / 33392ms / 42169ms / 45136ms / 50757ms
（`docker logs <APP_ID>`），而 `@visible-change` 每次点开都强制刷新，假空态就跟着停留十几秒，
看起来像租户被删了。实际库里 `system_tenant` 两行都在（`2001 天津北玻` / `2002 水处理厂`，`status=0`）。

改法：请求在途记在 `busy` 上，`loading` 由 `busy && !tenants.length` 派生，有缓存时刷新沿用旧列表；
`error` 只在真失败时进 `empty` 插槽，成功后清空。静态依据是 `element-plus@2.14.6` 的
`es/components/select/src/select2.mjs` 第 336–343 行，浏览器侧复现/验证见本节末尾的慢网自检。

顺序铁律：切租户 → `sessionRevision++` → 页面缓存键变化 → 已缓存页面按新租户重建。
`sameSessionIdentity`（`@zjarlin/system-auth/shared`）已把 `visitTenantId` 算进身份键，
所以跨标签页切租户同样会作废旧上下文。

数据隔离的数据库侧保障：设备/产品/巡检计划与任务、组态资产全部带 `tenant_id`；
唯一约束都是「租户内唯一」（如 `uk_iot_device_device_key(tenant_id, device_key)`）。

## 入口与依赖

[pages.ts](pages.ts)：

```ts
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
```

`peerDependencies`：`vue@^3.5.0`、`element-plus@^2.9.0`、`@zjarlin/ui-kit`、`@zjarlin/layout`、
`@zjarlin/cordis-ext`（全部 optional，见 [package.json](package.json)）；后端依赖
`@zjarlin/tgm-ext`（ts-grm 的连接、读端口与 `save` 写入口）/ `@zjarlin/system-api`（契约解析、旧协议体解析）/
`@zjarlin/platform-http`（`HttpContext`）/ `@zjarlin/entity-model`（只有两张表的声明与
JSON 数组的落库文本形状）。**没有 `typeorm`，也没有第二套连接层** —— 库访问全在 ts-grm（`@zjarlin/tgm-ext`）上。
宿主以 `file:../studio/packages/system/system-tenant` 安装本包。

## 验证

```bash
cd ui && bun run typecheck
```

本机不做构建：构建在 182 TeamCity 上执行。切换器的挂载点由 `@zjarlin/ui-kit` 的 `AdminLayout` 提供，
验证时除了类型检查，还需在跑起来的站点上确认顶栏出现下拉、切换后列表按新租户重取数。

### 慢网自检（改切换器必跑）

「下拉画成空态」只在慢响应下现形，网速正常时看不到。最小复现：脚手架里注入一个 `getTenantList()` 桩，
**首次立即返回两条租户、之后每次延迟 9~12 秒**，然后在页面里点开下拉并断言：

| 时刻 | 修复前的表现（缺陷） | 修复后应满足 |
| --- | --- | --- |
| 点开后 1.2s | `.el-select-dropdown__list` 不可见，`.el-select-dropdown__empty` = 「没有可切换的租户」 | 列表**可见**，选项为「天津北玻」「水处理厂」，`empty` 为空 |
| 延迟结束后 | 列表恢复，选项两条 | 不变，且接口调用次数仍为 2（没有重复刷新） |

关键在「首屏已拿到列表、点开时再刷新」——只测首次加载发现不了问题：首次加载本来就该显示加载态。
