# 仓库开发约束

## Feature 文档归档

- 完成约定范围并记录证据的 `.feature` 与 Markdown 功能计划移入 `docs/finished/`，同步修正引用；日常检索、规划和进度汇报默认排除该目录，不重复跟进。
- 混合文档拆出完成阶段，活动文档保留未完成项和必要上下文；缺少约定验收证据时不得标为完成。
- 功能进度由活动规格唯一维护；模块 README、API 与使用说明仍就近保留，不随 feature 归档。消费宿主可在自己的活动索引链接 Studio 规格，不复制一份状态清单。

## 角色定位

- 始终以可复用库和平台能力的作者身份设计、实现和审查代码，不以单一业务项目开发者的方式写代码。
- Studio 只承载前端复用包、后端库与构建工具；不得出现 `apps/` 或任何应用壳，应用入口归消费仓库的宿主。元数据编辑器与代码生成器已于 2026-11-13 整体删除。
- 公共 API、模块边界、配置模型和默认行为必须适用于多个宿主、多个行业和多个部署环境。
- 优先提供语义清晰的 API、SPI、依赖注入和配置扩展点，不在库内堆叠业务条件分支或宿主专用适配。

## 通用化要求

- 只有仓库根目录名称可以保留当前项目名；源码、配置、环境变量、包名、类名、模块名、制品名、存储键、日志标识、展示文本和示例数据中不得复用该品牌名称或其大小写变体。
- 不得硬编码公司、客户、项目、厂区、租户、设备、服务器地址、数据库地址、账号、凭据或部署目录。
- 默认值必须是安全、中性且可在本地独立运行的通用值；具体业务值由宿主配置注入。
- 业务示例只能放在明确的示例或测试边界中，并使用 `Example`、`Demo`、`Application` 等中性名称。
- 不把当前宿主的接口兼容、数据结构或工作流误认为库的通用领域模型；确需兼容时，通过独立适配层实现。
- 命名分工固定：**包名与目录名用 kebab-case 且不带大写，组件名（`.vue` 文件名与 `defineOptions({ name })`）用 PascalCase**；`bun run test:naming` 会挡住 `components/DictTag/`、`system/sms/smsChannel/`、`preview-wrapper.vue` 这类写法。
- 前端通用组件按泛化功能命名，不按数据源、业务域、页面或宿主命名；`packages/common/*` 不得出现 `DictSelect`、`DictTag`、`UserSelect` 这类业务名，也不得暴露 `dictType`、`userId` 等业务参数；特化接口在 `system` / `biz` / 功能包以薄包装实现。完整规范见 `packages/vue-component-convention.md`。

## 标识由名称派生

- **凡是「xx 标识」的字段，都由同一张表里的名称字段派生，不接受手输**：中文转拼音 + camelCase
  （`设备模型` → `sheBeiMoXing`、`1号泵` → `_1HaoBeng`）。标识是点位、告警、组态、采集绑定的对齐键，
  写进数据库后再改名会让这些引用集体失联，所以表单上只读、接口侧不采信客户端传值。
- 派生规则**只有一份**：`@zjarlin/ui-foundation/value/name-identifier`（`identifierFromName` /
  `uniqueIdentifierFromName`），拼接规则在同包 `value/identifier`（`IDENTIFIER_MAX_LENGTH`、
  `uniqueIdentifier`）。禁止在业务包里再写一份 `toPinyinIdentifier`、手写字符表或另一套切词参数 ——
  两套规则会生成**两个不同的标识**，而标识一旦落库就无法纠正。
- 实现位置固定：前端显示用派生值（跟着名称实时变，保存后不再变）。**落库口径默认在后端**：
  `insert` 时按名称派生、`update` 时该列不出现在可写列清单里 —— 两处都要有，绕过表单直接
  打接口也必须改不动。**迁移期的例外**是 `iot-device` 的旧协议写侧：它是 JVM 的翻译层，
  判据是「同一请求两端同结果」，而 JVM 不派生，所以那里两列可写、原样透传
  （见 `packages/biz/iot/iot-device/AGENTS.md` 与宿主 `AGENTS.md`）。别把这个例外
  推广到别的资源：SCADA 资产那一族的「后端拒改」没变。
- 同表重名按 `uniqueIdentifier` 加序号（`wenDu2`、`_1HaoBeng2`），不生成 `xxxCopy` / `xxx_2` 这类形状；
  序号规则同样只有一份，界面预期与落库值必须一致。
- 名称里没有任何可转成字母/数字的字符时（纯符号），不要编造 `untitled` 之类回退名：
  报「请填写名称」，让脏数据进不来。
- 适用范围是本仓**自有的业务资源标识**：名称字段存在、且标识被点位/告警/组态引用的那一层
  （产品 / 设备 / 物模型及其属性·动作·事件 / SCADA 变量与函数 / 设备工作台发布的 WoT 模型键 /
  图元工坊的项目图元）。
  组件标识由「协议码 + 模型键」拼出，没有独立名称；SCADA 变量与函数的 `code` 由 `asset-key.mjs`
  （`frontend/project-assets/asset-key.mjs`）按名称派生，上限 80 对齐后端 `PLAIN_CODE`，
  且与「画面之外的一切」共用撞名命名空间（后端 `validateIdentity()` 的 `kind !== 'SCREEN'`）。
  复合图元标识同样派生（`scada-editor/frontend/graphics/composition/symbol-code.mjs` 的
  `compositionCodeFromName`，`custom_` 前缀 + 名称拼音，主体上限 73 = 后端 `SYMBOL_CODE` 的 80 减前缀）；
  流程标识（`scada-flow/frontend/flow/flow-code.mjs`）与接口资产标识
  （`online-openapi/frontend/api-code.mjs`）同理，上限都取 80 对齐后端 `PLAIN_CODE`。
  **图元工坊**（`scada-symbols/frontend/graphics/symbol-editor/symbol-code.mjs` 的
  `symbolCodeFromName`）同样是 `custom_` + 名称拼音、主体上限 73，与复合图元同形：
  两者的标识都是「项目图元」标识，落库后共用同一条拒改判据；早先这里是 `custom_1` 序号，
  和名称无关、事后既猜不出也找不回。
  **唯一例外**是 OpenAPI / curl 导入：文档自带 `operationId` 时按文档标识落库，否则同一份文档重导入会
  生成第二批接口。画面 / 页面 / 大屏的 `code` 仍由作者填但后端拒改 —— 改成派生要先评估
  `iot_scada_asset` 唯一索引与跨租户工程包按 code 引用，需另立规格。
  **系统管理域的 `code`（角色、岗位、短信模板这类）不在范围内**：
  它们与既有后端契约逐字对齐、被外部系统按值引用，改造要另立规格，别顺手「统一」成拼音。
  `iot_rule` 的 `ruleCode` 也不在范围内：它要打的 `general-rule-engine` 端点在本仓 TS 后端不存在。

## 目录与导入边界

- **同一目录达到 3 个及以上源文件，就按职责建子目录**，不要继续平铺。源码包根只保留公开接线入口（`index.ts` / `di.ts`），实现放进能说明职责的子目录；`package.json`、README、AGENTS 与测试仍按既有约定留在包根或自己的 `tests/`。
- **最小内聚优先**：同一功能的实现、类型、纯函数、组件、样式与测试就近放在同一目录，优先使用同目录相对引用；不要仅因文件类型相同就把互不相关的文件堆进 `utils/`、`misc/` 这类无法判断归属的桶。
- **尽量不跨目录导包**：包内跨切片复用时，只从对方目录的 `index.ts` 或明确声明的入口引用，不写 `../另一职责/内部文件`；跨包只消费 `package.json` 的 `exports` 或宿主已登记的公开别名，不得绕过入口直接引用另一个包的内部目录。
- 目录按职责命名，一个文件只表达一件事；需要跨切片共享的能力先判断是否应下沉为独立公共包，不要在两侧各留一份实现或相互反向引用。

## 文档与截图内聚

