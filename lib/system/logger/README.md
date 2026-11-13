# 系统日志模块

`system-logger` 是日志数据的管理模块，负责四类日志的实体元数据、通用 CRUD、查询展示和错误日志处理：

- API 访问日志（`ApiAccessLog`）
- API 错误日志（`ApiErrorLog`）
- 登录日志（`LoginLog`）
- 操作日志（`OperateLog`）

> 本模块目前主要负责“日志已经入库之后如何管理”，不是采集日志的 Ktor 插件。请求从哪里被拦截、日志如何写入这四张表，需要继续查看调用这些实体或表的上游模块。

## 1. 先看全景

这是一个被服务端应用引用的 JVM 库，不是可独立启动的 Ktor 应用。引用本模块的应用启动时，Koin 会找到本模块贡献的 Controller 并安装到 Ktor。

```text
HTTP 请求
  -> Ktor Authentication（校验 JWT）
  -> Route（匹配 URL 和 HTTP 方法）
  -> requirePermission（权限校验）
  -> CallContext（当前用户、租户）
  -> 生成的 CRUD Operations 或手写 Queries/Commands
  -> Transaction
  -> Jimmer KSqlClient
  -> PostgreSQL
  -> CommonResult JSON
```

模块采用“元数据生成主干，手写特殊业务”的结构：

```text
Contributor Flyway 元数据
  -> canonical metadata snapshot
  -> Code Studio 离线生成
  -> LowcodeRestContract
  -> 四个可编辑 Controller
  -> 通用 CRUD、分页条件、权限、OpenAPI、Excel 导入导出

对应 Controller 中的业务端点
  -> 兼容 page-list 的展示模型
  -> 错误日志 update-status 状态变更
```

因此，不要为每张表再手写一套 Controller、Service、Repository。能从实体元数据稳定推导的能力应继续由生成链路负责；只有状态约束、跨模型查询、展示转换等无法安全生成的逻辑才进入手写代码。

## 2. 技术栈与模块配置

模块入口配置是 `module.yaml`。它应用 `studio/build-config` 中的三个共享模板：

| 模板 | 带来的能力 |
| --- | --- |
| `persistence.module-template.yaml` | Jimmer 实体模型、类型安全 SQL 与 KSP |
| `dependency-injection.module-template.yaml` | Koin Core 与注解式依赖注入 |
| `http-contract.module-template.yaml` | Ktor 3.5.1 路由和 OpenAPI 相关依赖 |

直接依赖及用途：

| 依赖 | 用途 |
| --- | --- |
| `lib/platform/lowcode` | 根据生成契约安装 CRUD、查询和 Excel 能力 |
| `studio/lib/system/user` | 日志中的登录用户、处理用户关联 |
| `studio/lib/system/foundation` | 查询登录结果字典，将数值结果转换为展示文案 |
| `lib/platform/web` | `Controller`、JWT、权限、统一响应和调用上下文 |
| `ktor-server-test-host` | Ktor 路由集成测试 |

模块源码就是普通手写 Kotlin 代码：`Controller`、`Service` / `ServiceImpl`、实体接口都在本模块直接维护，不再有元数据驱动的脚手架代码生成，也没有把元数据渲染成源码或快照再落盘的命令。Jimmer KSP 仍在编译期从 `@Entity` 接口生成实体实现、Draft 和 Props，这部分保持原样。元数据只在运行时 CRUD 管理界面里维护 avue 原生 `option`（存 `runtime_resource.definition`），由 `runtime-crud` 在运行时渲染并执行 CRUD，不参与编译期生成。

## 3. 和 Spring Boot 怎么对应

| Spring Boot 常见写法 | 本仓库写法 | 说明 |
| --- | --- | --- |
| `@RestController` | 实现 `Controller`，在 `install(Route)` 中安装路由 | `Controller` 是仓库定义的路由插件接口，不是 Ktor 自带注解 |
| `@GetMapping` / `@PutMapping` | `get {}` / `put {}` / `route {}` | Ktor 使用类型安全 DSL 注册路由 |
| `@RequestParam` | `call.request.queryParameters[...]` | 本模块再用小函数完成必填、类型和范围校验 |
| `@RequestBody` | `call.receive<T>()` | 通用 CRUD 已在平台层统一处理；本模块的手写接口没有请求体 |
| Spring Security Filter / `@PreAuthorize` | `authenticate {}` + `call.requirePermission(...)` | 前者认证 JWT，后者做权限授权 |
| `SecurityContextHolder` | `call.callContext()` | 显式传递当前用户和租户，不依赖线程本地变量 |
| `@Service` | 普通接口 + `@Single` 实现类 | Koin 扫描并注入单例 |
| `@Transactional` | `transaction { ... }` | 显式包围写操作；更容易看清事务边界 |
| JPA Entity 类 | Jimmer `@Entity interface` | 编译期生成不可变实体实现和可变 Draft DSL |
| Spring Data Repository | `KSqlClient` / 生成的 `CrudOperations` | 通用 CRUD 已平台化，复杂查询直接使用类型安全 Jimmer DSL |
| `ResponseEntity` | `call.respond(data)` | 普通对象由 Web 响应插件自动包装为 `CommonResult` 协议 |
| `@ControllerAdvice` | Ktor `StatusPages` | `PlatformException` 等异常统一转换为响应 |

