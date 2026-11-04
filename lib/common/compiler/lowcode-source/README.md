# 低代码源码编译器

本模块把低代码 LSI 确定性生成为 Kotlin 实体、DTO、枚举、常量、静态字典标签目录、领域契约和路由适配源码。它只负责源码编译，不读取数据库，不计算数据库差异，也不生成说明文档。

## 假外键关联的可空性规则（Jimmer 0.11.2）

生成实体中，凡带 `@JoinColumn(name = ..., foreignKeyType = ForeignKeyType.FAKE)` 的引用关联，必须同时满足：

1. 关联属性可为空（Jimmer `EntityManager` 拒绝基于假外键的非空引用关联）。
2. 必填语义由 `@ManyToOne(inputNotNull = true)` 表达，而不是非空类型。
3. 若同一列上还有一个标量字段（作为该关联的 id 视图，只标 `@IdView`），该标量的可空性必须与关联**完全一致**，
   因此同样取可空；列的 NOT NULL 仍由数据库迁移负责，写入必填由 `inputNotNull` 兜底。

违反任一条都会在 KSP 通过、应用启动建立 `KSqlClient` 时抛 `ModelException`。对应回归测试：
`LowcodeSourceCompilerTest` 的 `fake foreign key ...` 用例，以及宿主侧 `LowcodeIotProtocolGenerationTest`。

