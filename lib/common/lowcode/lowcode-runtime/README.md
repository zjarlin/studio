# 低代码运行时

> **2026-11-13 现状说明**：元数据管理后端、代码生成器（`build-tools/source-generation`、
`build-tools/dto-analysis`、`build-tools/web-ui`）与 `META-INF/code-studio/contributor.json`
贡献者机制**已从本仓库整体删除**。本运行时保留的只有**运行时契约消费面**：`LowcodeRuntimeControllers`
用 `getAll<Controller>()` 安装契约路由，`db/migration` 与 `db/migration-sqlite` 下的
`R__lowcode_runtime_contract_*.sql` 是运行时的契约来源，必须保留。
`code-studio refresh` / `code-studio sync` / `compileCodeStudioSources` / `generateCodeStudioSources`
均**已不存在**，不要按它执行命令。

## 已删除的东西

| 已删除 | 曾经的职责 |
| --- | --- |
| `build-tools/source-generation` | KSP 处理器：把 Models 元数据编译成实体 / Service / Controller / DTO 源码 |
| `build-tools/dto-analysis` | DTO 分析插件：为生成器补齐请求体 / 响应体 Schema |
| `build-tools/web-ui` | 元数据编辑工作台的构建插件 |
| `META-INF/code-studio/contributor.json` 贡献者机制 | 声明「谁贡献了哪些元数据」「依赖闭包如何拼装」；工作区的 `.code-studio/contributors.json` 只剩 `code-studio` CLI 的模块登记用途 |
| `code-studio refresh` / `code-studio sync` / `code-studio generate frontend` | 物化生成产物、回灌前端页面 |
| Studio 元数据后端（`StudioStarter`、`code_studio` schema、10 个元数据页面） | 在 PostgreSQL 里编辑模型、字典、DTO、契约 |

现在只有两条路：

1. **界面 = 运行时元数据。** 一行 `runtime_resource(code, definition)`，`definition` 是 Avue 原生 `option`；
   前端 `@zjarlin/runtime-crud-ui`（`packages/common/runtime-crud`）按它渲染列表与表单，
   后端 `lib/common/crud/runtime-crud` 对**已存在的表**做参数化 JDBC CRUD。
   不新增 Jimmer 实体、不新增 Controller、不新增 Service、不改表结构；只支持 PostgreSQL 与 SQLite，
   两套方言迁移成对维护。新增页面就是写一条 Flyway 迁移插入这一行。
2. **后端领域代码 = 手写 Kotlin。** 聚合不变量、跨聚合事务、授权决策、设备命令、调度、外部副作用、
   宿主适配都直接写在 `lib/{biz,system,common}/<feature>` 中，不再由编译器产出。

`lib/common/lsi` 保留的是**只读**的 LSI 元数据与解析面：

| 模块 | 职责 |
| --- | --- |
| `validation` | 校验规则声明（`LsiValidationRule*`）与规则元数据提供端 SPI，由 `lowcode-runtime` 解释执行 |
| `lowcode-contract-migration` | `R__lowcode_runtime_contract_*.sql` 快照的只读解析器，供构建校验与回归测试使用 |

`R__` 快照本身是手工维护的 SQL 资源，写在功能模块的 `src/main/resources/db/migration` 与
`db/migration-sqlite` 下；改契约就改这两份文件，没有生成器可跑。

存量 `generated/*.kt`（`iot-scada`、`iot-assembly`、`iot-alarm` 等）按**手写源码**继续维护：
它们不再带生成标记，也不存在「下次 sync 会覆盖」的约定，改它们就和改普通 Kotlin 文件一样。

`label/orderNo/listVisible/formVisible/formControl` 现在是 Avue `option` 里的列属性，
不再「编译进契约」；旧快照缺少展示信息时，直接改 `runtime_resource.definition` 或对应模块的 `R__` 快照。

页面渲染不读后端契约：列表/表单由 avue（`avue-crud` / `avue-form`）按前端 `option` 驱动，
列顺序、显隐、固定、排序与持久化归 avue 的列设置面板（`columnStateLoad` / `columnStateSave`）。
原来的 `GET /metadata` 展示投影端点已随自研 `@zjarlin/metadata-ui` 一起删除。
