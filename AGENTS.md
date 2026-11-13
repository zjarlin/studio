# 仓库开发约束

## Feature 文档归档

- 完成约定范围并记录证据的 `.feature` 与 Markdown 功能计划移入 `docs/finished/`，同步修正引用；日常检索、规划和进度汇报默认排除该目录，不重复跟进。
- 混合文档拆出完成阶段，活动文档保留未完成项和必要上下文；缺少约定验收证据时不得标为完成。
- 功能进度由活动规格唯一维护；模块 README、API 与使用说明仍就近保留，不随 feature 归档。消费宿主可在自己的活动索引链接 Studio 规格，不复制一份状态清单。

## 角色定位

- 始终以可复用库和平台能力的作者身份设计、实现和审查代码，不以单一业务项目开发者的方式写代码。
- Studio 只承载前端复用包、后端库、构建工具与契约生成器；不得出现 `apps/` 或任何应用壳，应用入口归消费仓库的宿主。
- 公共 API、模块边界、配置模型和默认行为必须适用于多个宿主、多个行业和多个部署环境。
- 优先提供语义清晰的 API、SPI、依赖注入和配置扩展点，不在库内堆叠业务条件分支或宿主专用适配。

## 通用化要求

- 只有仓库根目录名称可以保留当前项目名；源码、配置、环境变量、包名、类名、模块名、制品名、存储键、日志标识、展示文本和示例数据中不得复用该品牌名称或其大小写变体。
- 不得硬编码公司、客户、项目、厂区、租户、设备、服务器地址、数据库地址、账号、凭据或部署目录。
- 默认值必须是安全、中性且可在本地独立运行的通用值；具体业务值由宿主配置注入。
- 业务示例只能放在明确的示例或测试边界中，并使用 `Example`、`Demo`、`Application` 等中性名称。
- 不把当前宿主的接口兼容、数据结构或工作流误认为库的通用领域模型；确需兼容时，通过独立适配层实现。
- 前端通用组件按泛化功能命名，不按数据源、业务域、页面或宿主命名；`packages/common/*` 不得出现 `DictSelect`、`DictTag`、`UserSelect` 这类业务名，也不得暴露 `dictType`、`userId` 等业务参数；特化接口在 `system` / `biz` / 功能包以薄包装实现。完整规范见 `packages/vue-component-convention.md`。

## 依赖约束

- 严禁直接或间接引入任何 Hutool 制品，源码中不得出现 `cn.hutool` 引用；新增或升级依赖后必须检查实际解析的依赖图，发现传递引入时必须显式排除或替换依赖来源。
- 低代码导入导出的元数据、模板、表头映射、字典、校验、行转换和实体转换必须由仓库自研；Apache POI 仅允许作为 `.xls`/`.xlsx` 文件格式读写层。严禁直接或间接引入或使用 FastExcel、AutoPoi 等第三方 Excel 业务封装，其 API 不得出现在运行时实现、生成器、业务 Provider 或测试辅助代码中。

## 库的 Agent 使用指南

- 新增可复用 `lib` 时，必须在模块根目录配套 `AGENTS.md`，教会消费该库和维护该库的 Agent 如何正确使用；修改公共 API、依赖或运行方式时同步更新。
- 内容至少包括：适用场景与职责边界、真实依赖入口、公共 API 与最小使用示例、配置和运行依赖、生命周期与错误处理、验证命令及其工作目录。
- 使用指南必须指向真实源码、测试或脚本；未发布的模块写明仓库依赖路径，不得虚构 Maven 坐标、启动入口或验证结果。
- 明确应复用的现有库、不能泄漏的实现细节及宿主负责的事项，避免 Agent 绕过公共接口或重复实现协议和框架能力。
- `README.md` 提供该 `AGENTS.md` 的入口；可链接已有详细文档，避免复制大段易失效内容。功能包仍按要求维护各自的 `README.md`。

## 加密约束