Ktor 改变的主要是 HTTP 接入和框架装配方式，**不会改变核心业务逻辑应放在哪里**。例如“错误日志只能从未处理状态变为已处理”仍然属于应用服务/命令逻辑，只是这里用 `ApiErrorLogCommands` 表达，而不是 Spring 的 `@Service`。查询展示用 `LoggerPageQueries` 表达，类似 CQRS 中将读和写分开，但当前并未引入完整 CQRS 框架。

## 4. 启动和自动装配

本模块没有 `main` 函数。实际启动链路如下：

1. 应用模块（当前为仓库根的 `backend/`）声明依赖 `//studio/lib/system/logger`。
2. `Application.configureDependencyInjection` 安装 Koin。
3. Koin 编译器发现本模块所有 `@Single` 类型。
4. `starter-business-controller` 从 Koin 获取全部 `Controller`。
5. 每个 `Controller.install(route)` 把自己的端点安装到 Ktor。
6. 元数据定义的动态 Controller 由低代码运行时解析并安装。

本模块中的 `@Single` 对象有：

- `ApiErrorLogController`：通用 CRUD、Excel 与错误状态变更端点。
- `LoginLogController`、`OperateLogController`：通用 CRUD、Excel 与兼容分页端点。
- `ApiErrorLogCommandsImpl`：错误日志状态变更命令。
- `LoggerPageQueriesImpl`：登录/操作日志页面查询与 DTO 转换。

## 5. 数据模型

### 5.1 公共模型 `LoggerRecord`

`LoggerRecord` 是 `@MappedSuperclass`，相当于 JPA 的映射父类，但以接口表达。它继承平台 `BaseEntity` 的 `id`、创建/更新时间和创建/更新人，并补充：

- `tenantId`：租户隔离字段。
- `deleted`：Jimmer 逻辑删除字段，`0` 正常、`1` 删除。
- `traceId`：链路追踪编号。
- `requestMethod`、`requestUrl`：请求方法与地址。
- `userIp`、`userAgent`：客户端信息。

`@Like` 不是数据库映射注解，而是低代码查询元数据：它让生成的分页接口支持模糊查询。其他常见查询注解包括 `@Eq`、`@Ge`、`@TimeRange` 和 `@StateSwitch`。

### 5.2 四个实体

| 实体 | 表 | 特有信息 | 主要查询元数据 |
| --- | --- | --- | --- |
| `ApiAccessLog` | `infra_api_access_log` | 应用、请求/响应、操作信息、耗时、结果码 | 应用/结果码等值，耗时下限，开始时间范围 |
| `ApiErrorLog` | `infra_api_error_log` | 异常位置、消息、堆栈、处理状态与处理人 | 应用/处理状态等值，异常时间范围 |
| `LoginLog` | `system_login_log` | 用户、账号、日志类型、登录结果 | 创建时间范围、账号模糊、成功/失败状态切换 |
| `OperateLog` | `system_operate_log` | 用户、模块、操作名、业务 ID、内容、扩展 JSON | 多个模糊与等值条件、创建时间范围 |

Jimmer 关联也使用接口属性表达。例如 `ApiErrorLog.processUser` 是 `@ManyToOne`，`processUserId` 是对应的 `@IdView`。`ForeignKeyType.FAKE` 表示对象模型保留关联，但数据库不要求真实外键约束。

`Long` ID 使用 `ToStringSerializer` 输出字符串，目的是避免 JavaScript `Number` 超出安全整数范围。

### 5.3 `LoginLog` 的状态查询

`@StateSwitch(name = "status", ...)` 把前端参数映射为数据库条件：