- 组件/功能的 README、截图、示例是它的**一部分**，跟着实现走：`packages/<bucket>/<pkg>/frontend/components/<component-name>/README.md` 与同目录 `docs/*.png`（目录 kebab、文件 Pascal）。
- 组件目录只有两层语义：`frontend/components/<component-name>/` 是组件本身，`frontend/components/high-level/<component-name>/` 是**唯一允许的分组**（权限门、内容外壳、集合矩阵、注册表解析器、整页兜底这类「模板里只剩结构或插槽」的组合件）。分组只有一层，`high-level/` 自身不是组件；判据与迁移清单见 [界面组件约定](packages/vue-component-convention.md) §3.2 与 [分组说明](packages/common/ui-kit/frontend/components/high-level/README.md)。
- 包级 `README.md` 只做索引：组件表里放相对链接（`./frontend/components/table/README.md`），不复制正文、不托管图片。
- 禁止 `docs/components/`、`docs/screenshots/`、`assets/gallery/` 这类跨组件聚合图片目录。图片唯一副本必须和它描述的组件同目录，否则组件包被单独复用/搬走时文档立刻失效，同时两份文件会在不同时间点各自更新。
- 截图产物路径写在生成工具的用例清单里（`ui/scripts/component-shots/cases/catalog.mjs`），一律指向组件自己的 `docs/`；工具集中，产物不集中。
- 新增 UI 组件时同时补它的 `README.md` 与至少一张真实渲染截图；无法截图（依赖外部密钥、真实后端、硬件）的组件，在 README 里写明**为什么没有**，不留空占位。
- 这条约束**已由门禁强制**，不要只当作风格建议：`bun run test:component-docs` 会检查每个组件都有 README、截图落在自己 `docs/` 且被 README 引用、无死图、无图必须写明原因。新增组件时它会直接红，比事后补文档省事。
- 组件 `README.md` 是给人读的，**不参与** Prettier 文档格式化：本仓没有 markdown 格式门禁（`bun run check` 只跑 test / typecheck）。不要为对齐表格跑 `prettier --write **/*.md`，那会重排中文段落与实际表格列宽，让 diff 失去可读性。

## 依赖约束

- 严禁直接或间接引入任何 Hutool 制品，源码中不得出现 `cn.hutool` 引用；新增或升级依赖后必须检查实际解析的依赖图，发现传递引入时必须显式排除或替换依赖来源。
- 低代码导入导出的元数据、模板、表头映射、字典、校验、行转换和实体转换必须由仓库自研；Apache POI 仅允许作为 `.xls`/`.xlsx` 文件格式读写层。严禁直接或间接引入或使用 FastExcel、AutoPoi 等第三方 Excel 业务封装，其 API 不得出现在运行时实现、业务 Provider 或测试辅助代码中。

### 包管理器与依赖安装（全仓只认 bun）

- 全仓统一 **bun workspaces**（`packageManager: bun@1.4.2`、`bunfig.toml` 的
  `linker = "hoisted"` + `exact = true`）。宿主的根 `bun.lock` 是唯一真源；studio 单独检出时
  本目录的 `bun.lock`（已提交）是唯一真源。**不要**再生成 `pnpm-lock.yaml` /
  `pnpm-workspace.yaml` / `package-lock.json`。
- 守卫实现在 `scripts/lib/package-manager.mjs`，**studio 是唯一能单独检出的半边**，
  所以这份实现住在这里而不是宿主。宿主 `scripts/lib/package-manager.mjs` 只 `export *` 转发，
  四个入口（仓库根 / `ui` / `backend-ts` / 本目录）共用同一份判据与文案。
- `scripts/tests/package-manager.test.mjs`（`bun run test:package-manager`，已挂进 `bun run test`）
  钉住判据本身：四种安装器的结论、bun 版本下限、以及**四个入口结论逐条一致**
  （任何一处被复制成第二份实现，那条用例会先红）。下限常量与 `packageManager` /
  `engines.bun` 的三方一致性也在同一处断言。
- 本目录 `preinstall` 是**三段式**：`assert-package-manager.mjs` →
  `assert-standalone-install.mjs`。后者在宿主仓库里拦「进 `studio/` 单独 install」
  （会就地造出第二棵 `studio/node_modules`）；被改写且已被 git 跟踪的 `bun.lock`
  用 `git checkout -- bun.lock` 还原，未跟踪的才挪到 `/tmp`。
- 版本下限 `>= 1.4.2` 由 `engines.bun` 声明，守卫只拒绝更旧的 bun（不钉死小版本）；
  CI 仍钉死 `1.4.2` 保证可复现。裸 `bun test` 会绕过 `package.json` 脚本，一律 `bun run test`。
- 版本号本身只有宿主根 `package.json` 的 `packageManager` 一处真源；`studio/package.json`
  的 `packageManager` / `engines.bun` 是**副本**，由宿主的
  `node scripts/check-bun-version.mjs` 一并断言（studio 单独检出时没有那个脚本，
  所以 `package-manager.test.mjs` 只钉住本目录内的三方一致，跨仓的部分归宿主门禁）。
- 包内 `typecheck` 写 `tsc`，不写 `bun x tsc` / `npx tsc`：`.bin/tsc` 此刻指向 TS 7 原生
  `tsgo`（`@typescript/native`），而 `bun x tsc` 在同时声明两个 TypeScript 时解析有歧义，
  找不到可执行文件时**退出码仍是 0**（门禁空转）。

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

## 元数据优先（生成链已退役）

**2026-11-13 起，本仓库没有代码生成器，也没有元数据编译器。** `build-tools/source-generation`、
`build-tools/dto-analysis`、`build-tools/web-ui`、贡献者机制（`META-INF/code-studio/contributor.json`）、
`code-studio refresh|sync|generate` 与 Studio 元数据后端（`StudioStarter`、`code_studio` schema、
10 个元数据页面）已整体删除；**2026-11-14 起脚手架 CLI 本身（`packages/common/cli`：`init` / `add app` /
`add library` / `generate pipeline`、admin-shell 与 desktop 宿主模板、npm 发布工作流）也已删除**，
新宿主以 `studio` 子模块手工接入。不要再新增、恢复或依赖编译期生成与工程脚手架，也不要写「等生成器补上」
这类与现状矛盾的说明。

- **界面一律走运行时元数据。** 给一张**已存在**的表做列表 / 查询 / 新增 / 编辑 / 删除页面，不写业务代码：
  往 `runtime_resource(code, definition)` 插一行，`definition` 是 **Avue 原生 `option`**（列、表单、按钮、
  查询、字典、`addDisabled` / `editDisabled` 都在 `option` 里），前端 `packages/common/infra/runtime-crud`
  按它渲染，后端 `packages/system/system-runtime-crud` 用 ts-grm 的 `Db` 拼参数化写入口。判据只有一条：表已存在、字段已存在 →
  登记元数据；不新增实体、不新增 Controller、不新增 Service、不改表结构。
- **每列的非展示信息放 `storage`。** `definition.option.column[].storage` 描述物理列名、类型、
  nullable 以及 `create` / `update` 是否可写；下发 `metadata` 时后端会剥掉它，并把它翻译成 Avue 的
  `addDisabled` / `editDisabled`。Avue 是整表单提交，所以**只读列必须被忽略而不是 400**。
- **只支持 PostgreSQL 与 SQLite**，`requireDialect` 只放行这两个方言，`db/migration` 与 `db/migration-sqlite`
  成对维护。新增一条资源 = 一条 Flyway 迁移（PG）+ 对应 SQLite 迁移。
- **后端领域代码一律手写。** 聚合不变量、跨聚合事务、授权决策、设备命令、调度算法、外部副作用编排、
  宿主适配直接写在 `packages/{biz,system,common}/<feature>/backend` 里，通过 Inversify 注入或 SPI 接入；
  不再有「编译器从元数据推导」这一层。
- **手写优先，元数据兜底判断顺序**：先看能不能用运行时元数据（只读/读写 Avue 资源）；不能覆盖的交互
  （装配画布、组态、向导、实时流）就写手写页面 + 手写 Controller。
- 历史 `generated/*.kt`（`iot-scada`、`iot-assembly`、`iot-alarm` 等 423 个文件）只存在于 Kotlin 冻结镜像里，
  本仓没有 Kotlin 源码；对应的 TS 包按普通手写源码维护，不需要「先补元数据」。
- 原 Kotlin `common/lsi` 的只读面落在 `packages/system/system-api/backend/lowcode-contract.ts`
  （`R__lowcode_runtime_contract_*.sql` 的只读解析器）；校验规则声明与元数据提供端 SPI 在
  `packages/common/infra-backend/entity-model/backend`。
  `R__` 快照是手工维护的 SQL 资源，写在本仓 `migrations/postgres/<包路径>` 与 `migrations/sqlite/<包路径>` 下。
- 修改 `runtime_resource` 契约（`definition` 结构、权限键、路由）时，必须同时补 `runtime-crud` 的
  后端 `bun test`（`packages/system/system-runtime-crud/tests`）与前端浏览器验收（`bun run --cwd ui test:runtime-crud:browser`）。

## Controller 归属

