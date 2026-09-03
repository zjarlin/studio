# Ktor 通用 CRUD

Maven 坐标：`site.addzero:crud`。

通过 `CrudRouteSpec` 显式注册现有 CRUD REST 路径，不依赖 Controller 注解和反射权限推导。

写操作直接接收 Jimmer 实体请求，并在持久化时由 DraftInterceptor 补充服务端生成字段。客户端可以回传详情对象中的审计字段，服务端生成逻辑会覆盖这些值。

自定义 Excel 导出通过 `CrudExcelExportProvider` 获得当前实体的 `CrudPageQuery`，可直接复用元数据查询条件和 Fetcher；Provider 不需要反向注入生成 Service。

低代码导入导出的表头、字段映射、字典、校验和实体转换由本模块自行实现，并由 `CrudExcelSpec` 元数据驱动。Apache POI 仅作为 `.xls`/`.xlsx` 文件格式读写层，不引入第三方 Excel 业务封装。

## 关系图

业务节点继承 `BaseNode` 后，生成 Controller 通过 `GraphController` 统一提供：

- `GET /graph?namespace=...&graphVersion=...`：查询指定命名空间和布局版本的节点与关系。
- `GET /tree?namespace=...&graphVersion=...`：将完整关系图投影为兼容树，保留多父节点的每条路径。
- `GET /tree?nodeTypeFlow=province,city,district`：可选地只投影指定节点类型流。
- `PUT /move`：将节点移动到目标节点内，事务内替换默认关系图中的 `contains` 入边。

命名空间和节点类型来自 `BaseNode`，有向边、图编号和布局版本来自 `BaseNodeRelation`；通用模块不依赖具体业务实体或表名。