- `status=true` -> `result = 0`，表示成功。
- `status=false` -> `result > 0`，表示失败。

这类规则写在稳定元数据上后，分页查询、OpenAPI 和前端契约可以使用同一事实源，不需要 Controller 再写 `if/else`。

## 6. Controller：路由是怎么写的

### 6.1 通用 CRUD 路由

四个实体都会生成一个可编辑 Controller。其标准路径前缀为：

| 实体 | 路径前缀 | 权限前缀 |
| --- | --- | --- |
| `ApiAccessLog` | `/infra/api-access-log` | `infra:api-access-log` |
| `ApiErrorLog` | `/infra/api-error-log` | `infra:api-error-log` |
| `LoginLog` | `/system/login-log` | `system:login-log` |
| `OperateLog` | `/system/operate-log` | `system:operate-log` |

当前四类日志都生成以下操作：

| HTTP | 子路径 | 含义 | 权限后缀 |
| --- | --- | --- | --- |
| POST | `/create` | 新增 | `create` |
| POST | `/upsert` | 新增或更新 | `create` 或 `update` |
| PUT | `/update` | 更新 | `update` |
| DELETE | `/delete?id=...` | 单条删除 | `delete` |
| DELETE | `/delete-list?ids=1,2` | 批量删除 | `delete` |
| GET | `/get?id=...` | 详情 | `query` |
| GET | `/page?pageNo=1&pageSize=10` | 通用分页 | `query` |
| GET | `/simple-list` | 简单列表 | `query` |
| GET | `/list-all-simple` | 简单列表兼容路径 | `query` |
| POST | `/list-by-condition` | 按请求体条件查询 | `query` |
| GET | `/export-excel` | 导出 | `export` |
| GET | `/get-import-template` | 下载导入模板 | `import` |
| POST | `/import` | Excel 导入 | `import` |

完整 URL 是“路径前缀 + 子路径”，例如 `GET /system/login-log/page`。所有这些接口都要求 JWT。具体查询参数来自实体上的查询注解；不要把任意 URL 参数误认为可执行 SQL，平台只接受契约中声明的字段和操作符。

### 6.2 Controller 中的业务端点

每个实体的特殊端点直接合入拥有相同 base path 的 Controller，并在安装 CRUD 后装配业务端点：

```kotlin
@Single
class ApiErrorLogController(
    override val service: ApiErrorLogService,
    private val commands: ApiErrorLogCommands,
) : CrudController<ApiErrorLog>, ExcelController<ApiErrorLog> {
    override fun install(route: Route) {
        super<CrudController>.install(route)
        route.installApiErrorLogEndpoints(commands)
    }
}
```

这与 Spring 中“Controller 构造器注入 Service”最接近。`installApiErrorLogEndpoints` 中：

- Controller 挂载在 `installApiControllers` 安全边界内，统一拦截器默认完成 JWT 身份认证和 REST operation 授权。
- `route("...")` 声明共同路径前缀。
- `get`、`put` 声明 HTTP 方法和子路径。
- `call` 是当前 `ApplicationCall`，包含请求、响应和认证信息。
- 只有显式公开的接口才使用 `allowAnonymous`；日志接口不声明公开例外。
- `respond` 发送普通数据，Web 响应插件自动包装为统一响应。

手写端点只有三个：

| HTTP | 路径 | 作用 | 权限 |
| --- | --- | --- | --- |
| PUT | `/infra/api-error-log/update-status?id=...&processStatus=...` | 标记错误日志处理状态 | `infra:api-error-log:update-status` |
| GET | `/system/login-log/page-list` | 返回面向现有页面的登录日志 DTO | `system:login-log:query` |
| GET | `/system/operate-log/page-list` | 返回面向现有页面的操作日志 DTO | `system:operate-log:query` |

`page-list` 与生成的 `/page` 并存。前者会转换时间、字典值和 `extra` JSON，属于展示兼容接口；后者返回通用实体分页结果。

### 6.3 参数与响应

手写分页默认 `pageNo=1`、`pageSize=10`；两者必须为正数，`pageSize=-1` 表示不分页。除分页参数外的所有查询参数原样组成条件 Map，再交给生成的 CRUD 查询引擎按元数据解析。

成功响应通过 `respond` 发送，并由 Web 响应插件自动包装为 `CommonResult`。仓库为了兼容既有协议，业务错误通常仍返回 HTTP 200，真实结果看响应体的 `code`：

```json
{
  "code": 0,
  "data": {},
  "msg": ""
}
```

