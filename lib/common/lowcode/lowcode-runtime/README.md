# 低代码运行时

> **2026-11-12 现状说明**：Studio 的元数据管理后端、代码生成器（`build-tools/source-generation`、
`build-tools/dto-analysis`）与 `META-INF/code-studio/contributor.json` 贡献者机制**已从本仓库删除**。
下文描述的是该运行时在删除前后仍保留的**运行时契约消费面**：`LowcodeRuntimeControllers` 用
`getAll<Controller>()` 安装契约路由，`db/migration` 与 `db/migration-sqlite` 下的
`R__lowcode_runtime_contract_*.sql` 是运行时的契约来源，必须保留。
文中出现的 `code-studio refresh` / `code-studio sync` / `compileCodeStudioSources` /
`generateCodeStudioSources` / Studio 元数据编辑界面均**不再可用**，不要按它执行命令。

实体字段、关联、查询和 REST 配置统一保存在 Models 元数据中。`routeConfig` 只保留主路径、别名、权限、标准动作、Fetcher、树形、Excel 和自定义操作等路由层配置；源码实体不再作为元数据源，也没有复用现有实体的生成模式。

属性元数据中的 `createWritable` 和 `updateWritable` 约束 OpenAPI 新增、修改请求 Schema。普通字段和关联可在 Studio 中分别配置新增、修改权限，Formula 和 Transient 属性固定只读。`upsert` 在 OpenAPI 中表示为新增请求与修改请求的 `oneOf`。运行时直接交给 Jimmer 保存，详情对象回传的审计时间由 DraftInterceptor 按服务端规则覆盖，不再额外执行 loaded 属性白名单校验。

每个应用或库通过 `META-INF/code-studio/contributor.json` 声明稳定贡献者 ID、元数据迁移位置和显式依赖。模型、字典、DTO 等元数据统一在 PostgreSQL 编辑。构建每次通过只读 JDBC 事务读取贡献者依赖闭包，不读写或打包元数据文件快照，加速依靠 PG 缓冲与索引。`code-studio refresh <module>` 仅显式安装贡献者及依赖闭包的初始化迁移；普通编译不运行 Flyway。桌面构建需要 PG，运行时使用生成代码、字典和 SQLite 迁移，不连接元数据 PG。

普通构建中的 `compileCodeStudioSources` 和 `generateCodeStudioSources` 将确定性产物写入任务输出目录；输入未变时不删除、重写或改变输出时间戳。可编辑 Controller 和 `ServiceImpl` 仅由显式的 `code-studio sync <module>` 首次物化到 `src/main/kotlin/<feature-package>/generated`；后续普通编译只校验签名，不覆盖人工内容。每个实体生成一个 `CrudController<E>`；元数据启用 Excel 时再组合同级的 `ExcelController<E>`。

现有实体迁移期间，生成实体使用隔离的 `metadata-generated` Jimmer microservice，可与旧实体并行编译并在 Studio 的“生成结果”中对比，不会同时注册到默认 SQL Client 的同一张表。只有字段、关联、继承、逻辑删除、序列化、Transient、IdView 和列定义等元数据对比一致后，才能删除旧实体并把生成实体切换为正式运行模型；编译通过本身不代表映射等价。

Studio 中的功能目录组织可复用的 Models 和 Contracts。实体 Service 继承 `IService<E>`；启用 Excel 元数据时继承 `IExcelService<E>`，并由 `ExcelServiceImpl` 根据数据库契约装配导入导出上下文。实体实现使用空构造，基类从泛型继承链解析实体类型，以实现类全限定名作为实现标识，并从 Koin 获取契约解析器和路由运行时。请求参数、请求体和响应体 Schema 直接决定独立业务契约的 Kotlin 形参与返回类型。

每个独立契约方法还会生成一个 Ktor Controller，负责认证后的参数读取、类型转换、调用 Service 和响应包装。Controller 通过 `LowcodeContractResolver` 读取业务数据库中的确定性契约；标记为 `EXISTING_REST` 的契约只提供契约元数据，不重复安装已有路由。

应用不再运行独立的 Studio 元数据服务（`StudioStarter` 与 `code_studio` schema 已随元数据后端删除）。界面元数据现在是应用库里的 `runtime_resource(code, definition)` 行，由前端按 Avue option 运行时渲染（见 `lib/common/crud/runtime-crud`）；需要新增页面时写一条 Flyway 迁移插入该行，不再有第二个开发宿主，也不再有贡献者可写/只读之分。

```kotlin
interface ExamplePlanService : IExcelService<ExamplePlan>

class ExamplePlanController(
    override val service: ExamplePlanService,
) : CrudController<ExamplePlan>, ExcelController<ExamplePlan>

@Single
class ExamplePlanServiceImpl : ExcelServiceImpl<ExamplePlan>(), ExamplePlanService
```

生成器继续为 Controller 构造注入具体 `ExamplePlanService`，便于业务扩展落在类型化 Service。纯手写 `CrudController<E>` 可以省略 `service`，默认实现会按 `IService<E>` 的完整泛型继承关系从根依赖容器中唯一解析实现。

自定义契约支持 HTTP、SSE 和 WebSocket。HTTP 契约可以在 Studio 的 APIs 视图直接发起请求；SSE 和 WebSocket 会进入同一份 OpenAPI 元数据并标记传输类型，但需要对应的协议客户端建立长连接。APIs 视图同时列出全部 OpenAPI 操作，并将缺少名称、分组或响应结构的历史接口标记为“待补”。

自定义投影路由可通过 `LowcodeRestContract.createCrudOperations(...)` 复用配置中的查询条件、状态开关和 Fetcher，不需要复制一套 Jimmer 查询。

Studio 字典同时生成强类型枚举和静态标签目录。响应翻译优先读取宿主数据库中的动态字典，未命中时再使用低代码字典快照，因此模型字段上的 `@Dict` 不需要额外复制一份种子 SQL。

Studio 函数默认使用 JEXL。函数体只能读取 `input` 并通过 `functions.call` 调用已声明依赖；运行时禁止创建对象、导入类、全局副作用、注解和 pragma。应用启用 Studio 时会从 `code_studio.lowcode_function` 读取最新定义，数据库版本优先于构建期快照，内容变更后下一次函数调用生效。Groovy 执行器只用于兼容存量函数，Studio 不允许新建 Groovy 函数。

`label/orderNo/listVisible/formVisible/formControl` 从字段元数据编译进既有 PostgreSQL / SQLite
运行时契约，供生成器产出列表/表单的列定义；旧快照缺少新增展示信息时应重新发布契约。
元数据保存、契约发布和后端重启是不同阶段，不能把保存成功当作上线。

页面渲染不读后端契约：列表/表单由 avue（`avue-crud` / `avue-form`）按前端 `option` 驱动，
列顺序、显隐、固定、排序与持久化归 avue 的列设置面板（`columnStateLoad` / `columnStateSave`）。
原来的 `GET /metadata` 展示投影端点已随自研 `@zjarlin/metadata-ui` 一起删除。
