# teamcity-compiler

将结构化 `LsiDeploymentDefinition` 确定性编译为 TeamCity Kotlin DSL 和宿主 Compose 配置。

每个部署环境只生成一个部署任务。任务在同一次源码检出中先构建应用完整依赖闭包，再依次完成应用及其直接依赖测试、打包、候选制品校验、
宿主部署、服务健康检查、网关注册和公开入口回归；全部通过后输出前端 API 基地址与 OpenAPI 文档入口。
每个部署环境还会生成一个可直接运行的 `docker-compose.yml`，使用标准 JRE 镜像并只读挂载宿主传入的 JAR 制品；宿主不需要为应用维护 Dockerfile。
依赖闭包构建用于在测试执行前发现源码快照缺失、模块声明失配或调用方与实现方版本不一致，避免部分测试已经上报成功后才暴露应用无法编译。

候选制品校验由 `APPLICATION_CANDIDATE_CHECK_COMMAND` 实现。宿主必须使用与正式部署一致的运行时发行版或
容器镜像，在隔离的临时数据库和端口启动当前制品、等待健康检查并验证迁移结果；失败时返回非零退出码，
且不得修改现役进程、当前版本指针或网关注册。宿主部署命令也必须在新版本健康前保留可恢复的现役版本。
每个部署任务最多运行 30 分钟，避免宿主命令挂起后长期占用发布通道。
流水线通过 `APPLICATION_RUNTIME_ENVIRONMENT_NAMES` 传递逗号分隔的运行变量名，并将对应变量注入候选检查
和部署进程；容器型宿主适配器应按该清单转发值，不把应用专用变量写死在脚本中。

模块只接收部署中间态，不依赖应用、Studio 或业务元数据。宿主地址、凭据、部署目录和数据库配置继续由
TeamCity 环境参数注入，生成内容不保存具体部署环境信息。

Kotlin CLI 的运行时由仓库启动脚本按工具链版本选择，并缓存在 Agent 的 `KOTLIN_CLI_BOOTSTRAP_CACHE_DIR`。
生成器不将 `KOTLIN_CLI_JAVA_HOME` 绑定到应用的 `JAVA_HOME`；两者的 Java 版本要求可能不同。
需要使用预装运行时时，由宿主提供符合该工具链要求的 `KOTLIN_CLI_JAVA_HOME`。

显式配置仓库 URL 时，生成的 Git VCS Root 使用 TeamCity 项目参数读取认证信息。请在项目的
`Parameters` 页面分别创建 `vcs.backend.username`、`vcs.frontend.username` 文本参数，以及
`vcs.backend.password`、`vcs.frontend.password` 密码参数。前后端参数互不复用；密码只保存在 TeamCity，
不会写入应用元数据或生成的 Kotlin DSL。后端未显式配置 URL 时继续复用 Versioned Settings VCS Root，
其认证信息直接在该 VCS Root 的编辑页面维护。

应用配置 `pipeline.frontend` 时另产出 `nginx.conf`，Compose 增加 `web` 服务。静态目录通过 `APPLICATION_FRONTEND_ARTIFACT` 挂载；`WEB_PORT` 默认 8080，后端 `PORT` 默认 48080，监听地址默认 loopback。Nginx 仅替换端口变量，保留 `$uri`、`$host` 等运行变量。根 API 前缀使用 `/backend/` 并去掉该代理前缀，非根 API 前缀保持路径。此编译器只产出确定性文本，首次写入和已有文件保留由应用工作区或 CLI 负责。

TeamCity 环境参数注入。`gatewayApplicationId` 默认等于构建模块标识，宿主迁移模块名时可显式保留既有网关路径。
`LsiDeploymentEnvironment.parameters` 可提供宿主参数覆盖，凭据必须继续使用 TeamCity 密码参数引用。
健康检查要求 JSON 中的状态为 `UP`，注册要求返回本次应用标识、上游和版本；业务 `code` 非零会使步骤失败。
响应校验使用构建代理上的 Node.js（18 或以上）。