参数错误抛 `ValidationException`，业务状态冲突抛 `BusinessException`，统一由平台 `StatusPages` 转换，路由内不写 `try/catch`。

## 7. Service：业务逻辑放在哪里

本模块没有以 `Service` 结尾的类，但存在相同职责的两个边界。

### 7.1 写模型：`ApiErrorLogCommands`

`ApiErrorLogCommandsImpl.updateProcessStatus` 是本模块最典型的核心业务逻辑：

1. 进入显式事务。
2. 按 `id` 查询错误日志；存在租户时同时追加 `tenantId` 条件。
3. 查不到则抛“API 错误日志不存在”。
4. 只有当前状态为 `0` 才允许处理，否则抛“已处理”。
5. 从 `CallContext.userId` 构造处理用户的 Jimmer 引用。
6. 使用 Jimmer Draft DSL 构造局部更新对象。
7. 以 `SaveMode.UPDATE_ONLY` 更新状态、处理时间、处理人和审计字段。

与 Spring Boot 相比，业务规则没有本质改变。差异是事务不是 `@Transactional`，Repository 不是 Spring Data 接口，当前用户也不是从静态安全上下文读取，而是作为 `CallContext` 明确传入。

需要注意：这里先查再更新，用事务保证同一流程，但代码中没有显式版本字段或“状态仍为 0”的条件更新。若多个请求可能并发处理同一条日志，应评估乐观锁或条件更新，不能仅假设事务自动消除竞争。

### 7.2 读模型：`LoggerPageQueries`

`LoggerPageQueriesImpl` 没有重复实现分页 SQL。它从生成的 Service 取得 `contract`，调用 `createCrudOperations` 创建与通用路由一致的查询能力，再做页面需要的转换：

- 登录日志：把 `createTime` 格式化到分钟，从基础模块读取 `system_login_result` 字典并把数值结果转成文案。
- 操作日志：尝试把 `extra` 字符串解析为 `OperateLogExtra`，选择合适的操作人和操作时间，再生成 `OperateLogPageRow`。
- `extra` 解析失败时返回 `null`，不会让整页查询失败。

这里的 `ObjectMapper` 使用 `configurePlatformJackson()`，保持 Kotlin、日期和平台序列化规则一致。

## 8. 逐文件阅读地图

### 主代码

| 文件 | 职责 | 建议阅读重点 |
| --- | --- | --- |
| `LoggerRecord.kt` | 四类日志的公共 Jimmer 映射 | 基础审计字段、租户、逻辑删除、查询注解 |
| `ApiAccessLog.kt` | API 访问日志元数据 | 时间范围、耗时和结果码查询 |
| `ApiErrorLog.kt` | API 错误日志元数据 | 长文本列、处理人与 `IdView` |
| `LoginLog.kt` | 登录日志元数据 | `StateSwitch` 如何生成成功/失败筛选 |
| `OperateLog.kt` | 操作日志元数据 | 模糊查询、业务 ID、扩展 JSON |
| `ApiErrorLogCommands.kt` | 错误日志处理命令 | 状态约束、事务和 Jimmer 更新 |
| `generated/controller/*Controller.kt` | CRUD 与对应业务端点 | Ktor 协议适配和脚手架签名 |
| `LoggerPageQueries.kt` | 两个兼容分页查询 | 复用生成 CRUD、字典翻译、JSON 容错和 DTO 转换 |
| `LoggerPageModels.kt` | 页面返回 DTO | 为什么不直接返回持久化实体 |

### 测试

| 文件 | 验证内容 |
| --- | --- |
| `LowcodeLoggerGenerationTest.kt` | 四个 CRUD Controller 确实生成；路径、Excel、状态筛选、关联和 KDoc 元数据正确 |
| `LoggerControllerTest.kt` | 真实 Ktor 测试宿主中安装 Web/JWT/Controller 端点，验证 JWT 的用户和租户进入 Command |

`LoggerControllerTest` 使用假的 `ApiErrorLogCommands`，因此它是 HTTP 契约测试，不访问数据库，也没有覆盖 `ApiErrorLogCommandsImpl` 的状态约束和并发行为。

### 数据库迁移

`src/main/resources/db/migration` 是 Flyway 历史：