- 业务 HTTP 传输统一归为 `Controller` 概念。任何 `routeApp`、`*Routes` 函数、`*RouteApp` 工厂或同类入口，本质都是 Controller，不得作为平行概念保留。
- **功能包内不写 `new Elysia()`。** Elysia 实例只有一个创建点：`@zjarlin/platform-http` 的 `defineRouteApp(...)`。Controller 声明 `routeKey` 与 `routeApp`，由平台的协议适配器装到宿主那一个 Elysia 上；功能包自己 `new Elysia()` 会让「一个应用」变成「每个包一个应用」，鉴权、错误翻译、OpenAPI 采集全部失效，且 `getAll(ApiController)` 收集不到它。
- 同一路由前缀下的自定义端点、鉴权、请求解析、流式响应和 OpenAPI 传输逻辑必须合入该前缀的那个 Controller，不要保留平行的 Route/Routes 入口。
- 确实无法成型的宿主或框架装配边界也必须以 `*Controller` 命名并登记进本包的 `backend/controllers.ts`，不得回退到 `Routes` 或 `RouteContributor` 命名。
- **路由不再手写鉴权。** `defineRouteApp` 自动装「非匿名路由需要主体」的切面（`packages/common/infra/platform-http/backend/route-auth.ts`），401 在进处理器之前就抛，文案是旧协议那句 `未登录或令牌已失效`。所以处理器第一行写 `requirePrincipalOf(context)` 现在是**冗余**的（本项目已全部删除），需要主体时用 `requireCurrentPrincipal()`，需要租户时用 `currentVisitTenantId()` —— 都从本次调用的流程上下文里现取，不再把 `HttpContext` 当形参往下传。真正公开的端点写 `detail: { anonymous: true }`，那是唯一的开口方式。新横切能力（审计、限流、事务、打点）一律用 `@zjarlin/aspectt` 的切入点表达式声明，不要再写第二套「标记 + 装饰器」AOP。
- Controller 文件只保留传输编排。请求形状规范化、文件编解码、领域计算、存储和可复用 OpenAPI 模型应拆到同功能的 `service/` 或 `model/`，避免为了合并路由造成过大单文件。
- 测试应通过 `routeAppsOf(...)` 装配后的真实路由验证端点（样板：宿主 `backend-ts/tests/contracts/anonymous-matrix.test.ts`），不要只测内部函数。

## 响应构造约束

- handler 只做一件事：把已准备好的值 `return` 出去，不得在 `return` 表达式里现场调 Service、解析请求体或转换形状。
- 请求解析、参数转换、Service 调用、响应对象构造必须分成独立语句，一行只表达一个逻辑步骤。
- 需要改状态码 / 头部时走平台提供的响应辅助（`@zjarlin/platform-http/backend`），不要在 handler 里手搓 `new Response(...)` 绕过错误翻译；流式响应 API 要求的 writer lambda 除外。
- 从 Kotlin 迁移过来的实现同样按上述形态维护，不要为了「保留原样」把多步内联写法留在里面。

## 模块归属（`packages/{biz,system,common}` 三桶）

业务放 `biz`、系统放 `system`、通用放 `common`：**前后端同住一个包**，`packages/{biz,system,common}/<name>/{shared,backend,frontend}`。本仓没有独立的「后端库」目录 —— 后端就是功能包的 `backend/` 半边，`shared/` 是两端共用的契约。一个功能只落一处。

- **业务 `biz`**：面向具体领域与租户，含领域模型、业务不变量、授权与业务页面，换租户即无意义。`packages/biz/iot/{iot-device,iot-data,iot-overview,iot-assembly,iot-driver,iot-alert,iot-rule,iot-workorder}`、`packages/biz/scada/{scada-ui,scada-kernel,scada-evaluator,scada-asset,…}`、`packages/biz/login-ui` —— 一个功能一个包，`iot-device` 只承载产品与设备，其他 IoT 能力各自独立成包，拆分只搬目录不改组件路径。
- **租户是唯一隔离维度，没有「业务项目」**：`tenant_id`（后端）+ `visit-tenant-id`（传输）就是全部隔离语义，天津北玻、水处理厂各自是一个租户。此前的 `iot_project` / `project_id` / 顶栏项目下拉 / `biz-project` / `packages/biz/project` 已整体退役，`V20261111_180000`、`V20261111_190000`、`V20261111_193000` 负责数据与元数据侧的清理。全局租户切换归 `packages/system/system-tenant`（`frontend/components/TenantSelect.vue`），宿主只消费，不再有第二个项目上下文。
  唯一约束一律「租户内唯一」（如 `uk_iot_device_device_key(tenant_id, device_key)`）；跨租户代访问要求 `GET:/system/tenant/**` 或 `*:*`，其余主体看到的是自己租户的数据。需要在新表上做隔离时补 `tenant_id` 与租户内唯一索引，不要再引入第二层分组维度。
- **系统 `system`**：平台内置、宿主选装的通用业务底座。`packages/system/{system-user,system-tenant,system-file,system-message,system-sms,system-oauth2,system-area,system-logger,system-foundation,system-agent,system-llm,system-api,system-auth,system-database,system-dict,system-permission,system-post,system-runtime-crud,system-user-profile}`（`system/mail` 的页面已删，三张表改由运行期资源 `mail_account` / `mail_template` / `mail_log` 接管），系统服务契约由 `common/ui-kit/system-services` 提供。`system-agent` 是**平台 AI 能力的唯一归属**（通用页面助手 + 业务聊天面板 + 两套 OpenAI 协议，原 `common/components/page-agent` 已并入）；它的模型配置页面因端点未迁移而单独拆成 `system-llm` 且**未装进宿主**，装页与装助手是两个独立决定。
- **通用 `common`**：与具体业务无关的技术能力。`packages/common/{ui-kit,components/{canvas-kernel,online-openapi,ui-foundation,finder,icon-rail,large-screen-cockpit},infra/{aspectt,captcha,config-center,cordis-ext,date-kit,json-kit,platform-bus,platform-http,runtime-crud,scalar-kit,tree-kit},infra-backend/{entity-model,grm-db,mqtt-ts,openapi-workbench,plc4x-ts,ts-grm-ext,ts-grm-migrate},infra-ui/{devtools,element-picker,http,i18n,layout,permission-meta,plugin-market}}`；`packages/common/infra-backend/plc4x-ts` 与 `packages/common/infra-backend/mqtt-ts` 是同一归属下的两个 **Node 半边协议包**（`shared/` + `backend/`，Cordis 插件，无 Vue 组件）：`plc4x-ts` 管采集型协议，`mqtt-ts` 管订阅型协议（mqtt.js 会话与 MQTT 地址 / 报文质量语义），两种协议底层各只此一份，不在 `biz/iot` 或宿主里再写一遍；`plc4x-ts` 的「协议词汇」同样只此一份 —— 地址换算、工程换算、读数质量码与「质量非 `OK` 即置空」的门控、类型名与字节宽度、Modbus 存储区（含驱动短名/功能码）与显示口径、字节序两套记法与中文标题、S7/三菱/欧姆龙/GE 的区表与地址上界，业务侧只渲染不维护第二份（判据见该包 AGENTS「不能做的事」）；`packages/common/infra/json-kit`、`packages/common/infra/tree-kit`、`packages/common/infra/date-kit` 与 `packages/common/infra/scalar-kit` 是同一归属下只有 `shared/` 的纯函数包（零运行时依赖，Node / Bun / 浏览器三边通用；JSON 解析与 `$` 指令键剥离、平铺列表↔树与树的遍历/查找/过滤、本地墙钟的格式化与归一、原始标量→协议形状的归一各只此一份）；`packages/common/components/ui-foundation`（`@zjarlin/ui-foundation`）是与组件像素无关的通用 UI 底座：值语义 / 样式与视觉 / 时间 / 文件 / 控制台 / Vue 辅助 / 通用枚举 / Table·Form·Crud 类型，原先混在 `ui-kit` 的 `utils/` 与 `types/` 里（后端 `di.ts` 引个 `EntityId` 就要背上整包 peer）；`packages/common/infra-ui/i18n`（`@zjarlin/i18n`）是扁平键国际化能力包：词条表、`host:i18n` 端口契约、vue-i18n 适配与自注册插件只此一份。

判定顺序：有领域模型或业务不变量 → `biz`；是平台自带的通用业务底座 → `system`；只是与领域无关的技术能力（缓存、加密、文本、存储、UI 基础件）→ `common`。

通用工具函数不许堆在功能文件里：判据是「这段逻辑认不认识表、租户、权限、字段类型」。不认识的通用能力（JSON 解析、时间格式化、标识生成等）一律落 `packages/common/<domain>-kit`，纯函数、零运行时依赖、带自己的 `AGENTS.md` + `README.md` 与测试；认识的业务校验（报错文案带业务字段名、默认值按业务语义取）留在功能文件。功能文件只写编排——不要在同一份代码里内置一套私有 `parseJson` / `isObject`，两份副本会各自漂移且让真实依赖关系看不出来。