- 加解密必须优先使用经过广泛验证的知名库和标准协议；业务代码不得直接使用底层密码 API 自行拼装密钥派生、随机数、nonce、认证标签、编码或密文格式。
- 允许在通用 `lib` 模块提供不泄漏具体密码库类型的薄层封装，将算法选择和序列化细节收口，对调用方只暴露一行可用的 `encrypt(value)`、`decrypt(value)` 等语义 API。
- 历史密文兼容只能集中在加密边界或独立适配层，并保持只读；新写入必须使用成熟库生成的标准格式，同时以固定历史密文样本覆盖兼容回归。

## 元数据与编译器优先

- 将稳定、结构化的元数据作为单一事实源。编译期由编译器或生成器产出可重复推导的实体、DTO、路由、OpenAPI 和客户端契约；界面（表单、列表、查询、按钮、导入导出）不写代码、不由生成器产出，而是组件的 option 元数据 + `runtime-crud` 解释执行。
- 实现常规业务功能前，先检查现有元数据、LSI 中间态、编译器、生成器和 SPI 扩展点；可普遍复用的缺失能力应上收到平台生成链路，不在各业务模块重复手写。
- 不手工修改可重复物化的生成产物。实体 `Controller` 和 `ServiceImpl` 是例外：它们由元数据首次生成并带有签名，之后允许承载无法安全推导的业务传输或领域逻辑，后续物化只校验签名且不覆盖人工内容。完全手写的 Controller 也允许放在功能 `generated/controller`，但不得伪造生成标记或低代码签名，生成同步必须保留这类人工文件并在元数据出现同名 Controller 时报告冲突。其余生成必须确定性、可追溯且可测试；模型、字典、DTO 等编译期元数据以仓库内声明和已生成产物为事实源，构建和 CI 不连接任何元数据库、不导出也不打包元数据快照。界面元数据已取消独立元数据服务：运行时读写 `runtime_resource(code, definition)`，`definition` 即组件库（Avue）的 option，由 `runtime-crud` 解释执行 CRUD；存储只支持 PostgreSQL 与 SQLite，两套方言迁移成对维护。桌面离线运行使用同一生成代码、SQLite 迁移和运行时字典。
- 生成的实体 `ServiceImpl` 子类必须保持空构造：`entityClass` 由通用基类从泛型继承链反射解析，`modelCode` 使用 `this::class.qualifiedName.orEmpty()`，`LowcodeContractResolver` 与 `LowcodeRouteRuntimeProvider` 由基类通过 Koin 获取；不得在生成实现中重复声明或透传这四项参数。
- 手写代码只保留编译器无法从结构化元数据安全推导的部分，例如聚合不变量、跨聚合事务、授权决策、设备命令、调度算法、外部副作用编排和宿主适配；这些实现通过类型化绑定或 SPI 接入生成主干。
- 跨平台编译器统一收敛到 `Lsi*` 中间态；KSP、APT、数据库和配置只是元数据提供端，Poet 和具体渲染技术只能出现在生成边界。
- 修改元数据契约或生成器时，必须同时提供元数据校验、编译器或快照测试，并对关键生成路由做运行时集成验证。

## Controller 归属

- 业务 HTTP 传输统一归为 `Controller` 概念。任何安装 Ktor `Route` 的类、`*Routes` 函数、`*Routes.kt` 文件、`*RouteContributor` 或同类入口，本质都是 Controller，不得作为平行概念保留。
- 功能已有元数据生成的 `generated/controller/*Controller.kt` 时，自定义端点、鉴权、请求解析、流式响应和 OpenAPI 传输逻辑必须合入该 Controller，删除同路由前缀下平行的 Route/RouteContributor。Controller 保留元数据签名，并在覆写 `install` 时继续安装生成的 CRUD 主干。
- 功能尚无可对应的生成 Controller 时，先补元数据 Controller/Contract 归属；确实无法元数据化的宿主或框架装配边界也必须以 `*Controller` 命名并放在功能 `generated/controller`，不得携带生成标记，也不得回退到 `Routes` 或 `RouteContributor` 命名。
- Controller 文件只保留传输编排。不安装 Route 的输入规范化、文件编解码、领域计算、存储和可复用 OpenAPI 模型应拆到同功能的 `internal` 边界，避免为了合并路由造成过大单文件。
- 测试应通过 Controller 的 `install` 验证真实路由，不再直接调用独立 `*Routes` 函数。交付前必须扫描全仓生产源码，确认不存在 `*Routes.kt`、`*RouteContributor` 和 `fun Route.*Routes` 传输入口。

