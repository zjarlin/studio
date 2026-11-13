# Studio Contract

跨 JVM 与 Wasm 共用的最小 JSON 包络，不含任何元数据编辑命令或目录贡献约定。

保留的内容只有两个运行时仍在消费的响应类型：

- `CommonResult<T>`：`{code, msg, data}` 业务码包络。
- `PageResult<T>`：`{rows, totalRowCount, totalPageCount}` 分页包络。

元数据编辑（模型 / 契约 / 字典 / DTO / 常量 / 函数 / 库 / 约定文件 / 应用 / 管理员 / Agent）、
报表文档契约、目录贡献（`LsiCatalogEntry` / `CatalogContributions`）与 Studio 客户端配置
都已随生成链退役而删除。页面不再是 Studio 元数据的投影，而是 `runtime_resource.definition`
里的一份 avue `option`，由前端 `@zjarlin/runtime-crud-ui` 与后端 `runtime-crud` 直接在
运行时解释执行；需要新增页面时写一条 Flyway 迁移插入该行。