- 依赖方向单向：`biz → system | common`；`system`、`common` 反向依赖 `biz` 属缺陷。
- **IoT 只有一个家：`packages/biz/iot/`。** 业务聚合（`iot` 本体：产品、设备、装配、采集、告警、组态资产）与协议驱动（`iot-driver` 的驱动编解码、`common/infra-backend` 的 `plc4x-ts` / `mqtt-ts`）在这个目录下平级共存：协议实现只服务设备采集，与具体租户无关也没有通用价值，因此就近放在 `biz/iot`，不再单开 `common/iot`。两者本来就由同一个宿主一起引入，拆成 `biz/iot` + `common/iot` 只会让人以为可以单独使用；不要为了「分层好看」把它们再拆开，也不要在别处留第二份协议或驱动。
- 判断一个模块该不该进 `biz/iot`：它是否只对 IoT 领域有意义。协议编解码、驱动 SPI、物模型映射都只服务设备采集，跟具体租户无关但也没有通用价值，因此就近放在 `biz/iot`，不再单开 `common/iot`。
- 顶层 `packages/<name>`、`packages/system-<feature>` 已全部迁入三桶；新增一律按三桶归位，不得再往顶层或旧命名添新库。
- 搬迁一个包是改一组登记面，不是只挪目录：包内 `package.json` 的 `exports` 与相对依赖、`tsconfig.json` 的 `paths`、`scripts/feature-package-check/aliases.mjs` 的别名，以及宿主 `ui/vite.config.ts` 的 alias 与 `ui/package.json` 的显式页面包依赖都要同时改；只动一处会静默漏掉模块或页面。`workspaces` **不在**这份清单里 —— 两处（根 `package.json` 与 `backend-ts/package.json`）都是通配模式，新包自动是工作区成员。
- **接一个新包只改一条依赖**：进宿主 `ui/package.json` 的 `dependencies`，写 `workspace:*`，不要写 `file:../studio/...`（`file:` 是逐文件建链，studio 里新增的文件看不见）。页面（`frontend/views`）与后端半边（`./controllers` / `./entities` / `./operations`）都由这一条推导：三个生成器的判据是 `ui/package.json` ∪ `backend-ts/package.json` 的直接依赖（`backend-ts/scripts/feature-dependencies.ts`），同属一个包的两半不该登记两次。只有**纯后端包**（没有前端半边）才写 `backend-ts/package.json`。`alias` / `paths` 只服务既有包的短别名，不是接新包的前提。推导链断掉不会报错（workspaces hoist 让 `import` 照样解析），只会让端点静默 404 —— 门禁第十七条 `checkBackendHalves` 专拦这个。

## 后端服务命名与分层（Service / ServiceImpl / Repository）

**`Store` 不再是后端类型的合法结尾。** 契约、服务、实现、持久化一律按下面的名字说话：

| 角色         | 命名             | 位置                                                      | 职责                           |
| ------------ | ---------------- | --------------------------------------------------------- | ------------------------------ |
| 契约 / token | `XxxService`     | 功能包 `shared/`（`interface` 或抽象类 + `Symbol` token） | 对外语义，页面与其它功能只认它 |
| 服务实现     | `XxxServiceImpl` | 功能包 `backend/`                                         | 业务编排、事务边界、授权判定   |
| 持久化       | `XxxRepository`  | 功能包 `backend/`                                         | 只做数据访问，不写业务判断     |

- **复杂业务**（跨聚合、外部副作用、事务或授权编排）：`Controller` 只做传输编排 → 注入 `XxxService`（或直接用契约）→ 实现是 `XxxServiceImpl` → 需要落库时由实现注入 `XxxRepository`。Service 不直接拼 SQL 表名，Repository 不判断租户、权限或业务规则。
- **简单业务**：一个 `XxxService` 直接做完业务即可，注入 `XxxRepository`（或平台 `DbConnection`）后落库；没有第二个实现、没有独立事务边界时，不要为了「分层整齐」再补一层 `ServiceImpl` 或 `Repository` 包装。
- **禁止**新增 `*Store`、`*Helper`、`*Util` 结尾的后端业务/数据访问类型；这些名字既不表达职责边界，也容易把「存一份」「帮一手」拼成新的隐式层。真正的 Vue / pinia 前端状态容器不受此限（`useUserStore`、`formStore` 这类是前端运行态，不是后端类型）。`*Manager` 只保留给确实拥有生命周期的资源（跨进程锁、连接池、任务/会话登记，如 `AgentResponseTaskManager`），不要拿它当业务层或数据访问层的别名。
- **存量**：`RuntimeResourceStore`、`ScadaAssetStore`、`CacheStore`、`DeviceCredentialStore` 等历史命名按现有源码维护；新增或改动该文件时顺手收敛为 `*Repository` / `*Service`，不要为了「统一」做一次与业务无关的全仓改名，也不要新增 `typealias` 或兼容名称桥接旧名。
- 实现绑定具体传输时，传输词放前缀、`ServiceImpl` 放结尾：`HttpDatabaseSettingsServiceImpl`、`LocalCaptchaServiceImpl`；存量 `HttpXxxService` 是同一实现的既有写法，迁移到该文件时再收敛，新代码不再新增这种形态。
- 契约与实现分处 `shared/` 与 `backend/` 时，DI 只绑定 `XxxServiceImpl`，页面与其它功能只 import `shared` 的 `XxxService`；不要在 `shared` 里塞默认实现，也不要把 `ServiceImpl` 直接暴露给 `frontend/`。

### 后端目录与写法：`controller / service / model` 三层

后端半边（功能包的 `backend/`）**按职责建子目录**，不要把所有 `.ts` 平铺在 `backend/` 根下：

| 目录                  | 放什么                                                                                                                    | 依赖方向                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `backend/controller/` | 端点编排：`@Single(ApiController) class XxxController extends ApiController`，声明 `routeKey` 与 `routeApp`               | 只依赖 `service/` 与 `model/`        |
| `backend/service/`    | 业务与事务：`@Single() class XxxService`（简单业务）；复杂业务拆 `XxxServiceImpl`                                         | 依赖 `model/` 与平台能力（`GRM_DB`） |
| `backend/model/`      | 行形状、DTO、写入形状；**没有逻辑、没有 IO**                                                                              | 谁都能 import 它                     |
| `backend/repository/` | 只做数据访问，不写业务判断。**仅当需要时才有**：直接注入 `GRM_DB`（或收窄成 `Pick<Db, …>`）就能写完的，不要为分层再造一层 | 依赖 `model/`                        |

- 包根只留 `di.ts`（前端 HTTP 适配器入口）与 `index.ts`（后端公共出口）；其余一律进上面三个目录。
- `index.ts` 是后端对外的**唯一**出口，同时导出 Controller 与 Service；测试与宿主只从这里取。
- `model/` 与 `service/` 的边界是硬边界：`service/` 里出现的 SQL 常量、投影列、实体名不算模型，模型只描述**对外形状**（`XxxView` / `XxxPage` / `XxxWriteView` / `XxxCommand`）。读侧与写侧形状不同就写两个类型，**不要合并**——它们对应不同的传输契约（读侧分页形状 != 写侧响应形状）。

### Controller 写法（唯一形状）

```ts
// backend/controller/post-controller.ts
import { ApiController, defineRouteApp } from "@zjarlin/platform-http/backend";
import { inject, Single } from "@zjarlin/cordis-ext/backend";
import { PostReadService } from "../service/post-read.ts";
import { PostWriteService } from "../service/post-write.ts";

@Single(ApiController) // 登记进 ApiController 目录（getAll 收集）
export class PostController extends ApiController {
  readonly routeKey = "/system/post"; // 路由前缀，与宿主菜单 component 一致

  readonly routeApp; // defineRouteApp 产出的 RouteApp

  constructor(
    @inject(PostReadService) private readonly read: PostReadService,
    @inject(PostWriteService) private readonly write: PostWriteService,
  ) {
    super();
    this.routeApp = this.defineRoutes(); // 必须在构造函数里，不能写字段初始化器
  }

  private defineRoutes() {
    return defineRouteApp(this.routeKey, (app) =>
      // 处理器**不收** `context`：鉴权由 `defineRouteApp` 织的切面在进处理器之前完成，
      // 身份 / 租户由服务层用 `requireCurrentPrincipal()` / `currentVisitTenantId()` 现取。
      app.get("/page", ({ request }) =>
        this.read.findPage(searchParamsOf(request), /* … */)),
    );
  }
}
```

处理器形参的判据：**只解构真正用得到的**。`request`（查询串 / 请求头 / 原始字节）、
`rawBody` / `body` / `query` / `params` / `set` 是传输形状；`context` 只在需要
`accessToken`（登出、改密码要撤销当前令牌）这类**本次请求凭据**时才解构 ——
登录主体与访问租户不属于这类，它们分别是 `requireCurrentPrincipal()` 与
`currentVisitTenantId()`。

