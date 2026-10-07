# 元数据服务

该模块在宿主提供的 `DataSource` 上暴露 Studio `/lowcode` 元数据 API。读取覆盖全部可见 contributor；新增、更新和删除会沿 `Library -> Feature -> Definition` 归属链校验，只允许修改当前 `editableContributorId`，以及下面两种来源放行的 contributor 的数据。

放行范围有两个来源，缺一不可理解：

1. `editableContributorIds`：宿主配置（`app.studio.editableContributors`）提供的**默认**放行集合，进程启动时固定。
2. `metadata_editor_grant` 表：管理员在控制面「模型管理 -> 可编辑范围」维护的**持久化**放行集合。

第 2 项在每次元数据事务开始时重新读取，因此保存后立即生效，不需要重启宿主进程。这解决了只靠部署参数时“改配置必须重新部署、且部署脚本不会把参数写进 systemd 环境”的问题：管理员可以自行放行任意已注册的业务 contributor（不限于 `iot`），也可以随时撤销。

控制面入口：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/studio/api/lowcode/editor-grant` | 返回 `contributorIds`（持久化放行）与 `configuredContributorIds`（部署配置放行，只读） |
| `PUT` | `/studio/api/lowcode/editor-grant` | 用请求体 `{"contributorIds": [...]}` 整体替换持久化放行；未注册的 contributor 会被拒绝且不产生部分写入 |

这两个端点只允许超级管理员访问（`userId` 等于配置的管理员且角色含 `super_admin`），与本地管理员凭据入口同一规则。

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
`app.studio.editableContributors`（逗号分隔）注入该集合，作为管理员放行的默认值；
运行期的增删改由上面的 `editor-grant` 控制面接口负责。放行只扩大授权范围，不改变
归属校验：写入仍落在资源所属 contributor 下。该编辑作用于控制面数据，生成的页面/契约
仍需重新生成后发布。

`targetProfile` 必须由宿主加载并显式注入，预览和下载不会生成未解析的宿主符号。模块只使用
JDBC、Ktor、Jackson 和仓库内编译器，不依赖宿主 ORM 或依赖注入框架。