## Ktor 响应约束

- `call.respond*` 必须作为独立响应语句，不得内联在单行路由块、`return`、Elvis 表达式或其他调用中。
- 请求解析、参数转换、Service 调用、响应对象构造和 `call.respond*` 发送必须分成独立语句，一行只表达一个逻辑步骤。
- `call.respond*` 只传入已经准备好的值或响应元数据，禁止在参数中直接调用 `call.receive*`、Service、构造器或转换函数；流式响应 API 要求的 writer lambda 除外。
- 生成路由必须由生成器直接产出上述形态，不得修改生成产物补救。

## 模块归属（后端 lib / 前端 packages）

业务放 `biz`、系统放 `system`、通用放 `common`：后端在 `lib/{biz,system,common}/<name>`，前端在 `packages/{biz,system,common}/<name>`。一个功能只落一处，两个目录树用同一套 `<name>` 归属。

- **业务 `biz`**：面向具体领域与租户，含领域模型、业务不变量、授权与业务页面，换租户即无意义。后端 `lib/biz/{iot,iot-driver,iot-workorder,report,scada,site}`；前端 `packages/biz/{iot,scada-ui}`。
- **租户是唯一隔离维度，没有「业务项目」**：`tenant_id`（后端）+ `visit-tenant-id`（传输）就是全部隔离语义，天津北玻、水处理厂各自是一个租户。此前的 `iot_project` / `project_id` / 顶栏项目下拉 / `lib/biz/biz-project` / `packages/biz/project` 已整体退役，`V20261111_180000`、`V20261111_190000`、`V20261111_193000` 负责数据与元数据侧的清理。全局租户切换归 `packages/system/system-tenant`（`src/components/TenantSelect.vue`），宿主只消费，不再有第二个项目上下文。
  唯一约束一律「租户内唯一」（如 `uk_iot_device_device_key(tenant_id, device_key)`）；跨租户代访问要求 `GET:/system/tenant/**` 或 `*:*`，其余主体看到的是自己租户的数据。需要在新表上做隔离时补 `tenant_id` 与租户内唯一索引，不要再引入第二层分组维度。
- **系统 `system`**：平台内置、宿主选装的通用业务底座。后端 `lib/system/{user,tenant,file,message,mail,sms,oauth2,area,logger,audit-model,foundation,agent}`；前端 `packages/system/{system-user,system-tenant,system-file,system-message,system-mail,system-sms,system-oauth2,system-area,system-logger,system-foundation,system-agent,system-api}`。
- **通用 `common`**：与具体业务无关的技术能力。后端 `lib/common/{cache,crypto,text,database,web,logging,observability,scheduling,security,object-storage,openapi,captcha,plugin,metadata,lowcode,compiler,banner,business-controller,core,crud,dependency-injection,dictionary}`；前端 `packages/common/{ui-kit,canvas-kernel,openapi-workbench,permission-meta,cli,element-picker,devtools,runtime-crud,config-center,online-openapi,axios-configuration,page-agent}`。

判定顺序：有领域模型或业务不变量 → `biz`；是平台自带的通用业务底座 → `system`；只是与领域无关的技术能力（缓存、加密、文本、存储、UI 基础件）→ `common`。