四条不可省的约束（每条都在真实宿主上实测过，违反后症状都在别处）：

1. **`@inject(Token)` 必须显式写，不能依赖类型推断。** 功能包的 tsconfig 不开 `emitDecoratorMetadata`（Bun 只按**进程级** tsconfig 决定是否生成 `design:paramtypes`，包级设置无效）。省略后报 `Found unexpected missing metadata on type "X"`。
2. **`routeApp` 在构造函数里赋值，不写字段初始化器。** 求值顺序是 `super()` → 字段初始化 → 参数属性赋值，字段初始化阶段 `this.read` 还是 `undefined`。**唯一例外**：`routeApp` 是否挂载取决于宿主**可选端口**的 Controller，必须改成 getter（见下面第 5 条），否则会被 eager 实例化钉死在「端口还没绑」的那一刻。
3. **服务用自己的类做 token，不复用页面的 `XxxService` 抽象类。** 页面的抽象类已被前端 HTTP 适配器 `@Single(XxxService)` 绑定；后端实现再绑同一个 token 会让 `get()` 报 `Ambiguous bindings`，而 `getAll()` 只是静默返回两个（失败点离得很远）。Koin 的 `@Single` 默认也是「类自身为 token」，语义一致。
4. **可选构造参数必须标 `@unmanaged()`。** TypeScript 的可选参数仍计入 `constructor.length`，Inversify 会要求那一位也有注入元数据，缺了就在**桥接构造期**抛错——此时所有 `@Single` 都还没装配，整个宿主起不来。
5. **宿主可选端口不要在构造期注入，改成调用期 `resolveService(token)`。** `InversifyBackend` 在**每次 `bindInstance` 之后**都 `publishDecoratedProviders()`，对每个已满足依赖的 `@Single` provider 直接 `container.get(实现)`；而它是单例，之后再绑什么都不重算。宿主的真实顺序是「`registerGrmModels()` 绑 `GRM_DB` → 认证若干绑定 → 最后绑可选端口」，于是 `@optionalInject(PORT) private readonly port?: X` 在**生产形态**上永远是 `undefined`：端点静默 404、构建全绿、日志干净。`@optionalInject` 只解决「缺绑定不抛 `BINDING_NOT_FOUND`」，不解决「绑晚了看不见」。

   ```ts
   // ✅ 调用期现问容器；绑定顺序不再重要
   get available(): boolean { return this.deploymentOrUndefined() !== undefined }
   private deploymentOrUndefined() { return resolveService(DEPLOYMENT) }

   // ❌ 构造期快照：宿主先绑 GRM_DB 时它被永久固化成 undefined
   constructor(@optionalInject(DEPLOYMENT) private readonly deployment?: Deployment) {}
   ```

   沿用这个钩子的现成样板：`biz/database-settings` 的 `ConnectionSettingsService`（`available` 是 getter、端口调用期解析）与 `DatabaseSettingsController`（`routeApp` 是 getter）。判据用例在 `biz/database-settings/tests/connection-settings.test.ts`，它**刻意按宿主的绑定顺序**（先 `GRM_DB`、后部署端口）装配。

**Controller 的构造参数类型写契约、token 仍写实现类。** 例：`constructor(@inject(AreaService) private readonly area: AreaApi)`。容器注入真实实现，用例可以传 stub 把路由层单独测完；若把类型也写成具体类，路由层测试就只能 `as unknown as` 强行绕过私有字段。

### 样板包

两个已迁移的功能包是这条约定的**活样板**，新迁移照抄它们的形状：

| 包                      | 形态                                                               | 证明的点                                                                                             |
| ----------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `system/system-post`    | 读写拆两个 Service，Controller 串联 14 端点 + 3 条 `reserved`      | 通用 CRUD 形态、`@unmanaged()` 可选参数、Excel 未实现端点走 `reserved`                               |
| `system/system-area`    | 一个 Service 承载五个端点，树/命令形状全在 `model/`                | 依赖方向能压到最简（Controller → Service → `GRM_DB`），无 `repository/` 也成立                       |
| `biz/database-settings` | Controller → Service 单链，Service 自己 `@inject(GRM_DB)` 复核账号 | 宿主**可选端口**的唯一正确形态：`available` / `routeApp` 都是 getter，端口调用期解析（绑定顺序无关） |

`system-area` 还多一条：Service 用 `@Single()` 登记后，**进程内端口**（业务插件读 `ctx.system.area`）与 **REST 路由**（`AreaController` 注入的同一个 token）拿到的是同一个单例。宿主里不许再写第二处 `new AreaService(db)`。

### 宿主装配（组合根唯一写法）

```ts
// backend-ts/src/app/host/application.ts —— 全仓唯一的后端组合根
// ① + ③ 来自 @zjarlin/cordis-ext，与前端 ui/src/quickstart/application.ts 是同一份实现
const root = await createCompiletimeContext(InversifyBackend, {
  baseUrl: import.meta.url,
});
root.di.bindInstance(HOST_OPTIONS, options); // ② 组合根输入，只此一处
await applyCompiletimePlugins(root); // 排序 + shouldApply() 复核 + 逐个 apply()
```

前端把 `InversifyBackend` 换成 `InversifyUi`、去掉第 ② 步就是全部差别；**不要在宿主里
重写这个循环**。`createCompiletimeContext` / `applyCompiletimePlugins` 住在
`packages/common/infra/cordis-ext/backend/bootstrap.ts`（两半边共用，只依赖 Cordis 类型），
`@zjarlin/cordis-ext/frontend` 也转出同一对函数 —— 用例里有「两个入口导出的是同一个
函数对象」的断言，防止有人给前端另写一份「差不多的」循环。

**没有**「逐条 `bindInstance` 绑端口」那一段了。端口（`GRM_DB` / `AUTH_*` /
`MENU_CATALOG_LOCK` / `RUNTIME_CRUD_ID_GENERATOR` / `HOST_HTTP`）由各自的
`@Single(CompiletimePlugin)` 宿主插件在自己 `apply()` 里绑，插件之间只通过 token 通信。
`plugins.ts` 里的八个阶段与职责见该文件头的表；`app/assembly.ts`（`listen: false`，
契约测试）与 `src/application.ts`（`listen: true`，生产）都只是 `startHost()` 的薄封装。

`GRM_DB`（ts-grm 的 `Db`）是**唯一**的库访问端口。`DB_CONNECTION` 这个 token
**已不存在**（2026-12-05 随 TypeORM 整层删掉）。`@zjarlin/platform-db` 那一层
**2026-12-06 已整包并入 `@zjarlin/grm-db`**：连接原语那一半进了 `system-database`
与 `grm-db` 的驱动表，纯函数词表成了 `@zjarlin/grm-db/shared`，`save` 一族成了
`@zjarlin/grm-db/backend` 的 `save/*`。`grep -rn 'typeorm' studio/packages backend-ts`
零命中；`@zjarlin/platform-db` 现在只应出现在「它去哪了」这类历史说明里。

`@zjarlin/ts-grm-ext` 是**唯一的例外**，而且是**临时**的：它是承接「TypeORM 形状
的调用点」的垫片（`manager()` / `transaction()` / `repoOf().createQueryBuilder()` /
`In()` / `affectedOf()`），本身只翻译属性名与方言占位符，真正的执行仍落到
`GRM_DB`。存在理由是把「换 ORM」与「改写 200+ 处调用点」拆成两次独立风险 ——
**新写的代码不要 import 它**，新增读写直接走 `grm-db` 的 `queries()` / `save/*`。
退役条件写在 `packages/common/infra-backend/ts-grm-ext/backend/index.ts` 的文件头
（三条都满足时整包删除）。

