# application-compiler

将版本化 `LsiApplicationDefinition` 确定性编译为 Kotlin Toolchain 薄应用。

生成结果包含：

- `module.yaml` 业务模块和基础设施 provider 依赖；
- Ktor/Koin 应用入口；
- 公共、开发和生产三层配置；
- `.teamcity-<applicationId>` 下可验证的 TeamCity Kotlin DSL 构建流水线和 `docker-compose.yml`；
- 仅引用环境变量的敏感配置，不写入凭据字面量。

应用定义由 Studio 和中心数据库维护，生成文件是可重新构建的发行源码，不是新的事实源。
功能、模型和契约归属由预编译链路直接从数据库读取，不在应用目录重复生成 `features/*/feature.yaml`。
功能 `featureCode` 必须等于 `packageName` 的最后一级源码目录；编译器会拒绝拼音别名或其他与实际包目录不一致的标识。
模块目录还声明自己拥有的字典类型和菜单完整路径。包含本地系统模块的应用会生成受管 Flyway，
保留所选模块的数据及其菜单祖先并清理旧跨域种子；不含这些模块的应用不会生成对应迁移。
开发宿主可通过 `ApplicationWorkspace` 将编译结果发布到 `apps/<applicationId>`，流水线位于对应应用的
`.teamcity-<applicationId>` 子目录。TeamCity Kotlin DSL 由独立 `teamcity-compiler` 从部署 LSI 生成，
流水线复用 Versioned Settings 的 VCS Root，并生成 `dev` 和 `prod` 两个环境子项目。每个环境只包含一个
Deploy BuildType；`dev` 默认启用 VCS 自动触发，`prod` 默认暂停且不配置自动触发，只能人工启用和运行。
环境参数根据 Studio 定义中的 `COMMON`、`DEVELOPMENT` 和 `PRODUCTION` 配置层确定性生成，因此生产配置
变化只影响新生成的部署配置；已有部署文件保留，由宿主维护者明确更新。单个 Deploy 在同一次源码检出中先构建应用完整依赖闭包，
再完成应用及其所有直接依赖模块的测试、打包可执行 JAR，通过宿主注入的 `APPLICATION_CANDIDATE_CHECK_COMMAND` 在一次性空库和与正式部署
一致的运行时中启动候选制品、验证 Flyway、最终 Schema 和健康状态，再通过 `APPLICATION_DEPLOY_COMMAND` 部署本次生成的制品。
每个部署任务同时生成一个 `docker-compose.yml`，使用标准 `eclipse-temurin:21-jre` 运行时、只读挂载 `APPLICATION_ARTIFACT` 指向的 JAR，并透传应用运行环境变量；宿主可直接用该文件启动或更新服务，无需维护应用 Dockerfile。直连健康检查通过后向 Studio 注册上游并回归统一网关入口。
部署成功后会在 TeamCity 日志打印前端接口基地址和 OpenAPI 文档入口；前端始终使用统一公开入口，
不连接仅供宿主内部使用的应用上游端口。
Deploy 将本次源码 VCS revision 作为制品元数据与 JAR 一起发布，并从该文件读取、校验后注入
`APPLICATION_REVISION` 供后续步骤使用，不再依赖另一个 BuildType 的上一次成功制品。
各环境配置中没有默认值的环境变量由编译器分别生成 `DEV_` 或 `PROD_` TeamCity 环境绑定，再传给宿主部署命令。
生成内容不包含宿主地址、凭据或部署目录，这些值由 TeamCity 环境参数注入。发布器仅替换带
`.application-shell` 标记的受管应用目录，不覆盖手写应用。

应用身份边界属于版本化定义的一部分。`EXTERNAL_JWT` 应用只验证外部身份中心签发的 JWT，不开放本地登录和刷新令牌入口；`LOCAL` 应用才允许编入维护用户、租户或本地 OAuth2 数据的模块。模块目录声明支持的身份模式，编译器会拒绝不兼容组合，避免发行物配置为外部身份但仍在应用库创建本地用户表。

候选校验命令由部署环境实现，因为运行时和数据库预配方式属于宿主边界。流水线向命令提供
`APPLICATION_ARTIFACT` 和 `APPLICATION_ID`；命令必须使用与正式部署一致的运行时发行版或容器镜像，
创建隔离的临时数据库和监听端口，执行发行 JAR 中已提交的 Flyway，验证最终 Schema 与健康状态，并在退出前
清理临时资源。命令不得修改现役进程、当前版本指针或网关注册；返回非零退出码时 Build 失败，后续部署步骤
不会执行。`APPLICATION_RUNTIME_ENVIRONMENT_NAMES` 提供当前环境所需的运行变量名，容器型宿主适配器按该
清单转发变量值。生成的 Compose 配置也使用同一份 JAR 制品，并将其以只读方式挂载到标准 JRE 容器；生产应用启动只执行 Flyway，不运行 AutoDDL。

PostgreSQL provider 的本地 JDBC 默认值由应用标识推导为
`jdbc:postgresql://localhost:5432/<applicationId>`，因此应用目录名与默认数据库名保持一致；
部署环境仍可通过 `DB_JDBC_URL` 显式覆盖完整连接地址。

MinIO provider 的默认 bucket 同样由应用标识推导，下划线会转换为符合 bucket 命名习惯的连字符；
生成应用默认在启动时创建不存在的 bucket。部署环境仍可通过 `MINIO_BUCKET` 和
`MINIO_CREATE_BUCKET` 覆盖这两个约定。

部署文件首次生成后归宿主维护。`ApplicationWorkspace.publish` 重新发布应用源码时保留现有部署文件，并补齐新增或删除后的缺失项。存在前端流水线元数据时也生成 Nginx 模板与静态服务；端口、制品目录和 API 前缀通过部署模型或运行环境注入。
