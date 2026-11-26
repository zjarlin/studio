# Code Studio

Code Studio 是一套可复用的后端与前端库集合，面向 Amper 工程：由 Avue 元数据、约定文件、路由与 OpenAPI 元数据驱动的运行时 CRUD，不需要中央 Studio 进程或数据库。面向用户的页面归属各宿主应用自己的 Vue 3 前端。

需要 Node.js 22+、JDK 21，以及 PostgreSQL 或 SQLite。

## 以子模块方式引入

没有脚手架 CLI，也没有工程生成器：宿主仓库把 Studio 作为 `studio/` 子模块加入，并注册自己的 Amper 模块。不从元数据生成任何东西，因此没有 `init`/`add app`/`generate` 步骤要执行。

```shell
git submodule add http://192.168.31.250:8000/zjarlin/code-studio.git studio
```

宿主随后：

- 在 `project.yaml` 中列出它需要的 Studio 模块（见[子模块约定](#子模块约定)），
- 声明一个 JVM 应用模块，其 `module.yaml` 应用 `//studio/build-config/http-server.module-template.yaml` 与 `//studio/build-config/persistence.module-template.yaml`，
- 从环境变量读取 `DB_JDBC_URL`、`DB_USERNAME` 和 `DB_PASSWORD`（没有本地设置文件），
- 用 `./studio/kotlin run -m <module>` 运行应用。

后端在配置的 API 前缀下（默认 `/admin-api`）暴露业务端点，其中包括用于元数据驱动 CRUD 的 `/admin-api/runtime-crud/**`。宿主的 Vue 应用负责导航、页面与静态资源交付。

## 元数据资源

元数据以 Avue 原生配置的形式存放在 `runtime_resource(code, definition)` 中：`code` 是资源名，`definition` 保存 Avue 配置对象，其中包含业务 `table`（例如 `code=simulator` 配 `table=iot_simulator`）。前端在运行时按这些配置渲染表格与表单，因此业务页面不携带手写的表格或表单代码。CRUD 由 `lib/common/crud/runtime-crud` 通过 JDBC 执行，只支持 PostgreSQL 与 SQLite。不从元数据编译任何东西：没有构建期元数据代码生成器，构建也不会连接元数据库。

## 开发与生产

- 开发：通过环境变量提供 `DB_JDBC_URL`、`DB_USERNAME` 和 `DB_PASSWORD`。没有本地设置文件要改。
- 生产：在部署环境中设置 `DB_JDBC_URL`、`DB_USERNAME` 和 `DB_PASSWORD`。不要把生产凭据提交到仓库。

宿主不运行 Studio 元数据服务：业务页面是 `runtime_resource` 行，由应用界面渲染；CRUD 通过 `lib/common/crud/runtime-crud` 执行。

## 升级

升级就是普通的子模块指针移动；没有用于快进或重新初始化的 CLI。

```shell
git -C studio fetch origin
git -C studio checkout origin/main
git add studio && git commit -m "chore: bump studio"
```

先推送 Studio 的提交，再推送宿主的 gitlink（`studio/scripts/verify-submodule-pin.sh` 会强制这一点）。把仓库迁移到另一台主机是 `git -C studio remote set-url origin <url>` 加上更新 `.gitmodules`。

宿主的数据库把所有内容存进一个 schema 和一张 Flyway 历史表（`flyway_schema_history`）。运行时资源存放在 `runtime_resource(code, definition)`；其 definition 就是 Avue 配置，因此渲染与 CRUD 都不需要生成源码。PostgreSQL（`jdbc:postgresql:`）与 SQLite（`jdbc:sqlite:` 配 `SQLiteDialect`）都支持；跨应用的中央目录不属于运行时的一部分，构建也从不连接元数据库。

## 子模块约定

消费方工作区只注册可复用的模块；Studio 本身没有 `apps/` 目录：

```yaml
modules:
  - ./studio/lib/*/*
  # lib/biz/iot 既是模块又是协议/驱动的容器，需要额外一层通配
  - ./studio/lib/biz/iot/*
```

应用模块与库模块都是普通 Amper 模块：它们声明自己的 `module.yaml` 依赖，
作为 JVM 库时应用 `//studio/build-config/common-jvm.module-template.yaml`，
对外暴露 Koin 组件时再启用 `dependency-injection.module-template.yaml`。

Studio 不再附带元数据库、代码生成器或源码生成构建插件。针对已有表的运行时 CRUD
由 `lib/common/crud/runtime-crud` 提供（受信后端登记 Avue 配置；
浏览器页面来自 `packages/common/infra/runtime-crud`），且只支持 PostgreSQL 与 SQLite。

## 仓库开发

要求 JDK 21、Node.js 22 或更新版本，以及 pnpm 10。

```shell
pnpm install --frozen-lockfile
./kotlin check
pnpm run test:openapi-workbench
pnpm run typecheck
```

CI 既作为独立检出运行 Kotlin 检查与 TypeScript 工具检查，也作为最小宿主里的 `studio/` 子模块运行。`packages/*` 通过宿主的 Vite/tsconfig 路径以源码形式部署；没有 npm 发布流水线。

## 目录结构

- `lib/{biz,system,common}`：可复用的后端库，按业务、系统、公共三类划分。
- `packages/{biz,system,common}`：可复用的前端包，按业务、系统、公共三类划分。
- `lib/common/metadata/metadata-core`：JVM/Wasm 共享的 API 契约与纯 LSI 元数据。
- `lib/common/lsi` 与各功能目录：运行时 LSI 契约（路由/契约快照、校验规则）以及内嵌服务端。没有独立的开发宿主模块：接口在运行时从 `/v3/api-docs` 读取，导入页面/接口库后在画布上绑定。
- `lib/common/crud/runtime-crud` + `packages/common/infra/runtime-crud`：运行时元数据 CRUD。一个界面页面就是一行
  `runtime_resource(code, definition)`，其 `definition` 是 Avue 原生 `option`；后端对已有表执行
  参数化 JDBC。只支持 PostgreSQL 与 SQLite。
- `build-tools`：**已于 2026-11-13 移除**，与整条代码生成链一并删除
  （`source-generation`、`dto-analysis`、`web-ui`）。不要在这里重新引入编译器插件。
- `packages/common/cli`：**已于 2026-11-14 移除**，与工作区脚手架 CLI
  （`init` / `add app` / `generate pipeline`）、其管理端外壳与桌面宿主模板，以及 npm 发布流程一并删除。
- `packages/common/infra-backend/openapi-workbench`：与框架无关的 OpenAPI 检查与 TypeScript 生成工具。
- `packages/common/infra-ui/permission-meta`：Vue 3 构建期 `v-meta` 收集器，产出树形权限元数据文件，并把稳定 id 注入运行时的 `v-permission-meta` 指令。