- 严禁 `new XxxService(options.db)` 手工拼装再传给 `xxxRouteApp()` —— 那是「装配知识散落在宿主」的旧形态，加了新依赖就要改宿主。
- 严禁宿主维护 Controller 的 import 清单；`getAll(ApiController)` 才是目录来源。批量迁移期间可以逐条 `root.di.get(XxxController)`，但不要同时保留旧的手工构造。
- `bindInstance` 必须在任何 `getAll` / `get` 之前：桥接在构造期解析不到端口会跳过（这是设计），但之后补绑不会让已构造的实例重新注入。
- 绑定**一次**就够：`GRM_DB` 的实例是装配层 `registerGrmModels()` 建出来的那一个 `Db`，所有 `@inject(GRM_DB)` 的服务拿到的都是它。
- **列插件清单不用 Inversify。** `getAll()` 是**服务**目录；**插件**目录在 Cordis 自己身上：`ctx.registry`（`size` / `keys()` / `values()` / `entries()` / `forEach()` / `has()` / `get()` / `delete()`）。四条坑：① 对象插件必须显式写 `name`（`{ apply() {} }` 的 key 是 `apply`，Cordis 会把这名字归一成 `undefined`）；② 类插件的 `runtime.name` 是**类名**，生产构建压成 `vo` / `SH`，不能当稳定 id，机器键用 `plugin.name` 或 `CompiletimePlugin.manifest.id`；③ `ctx.registry` 每次读都是新代理（`===` 不稳定），共享同一份记录；④ 最后一个 fiber dispose 后 runtime 记录会被移除。服务清单同理走 `ctx.reflect.props`（`type === 'service'`），两张表互不重叠。运维面板 / 诊断脚本按这些写，不要为了「列插件」去引 Inversify —— 契约见 `cordis-ext/tests/registry-catalog.test.ts`。
- **读 `ctx.di` 的 Fiber 必须在自己的 `inject` 里声明 `'di'`。** 两种写法都要写：服务类 `class SystemService extends Service { static inject = ['di'] }`；**匿名对象插件** `root.plugin({ name, inject: ['vue-app', 'di'], apply(ctx) { ctx.di… } })`。缺了不会报「读不到」，而是抛 `cannot get property "di" without inject`；`'di'` **不会**因为已经注入了别的服务（`'vue-app'`、`'host:i18n'`）而顺带可用。
  两处症状完全不同，别混：
  - **构造期**（服务类、`inject` 写在 `apply` 之前）→ 异常冒到组合根，整个宿主起不来，好查；
  - **`apply` 期**（匿名对象插件）→ 异常被记在那条子 Fiber 上（`fiber.state === 3`），**不冒泡到组合根、也不打断启动**。宿主里那些 `root.plugin({...})` 是 fire-and-forget，于是插件静默缺席：登录页、菜单、页签全都正常，只有它本该接上的东西不见。2026-11-30 的实际事故是 `VueDiCompiletimePlugin` 少写 `'di'` → Vue 侧 DI 桥从未安装 → 每个页面 `useService()` 抛「未装配服务」→ **点任何菜单都白屏**，而 typecheck / 构建 / 其余用例全绿。回归判据见 `ui/test/vue-di-install.test.ts`（直接断言真实插件建出的子 Fiber 到达就绪态，而不是只测一段同构代码）。

## 实体注册（`@Entity` 声明与 DI 收集）

**没有第二份实体清单。**「装了哪个包」就是「有哪张表」的唯一事实来源，装配不写数组、不写 import 清单：

| 环节 | 位置                                          | 写法                                                                                                                                                      |
| ---- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 声明 | 功能包 `<pkg>/backend/entities.ts`            | `defineEntity('IotNode', 'iot_node', [], { … })`：纯数据、无 IO                                                                                           |
| 登记 | 同包 `<pkg>/backend/entities-contribution.ts` | `@Single(EntityContribution) class XxxEntityContribution extends EntityContribution { readonly id = '@zjarlin/<pkg>'; readonly entities = XXX_ENTITIES }` |
| 出口 | 同包 `package.json` 的 `./entities`           | 副作用 import 这个子路径即完成登记（`@Single` 在模块求值期写入装饰器注册表）                                                                              |
| 收集 | 宿主 `backend-ts/src/app/model-registry.ts`   | `root.di.getAll(EntityContribution)` → `entitiesOfContributions()` → `splitModelsOfDescriptors()` → `useEntityShapes()`                                   |
| 生成 | 宿主 `backend-ts/scripts/bundle-entities.ts`  | 扫宿主 `package.json` 直接依赖里谁导出 `./entities`，产出 `entities.generated.ts`（可提交，有用例守过期）                                                 |

- 一张表 = 在包的 `entities.ts` 里加一条 `defineEntity`，并让贡献类的 `entities` 数组包含它；**不要**去改宿主装配文件。
- 复合主键表（ts-grm 的 `model()` 只收单个 `idKey`）由宿主 `EXPECTED_UNREGISTERED` 显式列出并双向校验：清单里少一个、多一个都在装配期响亮失败，不会静默退化成「端点 500」。
- 迁移 CLI 与运行时读**同一批类**：CLI 走 `entityContributionsFromProviders(decoratedProviders())`（无容器），运行时走 `getAll(EntityContribution)`（有容器），两条路的实体集必然一致。
- 功能包 `backend/` 里不要 import 描述符或驱动类型：表声明属于装配层，功能包只声明「我要哪些属性」。

## 前端页面来源

