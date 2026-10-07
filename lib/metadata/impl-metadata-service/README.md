# 元数据服务

该模块在宿主提供的 `DataSource` 上暴露 Studio `/lowcode` 元数据 API。读取覆盖全部可见 contributor；新增、更新和删除会沿 `Library -> Feature -> Definition` 归属链校验，只允许修改当前 `editableContributorId` 以及管理员显式放行的 `editableContributorIds` 的数据。

公开装配入口：

```kotlin
StudioMetadataController(
    dataSource = dataSource,
    schema = metadataSchema,
    editableContributorId = contributorId,
    targetProfile = generationTargetProfile,
    editableContributorIds = setOf("iot"), // 可选：管理员放行的额外业务库
)
```

`editableContributorIds` 默认空，此时行为与只有宿主自身可编辑完全一致。宿主通过
`app.studio.editableContributors`（逗号分隔）注入该集合，供管理员在同一控制面维护
产品、设备等业务模块的元数据。放行只扩大授权范围，不改变归属校验：写入仍落在资源
所属 contributor 下。该编辑作用于控制面数据，生成的页面/契约仍需重新生成后发布。

`targetProfile` 必须由宿主加载并显式注入，预览和下载不会生成未解析的宿主符号。模块只使用
JDBC、Ktor、Jackson 和仓库内编译器，不依赖宿主 ORM 或依赖注入框架。
