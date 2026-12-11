# 产品与设备 · 服务端半边

把 `/iot/product` / `/iot/device` / `/iot/product-category` / `/iot/device-category`
四条 REST 路由从 Kotlin 迁到 TypeScript。迁移前这四条由 Kotlin 独占、TS 宿主一条都不
注册，于是侧栏能显示「产品与设备」但点进去数据接口全 404；现在四条资产链和装配
工作台的 `thing/**` 子资源均由 TypeScript 路由接住。

## 分层

| 文件 | 职责 | Kotlin 对应 |
|---|---|---|
| `entities.ts` | 四张主表 + `base_node_relation` + `device_category_mapping` 的列声明 | `generated/entity` |
| `model/asset-model.ts` | 响应行形状（产品/设备/分类/树/分页/装配） | `generated/dto` |
| `service/asset-read.ts` | `page` / `get` / `simple-list` / 两棵树 / 装配 revision | `PersistentCrudOperations` + `GraphTreeProjection` |
| `service/asset-write.ts` | `create` / `update` / `delete` / 分类 `move` / `change-parent` / `apply-product` | `PersistentCrudOperations` 写侧 + `PersistentGraphOperations` |
| `controller/asset-controller.ts` | 四个 `defineRouteApp`，旧协议信封由 `system-api` 适配器统一收 | 四个 `*Controller.routeKey` |

前端半边（`frontend/**`、`shared/http-service.ts` 的 `HttpIotDeviceService`、`pages.ts`）**不改**：
它本来就用 `@inject(HOST_REQUEST_CLIENT)` 打 `/admin-api/iot/**`，这条路径现在由本包接住。

## 实现范围

`shared/index.ts` 的 `IotDeviceService` 定义了 44 个方法；四个 Controller 已把它们对应的
CRUD、树图和别名全部注册。当前路由数量由 `backend/tests/route-metadata.test.ts` 固定：
产品与设备各 21 条，产品分类与设备分类各 18 条。

- 产品、设备：`page` / `get` / `list-by-condition` / `create` / `upsert` / `update` /
  `delete` / `delete-list` / `tree` / `graph` / `move` / `change-parent`，以及六个
  `SIMPLE_LIST` 别名；产品与设备各自还提供 `export-excel`、`get-import-template`、`import`。
- 产品分类、设备分类：同一组 CRUD、树图和六个 `SIMPLE_LIST` 别名；分类没有 Excel 端点，
  因为契约没有 `excel` 段。
- 设备装配：`POST assembly/apply-product` 由本包提供，`GET assembly` 及其它装配读写由
  [装配后端](assembly.md)提供。

四个基址的路由都由 `AssetRoutes` 工厂生成，业务实现集中在读侧 `GrmAssetReadService`、
写侧 `GrmAssetWriteService` 与 Excel 服务；不再用“前端暂时没调用”作为未注册端点的理由。

## 三处必须照库来的事实

1. **两个分类表没有 `parent_id` 列**。层级在 `base_node_relation(relation='contains')`，
   `from_node_id`→`to_node_id` 直接是分类 id。`change-parent` / `move` 只增删这条边。
2. **`iot_device.product_id` 是遗留列**，实体侧走视图 `iot_device_product_link`（底层是
   `base_node_relation` 的 `PRODUCT` 边）。本包读侧认遗留列、写侧同时维护遗留列与关系边，
   不依赖 `iot_node` 的 UUID 映射（那属于同包装配服务）。
3. **装配 `revision` 是派生值**：由「当前产品编号 + 更新时间」译出，只用于让前端
   「新建设备归入产品」这条链路的乐观锁自洽。真正的装配状态（`iot_assembly_state`）不迁。
4. **产品/设备按租户隔离**：`page` / `get` / `simple-list` 与设备回显的产品名一律带
   `tenant_id = visit-tenant-id`（Kotlin `TenantFilter` 的等价 SQL）；`create` 把当前访问
   租户写进新行，否则刚建的产品会立刻从列表里消失。租户头缺省时不过滤，与 Kotlin
   `TenantFilter.visitTenantId ?: return` 一致。分类表不实现 `BaseTenant`，不做租户过滤。

## 跨方言纪律

- 19 位编号列由 `tgm-ext` 描述符自动 `CAST(... AS TEXT)`；裸 SQL 里要自己显式 cast，
  `connection_binding_id` 之类的大数在 JS 侧按字符串比较，不让 sql.js 舍入丢精度。
- 关联读与树操作走 `queries()` 谓词端口与 `selects()` 描述符端口（复合主键表用后者），
  不手写占位符；确实需要裸 SQL 时用 `connection().placeholder` 生成方言占位符。
- `time` 列写本地墙钟字符串 `yyyy-MM-dd HH:mm:ss`，读侧 `dateTimeText()` 归一，避免
  `Date.toString()` 与 UTC 偏移在两种方言间漂移。