- 依赖方向单向：`biz → system | common`；`system`、`common` 反向依赖 `biz` 属缺陷。
- **IoT 只有一个家：`lib/biz/iot/`。** 业务聚合（`lib/biz/iot` 本体：产品、设备、装配、采集、告警、组态资产）与协议驱动（`device-api`、`device-runtime`、`thing-model`、`spi-iot-driver`、`protocol-*`、`impl-iot-*`）在这个目录下平级共存，模块名不变（仍是 `-m iot`、`-m protocol-reader`）。两者本来就由同一个宿主一起引入，拆成 `biz/iot` + `common/iot` 只会让人以为可以单独使用；不要为了「分层好看」把它们再拆开，也不要在别处留第二份协议或驱动。
- 判断一个模块该不该进 `biz/iot`：它是否只对 IoT 领域有意义。协议编解码、驱动 SPI、物模型映射都只服务设备采集，跟具体租户无关但也没有通用价值，因此就近放在 `biz/iot`，不再单开 `common/iot`。
- 顶层 `lib/<name>`、`packages/<name>`、`packages/system-<feature>` 已全部迁入三桶；新增一律按三桶归位，不得再往顶层或旧命名添新库。
- 搬迁一个库是改一组登记面，不是只挪目录：宿主 `project.yaml` 的模块通配（`lib/biz/iot` 这类「既自身是模块又含子模块」的目录要额外写一条 `lib/biz/iot/*`）、各 `module.yaml` 的相对依赖与 `moduleId`、`.code-studio/contributors.json`、宿主 `ui/vite.config.ts` 的 alias 与 `ui/package.json` 的显式页面包依赖都要同时改；只动一处会静默漏掉模块或页面。

## 前端页面来源

- Studio 仓库只提供后端 API、OpenAPI 契约、元数据编译器和可复用功能包，不维护、构建或托管独立的 Web 工作台。
- 宿主前端统一使用 Vue 3。应用壳、路由装配和应用专属页面归宿主仓库的 `ui/`；legacy 的 `apps/<application>/ui` 只属于历史消费仓库布局，不是 Studio 自身的目录。
- 前端复用一律放 `packages/{biz,system,common}/<name>`（`package.json` + `pages.ts` + `src/`，归属见「模块归属」），宿主按 `package.json.dependencies` 消费包的 `/pages` 导出，由 `pageCatalog()` 统一装配，不复制页面。
- 与业务数据源无关的通用组件必须下沉 `packages/common/*`，不得在宿主 `ui/` 与 Studio 各留一份；业务特化接口不修改通用组件，按 `packages/vue-component-convention.md` 的 `h(Generic, mergeProps(useAttrs(), derived), useSlots())` 格式透传 attrs 与 slots。
- 后端复用一律放 `lib/{biz,system,common}/<name>`（归属见「模块归属」）；不再有「全栈库」：`lib/full-stack-{scada,report,site}` 已拆成 `lib/biz/{scada,report,site}` + `packages/biz/scada-ui`；官网管理页面由 official-app 自有前端承担，不回迁 Studio 包。
- 功能包内的 `ui` 只存放可被宿主 Vue 工程消费的页面、API 和注册元数据，不得自行引入第二套应用壳或静态资源服务器。
- 修改后端传输模型或端点时同步生成并校验 OpenAPI；具体客户端生成和页面构建由宿主 Vue 工程负责，Studio 构建链不得恢复前端打包插件。

## 线上排查入口（Vue DevTools）

- 每个部署到公网的管理后台都要能在「个性化设置」里打开 Vue DevTools；逻辑只允许出现在 `packages/common/devtools`，宿主不得自带副本、手写 hook 或另起入口。
- 宿主必须同时满足三件事，缺一不可：`vue({ features: { prodDevtools: true } })`（否则产出的组件树是空的）、在 `createApp()` / `mount()` 之前 `installDevTools()`、`vueDevTools()` 把客户端拷进 `dist/devtools/`。
- 入口必须做权限门控（默认仅 `super_admin`，演示模式放行），DevTools 能看到全部组件状态，不能对任意登录用户开放。
- 静态资源路径 `/devtools/` 由网关直接服务，不得回落到 SPA 的 `index.html`；改动接入方式时同步 `packages/common/devtools/AGENTS.md` 与 CLI 模板。

## 交付检查

- 新增能力前按「模块归属」判断它属 `biz`、`system` 还是 `common`，以及属通用库、宿主适配层还是业务应用；禁止把业务实现下沉到 `system`/`common`。
- 修改公共契约时检查兼容性、可配置性、错误语义和跨宿主复用能力，并提供相应测试。
- 新增常规业务代码时，确认已优先采用元数据和编译器，且所有手写部分都属于明确的领域逻辑或适配边界。
- 检查所有 `call.respond*` 都是独立响应语句，且没有内联请求解析、Service 调用、响应构造或转换逻辑。
- 完成修改后扫描源码、配置、文档和有效路径，确认没有品牌前缀或业务环境硬编码残留。
