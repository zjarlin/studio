# 物联网应用

物联网应用宿主与业务模块。运行 `code-studio init` 会在 `studio/` 克隆 Studio 工具链。

系统能力统一由 `studio/lib/system/*` 提供，应用和业务模块直接依赖这些模块；`lib/biz` 仅保留 IoT 与项目业务。IoT 专属菜单迁移归 `apps/iot-app/src/main/resources/db/migration` 管理。

## 构建与运行

```bash
git submodule update --init --recursive
./kotlin build
./kotlin test
./kotlin test --format=teamcity
./kotlin run -m iot-app
./kotlin run -m offcial-app
```

项目使用 Kotlin Toolchain `0.12.0-dev-4198`、Kotlin 2.4.10 和 JDK 21。
构建模板统一位于 `studio/build-config`，宿主通过 `//studio/build-config/*.module-template.yaml` 直接引用；依赖注入、持久化、HTTP 契约与服务端装配按能力组合。
`project.yaml` 发现 `apps/*` 和各类 `lib` 模块，只注册 `studio/build-tools/*` 与 `studio/lib/*/*/*` 中的可复用能力。
`studio/` 是固定 SHA 的 `code-studio` submodule；父仓不注册它的 library dev-host，也没有中央 Studio 进程。

`iot-app` 默认监听 `http://localhost:48080`，`offcial-app` 默认监听 `http://localhost:48083`，健康检查均为 `/actuator/health`。
开发环境下，每个应用在自身端口提供 `/studio/`、`/studio/config` 和 `/studio/api/*`，并使用该应用自身的 datasource、鉴权和 OpenAPI 地址。生产环境默认不安装 Studio 路由；显式启用时必须由宿主提供访问策略。

模块的贡献者清单、元数据迁移与 `src/main/lowcode-metadata/metadata.json` 都归模块自己管理。普通编译只消费已提交的 canonical snapshot，不连接 PostgreSQL 也不运行 Flyway；只有显式的 `code-studio refresh <module>` 会重放当前贡献者及依赖闭包并更新 snapshot。可编辑 Controller 和 `ServiceImpl` 仅由 `code-studio sync <module>` 首次物化，后续普通编译只校验签名。

可执行 JAR 按应用分别位于 `build/tasks/_iot-app_executableJarJvm/` 和 `build/tasks/_offcial-app_executableJarJvm/`。例如：

```bash
./kotlin package -m iot-app -f executable-jar
KTOR_ENV=prod java -jar build/tasks/_iot-app_executableJarJvm/iot-app-jvm-executable.jar
```

每个应用都是独立可执行 JAR，由 TeamCity 分别构建和部署。Compose 配置由 TeamCity 部署编译器生成，直接挂载 JAR 产物，不再需要 Dockerfile：

生成的 Compose 文件可作为 `APPLICATION_DEPLOY_COMMAND` 的实现，宿主在部署命令中通过 `APPLICATION_ARTIFACT` 指向本次 JAR 后直接运行：

```bash
APPLICATION_ARTIFACT="$PWD/build/tasks/_iot-app_executableJarJvm/iot-app-jvm-executable.jar" \
  docker compose -f apps/iot-app/.teamcity-iot-app/docker-compose.yml up -d
```

| TeamCity 环境参数 | 用途 |
| --- | --- |
| `APPLICATION_CANDIDATE_CHECK_COMMAND` | 使用与正式部署一致的运行时，在隔离空库和端口启动候选制品并校验 Flyway、Schema 与健康状态；不得修改现役服务 |
| `APPLICATION_DEPLOY_COMMAND` | 安装发行 JAR 并启动或重启该应用的宿主脚本 |
| `APPLICATION_UPSTREAM_BASE_URL` | TeamCity 直接检查的应用基址，例如 `http://127.0.0.1:48101` |

流水线顺序为：初始化 submodule、测试应用及其依赖、构建应用制品、在与正式部署一致的运行时中使用隔离空库验证候选制品、执行宿主部署钩子，最后直接检查应用健康状态并输出该应用的 API 与 Studio 地址。任一部署前门禁失败时都不会进入部署阶段；生产启动只应用已提交的 Flyway，不运行 AutoDDL。单次部署任务最多运行 30 分钟。

当前可运行切片覆盖 `/system/auth/login`、`/system/auth/logout`、`/system/auth/refresh-token`、
`/system/auth/register`、`/system/auth/sms-login`、`/system/auth/send-sms-code`、
`/system/auth/reset-password` 和 `/system/auth/get-permission-info`。所有业务错误保持旧协议：
HTTP `200`，错误码写入 `CommonResult.code`。