- `V1000...__model_jimmer_generated.sql`：多个时点的 Jimmer 模型迁移快照。
- `V1001__logger_api_jimmer_generated.sql`：API 日志表演进。
- `V1002__api_error_log_long_text_columns.sql`：错误详情字段改为长文本。
- `V1003__logger_identity_id_defaults.sql`：ID 默认值/自增相关兼容。
- `V1004__logger_joined_inheritance.sql` 与后续 `V20260716...`：曾尝试并撤销 joined inheritance，最终回到各表持有公共列。

这些文件已是版本化历史，不应修改已执行迁移；模型变化应新增迁移。文件名含 `jimmer_generated` 表示由模型演进产生，仍需作为不可变快照纳入版本控制。

## 9. 一条请求的完整走向

以 `PUT /infra/api-error-log/update-status?id=11&processStatus=1` 为例：

1. Ktor 匹配 `authenticate` 内的 `put("/update-status")`。
2. JWT Provider 解析 Bearer Token。
3. `requirePermission` 检查 `infra:api-error-log:update-status`。
4. `requiredLongQuery` / `requiredIntQuery` 校验查询参数。
5. `callContext()` 从 JWT 和租户请求头生成上下文。
6. 路由调用 `ApiErrorLogCommands.updateProcessStatus`。
7. Command 在事务内按主键和租户查询、检查初始状态并更新。
8. `respond(true)` 发送结果，Web 响应插件输出统一 JSON。
9. 任一步抛出平台异常时，`StatusPages` 输出 `CommonResult.error`。

再以 `GET /system/login-log/page-list?pageNo=1&pageSize=10&status=false` 为例：

1. 路由完成 JWT、权限和分页参数校验。
2. `status=false` 被放入条件 Map。
3. `LoggerPageQueriesImpl` 调用生成的登录日志 CRUD Operations。
4. 生成契约把它解释为 `result > 0`，并自动应用调用上下文中的租户条件。
5. 查询服务加载结果字典、格式化时间并转换成 `LoginLogPageRow`。
6. 分页结果被包装为统一响应。

## 10. 如何新增或修改能力

### 新增可推导字段或查询条件

1. 在管理界面的数据管理页维护元数据：avue 原生 `option`（列、查询、关联和路由等语义）存 `runtime_resource.definition`，由 `runtime-crud` 在运行时据此渲染并执行 CRUD。
2. 物理 Schema 有变化时追加业务 Flyway 迁移：在 `src/main/resources/db/migration` 新增版本化文件，不修改已执行的迁移。
3. 重新构建并跑测试（如 `./kotlin test -m logger`）。`LowcodeLoggerGenerationTest` 等断言读取的是 `src/main/resources/db/migration/R__lowcode_runtime_contract_lib_biz_system_logger.sql` 里的运行时契约快照；语义变化波及该快照时，一并更新对应文件与断言。

### 新增特殊业务动作

当操作包含状态机、不变量或外部副作用时：

1. 在 `Commands`/`Queries` 接口中先定义语义明确的方法。
2. 用 `@Single` 实现，并显式注入依赖。
3. 写操作明确使用 `Transaction`。
4. 在拥有相同 base path 的 Controller 中只做协议适配、鉴权、参数转换和响应。
5. 分别增加服务单元/数据库集成测试与 Ktor 路由测试。

不要把复杂业务直接写进 `get {}` / `put {}`，也不要为了熟悉感重新引入一层只转发调用的 Spring 风格 Service 或 Repository。

## 11. 构建与验证

在仓库根目录执行：

```powershell
.\kotlin.bat test -m logger
```

如需验证宿主中的完整路由装配，再测试并启动引用本模块的应用：

```powershell
.\kotlin.bat test -m backend
.\kotlin.bat run -m backend
```

服务端默认监听 `http://localhost:48080`。调用业务接口前需先取得 JWT，并具有对应权限。

## 12. 接手时优先关注的风险

- 本模块管理日志但不展示采集入口，理解完整闭环时还需追踪四张表的写入方。
- `updateProcessStatus` 缺少并发条件更新或乐观锁保障。
- 两个 `page-list` 是兼容展示接口，与通用 `/page` 功能重叠；修改模型时要同时检查两套响应契约。
- `OperateLog.extra` 是弱约束 JSON 字符串，解析失败被静默降级为 `null`，数据质量问题可能不易被发现。
- 当前路由测试只覆盖错误状态更新的上下文传递，未覆盖分页参数、权限失败、状态约束和数据库租户隔离。
- 生成 CRUD 当前包含日志新增、修改、删除和 Excel 导入。若生产场景要求日志不可篡改，应在元数据能力层收紧操作集合，而不是仅依赖前端隐藏按钮。