- Studio 仓库只提供后端 API、OpenAPI 契约、运行时元数据（`runtime_resource`）与可复用功能包，不维护、构建或托管独立的 Web 工作台。
- 宿主前端统一使用 Vue 3。应用壳、路由装配和应用专属页面归宿主仓库的 `ui/`；legacy 的 `apps/<application>/ui` 只属于历史消费仓库布局，不是 Studio 自身的目录。
- 前端复用一律放 `packages/{biz,system,common}/<name>`（`package.json` + 页面目录 `frontend/views/`，归属见「模块归属」），宿主按 `package.json.dependencies` 发现**装了**的包，由 `pageCatalog()` 统一装配，不复制页面。**不要求 `pages.ts` / `exports['./pages']`**：页面目录本身就是发现契约，`pages.ts` 只在要收窄页面集合时才写。
- **包根按半边分，不按「每个包都要有一份齐全的目录」分**：一个功能包根下只有它真正拥有的那几块 —— `shared/`（三边可 import 的契约，以及 `shared/api.ts` 这个**API 默认实现**）、`backend/`（**只放服务端半边**：Cordis 生命周期插件、ORM / Repository / Controller / 迁移 / 进程内端口）、`frontend/`（页面与前端实现）、`tests/`、`migrations/`。**没有 `src/` 这一层**。

  - 功能包的 `frontend/` 只能依赖本包 `shared/` 和通用前端包；页面通过 `useService(sharedToken)` 取实现，禁止直接 import 本包 `backend/`、Cordis、HTTP 适配器或 PLC 实现。
  - 纯后端包 = `shared/ + backend/ + tests/`（例：`common/infra/platform-{bus,http}`、`common/infra-backend/grm-db`、`common/infra-backend/plc4x-ts`）；没有 `frontend/`，门禁不认成页面包，这不是缺陷。
  - `packages/common/infra/cordis-ext` 是通用 Cordis/Inversify DI 桥接包，采用 `backend/` + `frontend/` + `tests/` 布局。`backend/` 负责 Cordis 生命周期，`frontend/` 只把唯一解析器接入 Vue；它不替代 Cordis 插件系统，也不允许业务服务逐个调用 Vue `app.provide()`。
  - `cordis-ext` 为每个 Cordis 根 Context 创建独立的 Inversify `Container`，通过 `static provide = 'di'` 暴露 `ctx.di.get(token)`（可选能力传 `{ optional: true }`，未绑定返回 `undefined`）与 `ctx.di.getAll(token)`（无绑定返回空数组）。容器上**只有**这两个读入口：不再有 `useService` / `getOptional` / `resolve` 等同义别名，`use*` 前缀只属于 Vue 组合式函数。token 优先使用抽象类；接口契约必须导出 `symbol`，禁止业务代码散落弱类型字符串。
  - Cordis 负责插件装载与 Fiber 卸载，Inversify 负责构造函数注入和多绑定解析。`bindInstance` / `bindClass` 只返回当前 binding 的精确 disposer；注册插件必须用当前 Fiber 的 `ctx.effect(() => ctx.di.bindClass(...))` 托管它，在卸载时按 binding id `unbind`；不得把实例偷偷放入全局数组。
  - `getAll()` 无绑定返回空数组，适合实时读取驱动、协议等多实现目录；不要把结果缓存成跨插件生命周期的单例。`get()` 遇到多个绑定应保留歧义错误，不按注册顺序选第一个。模块不会扫描磁盘，宿主仍需显式 `root.plugin(InversifyBackend)` 并 import 启用功能包的 `./di` 入口。
  - `cordis-ext` 内部依赖和装饰器约定固定为 `@deepseek-ai/cordis@4.1.0`、`inversify@8.3.0`、`@inversifyjs/binding-decorators@3.0.1`、`reflect-metadata@0.2.2`；实现包保持 `experimentalDecorators: true` 与 `emitDecoratorMetadata: true`。消费方只在自己的 `package.json` 依赖 `@zjarlin/cordis-ext: workspace:*`，只使用桥接包导出的 API，不复制 Container、Service、Context augmentation 或 disposer 实现。
  - **普通业务服务的 HTTP 默认实现住 `shared/api.ts`，不住 `backend/di.ts`。** 它是「这个包对外的 API 默认实现」：只依赖本包 `shared/` 契约与 `HOST_REQUEST_CLIENT`，浏览器与 Node 两侧编译同一份代码，`exports['./di']` 指向它（`"./di": "./shared/api.ts"`）。`backend/` 的语义是服务端半边，把默认实现放进去会让 `./di` 读起来像「服务端装配」，也会诱导后来的人把「打哪个端点」的知识塞进服务端目录；`frontend-architecture-check` 的 `di-impl-in-backend` 规则因此按**文件存在**判红（`export * from '../shared/api.ts'` 包装也不行）。两条纪律：**不要**把 `shared/api.ts` 折进 `shared/index.ts`（`api.ts` 里 `class X extends Service` 依赖 `index.ts` 的抽象类，index 再 re-export 就成了 ESM 的 TDZ 环，容器装载期抛 `Cannot access 'X' before initialization`）；**不要**把某一侧的 provider 藏进另一侧。前后两侧都有 provider 的包（`common/ui-kit`、`biz/database-settings`）用包根 `di.ts` 汇合 `./shared/api.ts` 与 `./frontend/di.ts`，`exports['./di']` 保持 `"./di.ts"`。
  - **普通业务服务必须使用注解注册**：实现类在功能包的 `shared/api.ts`（API 默认实现）或 `frontend/di.ts`（前端插件）中显式 import，并用 `@Single(sharedToken)` / `@Provides(sharedToken)` 声明绑定；桥接层装载注解元数据后统一 `getAll` provider 注册项，再逐项调用 `ctx.provide`。服务名默认取 `Symbol.for(serviceName)` 的 key；只有需要特殊 Cordis 名称时才声明 `static provide`。
  - **功能包导出 `./di` 只是显式入口，不是文件系统扫描**。宿主 Vite 依赖发现器可以读取直接依赖包的 `package.json`，只导入其 `./di`；禁止 `import.meta.glob` 扫描 provider、遍历源码目录、维护每个服务的宿主 import 清单，或为每个 DI 服务写一个空 `./cordis-plugin` 只为触发 import。
  - **新增前端插件按 Spring Boot Starter 写：一个类 + `@Single(契约类)`，不改 `main.ts`。** 功能包通过 `exports["./di"]` 暴露带注解的模块，宿主只声明包依赖。不要让作者写 `export default { inject, apply }`、嵌套市场注册对象或维护宿主插件清单。裸 `@Single()` 只绑定自身，不会进入某个契约的 `getAll()`。
  - **内核插件跟着能力包走，不跟着宿主走。** 判据：绑的 token、实现、消费方是否全在同一个包里 —— 全在，就把这个 `CompiletimePlugin` 写进那个包的 `frontend/di.ts`，从包根 `di.ts` 汇合导出（形状同 `packages/biz/database-settings/di.ts`），并在 `package.json` 加 `exports["./di"]`。宿主不需要为它改**任何**装配文件：`virtual:cordis-plugins` 会为每个直接依赖包的 `exports['./di']` 生成一句副作用 import，而宿主 `ui/src/main.ts` 的第一句静态 import 就是它 —— `@Single` 在模块求值期自己登记，组合根只做一次 `getAll(CompiletimePlugin)`。**宿主 `ui/src/` 里不允许出现插件清单目录**（`cordis-plugins/`、`providers.ts`、`definitions/`），也不允许出现「只做转发」的门面文件：那等于把「加一个插件要改宿主」偷偷装回去，而漏改的症状是业务插件一个都没装上、构建与类型检查却全绿。判据是「这个包能不能独立成立」，不是「是不是虚拟模块」。反例（都曾写在宿主，现已全部下沉）：`host:request` / `host:storage` / 系统服务 / **Element Plus**（本包组件都写 `<el-*>`，语言包读 `appConfig.locale`）/ **排查工具**（开关判定 `devtoolsEnabled()` 本就在 `ui-kit/utils/devtools.ts`）/ **图标渲染**（端口、唯一消费方 `Icon.vue`、实现 `@purge-icons/generated` 的退化行为全在包内）/ **配置中心输入**（`browserSettingsPlatform`、`readBuildConfiguration`、`HOST_NETWORK_FETCH` 全在包内）→ `ui-kit/di`；插件市场 / 页面基础组件 / Vue DI 桥接 / 挂载 / **功能包装载**（`virtual:cordis-plugins` 的数组、`getAll(MarketPluginStarter)`、`installBuiltIns()` 全是市场包的知识）→ `plugin-market/di`；布局运行时 / **布局扩展**（`virtual:layout-plugins` → 市场条目）/ **插件市场入口**（市场按钮进顶栏槽位）/ **顶栏主题切换**（`ThemeToggle` 作为 `LayoutHeaderContribution` 进同一个槽位，以前写死在 `ShellHeader.vue` 模板里）/ **Vant**（移动壳的组件库）→ `layout/di`；i18n → `i18n/di`。**依赖方向只能「壳认识市场，市场不认识壳」**：`@zjarlin/plugin-market` 是 `@zjarlin/layout` 的 peer，反过来把入口插件放进市场包才是 `layout ↔ plugin-market` 成环。包里消费宿主构建期虚拟模块（`virtual:layout-plugins`、`virtual:cordis-plugins` 的**数据**）要用**动态** `await import()`，顶层 import 会让包的 DI 入口在单测 / SSR / 别的构建器里一加载就 `Cannot find module`；**唯一必须静态**的是 `virtual:cordis-plugins` 的**副作用那一半**（逐包 `import '<abs>/di'`），所以那一句留在组合根 `ui/src/main.ts`，不能挪进任何包（包在宿主之后才被求值，晚一步就是「服务名都在、容器里空的」）。包内**不得**用 `dependsOn` 指向宿主类（那是「包 → 宿主」上行边，`feature-package-check` 判红），要等 Vue 应用就绪就写 Cordis 原生 `root.plugin({ inject: ['vue-app'], apply })`（**`apply` 里读 `ctx.di` 就必须再加 `'di'`**，见本节末条）；；包之间互相 `dependsOn` 是允许的（i18n → config-center、layout → plugin-market、`final` 里的功能包装载 → 挂载应用都是这么写的）。剩下真属于宿主的只有应用壳：`App.vue` / `main.ts` / `quickstart/`（装配起点与预览壳）/ `router.ts`（路由表来自 `virtual:page-catalog` 与后端菜单）。宿主**不含浏览器内后端**：前后端分离，页面只经 HTTP 访问 `backend-ts`。
  - **阶段语义：`provide` < `before-app` < `after-app` < `final`。** `final` 是「所有 `after-app` 之后」的收尾（装载业务插件、`mount()`），用来替代「把十几个类枚举进 `dependsOn`」——每搬一个插件进能力包就得改一次清单的老问题。两个陷阱：① `apply()` 依次 `await`，同步返回即算完成，所以 `final` 里**同步读**一个由 `after-app` 建子 fiber 提供的服务会拿到 `undefined`（症状：业务插件一个都没装上，且没有报错）——要么用 `root.plugin({ inject: [...] })`，要么把服务本身提前到 `after-app` 里同步建好（`plugin-market/di` 就是两段式：服务先立，再 `inject: ['vue-app', 'di']` 塞进组件树——**子 fiber 里读 `ctx.di` 时漏写 `'di'` 的后果是「每个菜单点进去都白屏」，而不是启动失败**）；② `dependsOn` 只表达「同阶段内谁先跑」，跨阶段一律由 `phase` 表达。
  - 宿主启动步骤用 `@Single(CompiletimePlugin)`，实现 `apply(root)`，并在类上声明 `manifest`（`name` / `description` 必填；`category` / `publisher` 可省略，默认 `platform` / `内置平台`；`id` 可省略，省略时等于 `name`（`name` 是必填的字面量，压缩改不动；不要用类名派生——生产构建会把类名压成 `vo`、`SH` 这类短名），需要与显示文案解耦的机器键（`host/request`）时显式写）——这份清单就是插件市场卡片的数据源，不要再另写 `definitions/*.ts` 或第二份清单。组合根只取一次 `getAll(CompiletimePlugin)`，按 `enabled`、`dependsOn`、`phase` 批量执行。想在市场里展示、按需启停或贡献布局插槽，则用 `@Single(MarketPluginStarter)`，实现 `apply(ctx)`；发现时只登记清单，安装时 Cordis 才传入当前插件的子 Fiber 上下文。构造函数不做注册或 I/O。见[市场开发约定](packages/common/infra-ui/plugin-market/README.md)和[右上角插槽示例](packages/common/infra-ui/layout/README.md#给右上角加一个组件)。
  - `./cordis-plugin` / `./layout-plugin` 仍用于原生 Cordis 装载器或存量入口，不是新 starter 必须写的第二层。同一功能不允许再从另一入口装载；普通 DI 服务也不需要包装成插件。
  - **普通服务的最小消费代码必须长这样**：

    ```ts
    import { Single } from "@zjarlin/cordis-ext/frontend";
    import { DeviceDriver } from "../shared/index.ts";

    @Single(DeviceDriver)
    export class ModbusDriver extends DeviceDriver {
      readonly protocol = "modbus";
      readonly label = "Modbus";
    }
    ```

  - 组合根必须显式装载桥接，并在需要目录时即时读取（前端用 `InversifyUi`，后端用 `InversifyBackend`）：

    ```ts
    const root = new Context();
    await root.plugin(InversifyUi);

    const options = root.di.getAll(DeviceDriver).map((driver) => ({
      label: driver.label,
      value: driver.protocol,
    }));
    ```

  - 构造函数注入必须使用运行时存在的 token：抽象类直接用 `@multiInject(DeviceDriver)`；接口要同时导出 `interface` 和 `const DeviceLabeler = Symbol("DeviceLabeler")`，再用 `ctx.di.get(DeviceLabeler)`。不要写 `ctx.di.get<SomeInterface>()`，泛型不会生成运行时 token。
  - `@Component` / `@Single` / `@Provides` 只产生 Inversify 元数据，不会扫描磁盘。`./di` 可以直接指向实现文件，也可以是包级入口，显式导出这个包的多个注解类。由宿主导入后再初始化桥接。动态运行期 provider 若确实不是静态注解类，才使用 `ctx.di.bindClass` / `ctx.di.bindInstance`，并必须交给当前 Cordis Fiber 的 disposer；这不是普通业务服务的默认注册方式。
  - **词条与 i18n 装配只归 `@zjarlin/i18n`。** 契约在 `shared/index.ts`（`HOST_I18N = Symbol.for('host:i18n')`），三张内置表在 `frontend/messages/`（壳 / 账号 / 组件通用，键集互不重叠且有测试守着），门面在 `frontend/host.ts`（`t` / `useI18n` / `getLocale` / `createTranslator`），装配在 `frontend/di.ts` 的 `I18nCompiletimePlugin`（`phase='before-app'`，`dependsOn` 配置中心，`bindInstance(HOST_I18N, port, { cordisValue: v => v })`，再用 Cordis 原生 `inject: ['vue-app']` 装进应用）。宿主只写一句副作用 `import '@zjarlin/i18n/di'`，且必须在 `new InversifyUi()` 之前——`@Single` 在模块求值时登记，顺序反了插件静默消失，症状只有「词条全是键名」。包内**不得 import `plugin-market`**（会让 `i18n → plugin-market → ui-kit → i18n` 成环，类型边也算边），装进 Vue 应用只能走 `inject: ['vue-app']`。
  - **`@ui-kit/locales`、`@ui-kit/locales/*`、`@ui-kit/features/account/messages`、`@zjarlin/ui-kit/shared/i18n` 已退役，不得复活。** ui-kit 不保留任何 i18n 转发层（与 `@ui-kit/utils/tree` → `@zjarlin/tree-kit` 同一条政策）：转发会让同一个符号有两条 import 路径，两处各自演进后症状是「页面的 `t` 与宿主绑定的 `t` 是两份表」。页面与功能包统一改用 `@zjarlin/i18n/host` / `/shared` / `/messages` / `/flatten`；功能包自己的文案留在功能包里，装载时 `ctx.get('host:i18n').registerMessages(flattenMessages(...))` 并入，公共包不反向依赖 `biz/`。约定全文见 [i18n AGENTS.md](packages/common/infra-ui/i18n/AGENTS.md)。
  - `vue-i18n` 必须与宿主**精确同版本**（本仓 `9.10.2`）。错配的症状不是类型错误，而是运行期 `Export named 'create' not found`（`@intlify/shared` 双份）；新包声明 peer 时照抄宿主 `ui/package.json` 的那个精确版本，不写 `^`。
  - 纯前端包 = `frontend/`（例：`common/ui-kit`、`biz/scada-kernel`）。
  - 带页面的包 = `frontend/views/**`（`pages.ts` 可选，要收窄页面集合时才写）。`permission-meta` 的 `discoverPagePackages` 仍兼容历史布局 `src/views/**`（存量项目迁移期），但**本仓 47 个包已全部是 `frontend/views`，不要再新开 `src/`**；`component` 一律相对页面目录推导，与后端菜单 `component` 逐字对应。

- 与业务数据源无关的通用组件必须下沉 `packages/common/*`，不得在宿主 `ui/` 与 Studio 各留一份；业务特化接口不修改通用组件，按 `packages/vue-component-convention.md` 的 `h(Generic, mergeProps(useAttrs(), derived), useSlots())` 格式透传 attrs 与 slots。
- 后端复用一律放 `packages/{biz,system,common}/<name>/backend`（归属见「模块归属」）。历史「全栈库」已拆开：`full-stack-scada` → `biz/scada` + `biz/scada-ui`；`biz/site` 与 `biz/iot-workorder` 已整体删除（它们只靠编译期生成器产出实体，退役生成链后无法编译），官网管理页面由 official-app 自有前端承担，不回迁 Studio 包。
- 功能包内的 `ui` 只存放可被宿主 Vue 工程消费的页面、API 和注册元数据，不得自行引入第二套应用壳或静态资源服务器。
- 修改后端传输模型或端点时同步生成并校验 OpenAPI；具体客户端生成和页面构建由宿主 Vue 工程负责，Studio 构建链不得恢复前端打包插件。

## 线上排查入口（Vue DevTools）

- 每个部署到公网的管理后台都要能在「个性化设置」里打开 Vue DevTools；逻辑只允许出现在 `packages/common/infra-ui/devtools`，宿主不得自带副本、手写 hook 或另起入口。
- 宿主必须同时满足三件事，缺一不可：`vue({ features: { prodDevtools: true } })`（否则产出的组件树是空的）、在 `createApp()` / `mount()` 之前 `installDevTools()`、`vueDevTools()` 把客户端拷进 `dist/devtools/`。
- 入口必须做权限门控（默认仅 `super_admin`，演示模式放行），DevTools 能看到全部组件状态，不能对任意登录用户开放。
- 静态资源路径 `/devtools/` 由网关直接服务，不得回落到 SPA 的 `index.html`；改动接入方式时同步 `packages/common/infra-ui/devtools/AGENTS.md` 与 CLI 模板。

## 测试文件位置

- 单元测试一律放在所属包 / 工具自己的 `tests/`（历史存量也接受 `test/`）目录，**不准与源码同目录**。`studio/packages/<bucket>/<pkg>/tests/*.test.mjs`、`studio/scripts/<tool>/tests/*.test.mjs`、`ui/test/*.test.mjs` 是标准形态。
- 原因是三条真实代价：测试会跟着 `frontend/` 每次搬文件改 import 路径；`tsconfig` / 打包器的 `packages/**/*` 通配会把测试捞进 program 与产物候选；测试 glob 落空时命令静默通过，看起来像全绿。
- 目录即入口：包级命令写 `bun test tests` 或 `node --test 'tests/**/*.test.mjs'`，宿主聚合命令写 `'../studio/packages/biz/scada-*/tests/**/*.test.mjs'`，不再按 `frontend/<子目录>` 逐条列举。
- 测试专用夹具（`*.testkit.mjs`、`widget-test-kit.mjs`、固定语料）可以留在源码旁边，但只有测试能 import 它；被生产代码引用就不再是测试夹具。
- 该约束已由门禁强制：`node studio/scripts/feature-package-check/cli.mjs` 的第十五条会逐个扫描 `*.test.*` / `*.spec.*`，出现在 `tests/` / `test/` / `__tests__/` 之外即红；回归在 `scripts/feature-package-check/tests/index.test.mjs`。

## 交付检查

- 新增能力前按「模块归属」判断它属 `biz`、`system` 还是 `common`，以及属通用库、宿主适配层还是业务应用；禁止把业务实现下沉到 `system`/`common`。
- 修改公共契约时检查兼容性、可配置性、错误语义和跨宿主复用能力，并提供相应测试。
- 新增常规业务代码时，先判断能否用运行时元数据（`runtime_resource` + Avue option）覆盖；不能覆盖的交互才写手写页面与手写 Controller，并把手写部分限制在明确的领域逻辑或适配边界内。
- 检查所有 `call.respond*` 都是独立响应语句，且没有内联请求解析、Service 调用、响应构造或转换逻辑。
- 完成修改后扫描源码、配置、文档和有效路径，确认没有品牌前缀或业务环境硬编码残留。
