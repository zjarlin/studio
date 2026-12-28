# 仓库开发约束

> **本文件与包级 `AGENTS.md` 共用同一份项目指令预算**（默认 32768 字节），超出部分**从尾部截断**，
> 而**包级文件排在链尾、最先被挤掉**。所以这里只留判据，完整规则在 [`docs/agents/`](docs/agents/)。
> 给某个包加约定请写进它自己的 `AGENTS.md`，不要往这里堆。改完跑 `bun run check:agents`。

## 角色与通用化

- 始终以**可复用库与平台能力的作者**身份设计、实现、审查代码，不以单一业务项目开发者的方式写代码。
  Studio 只承载前端复用包、后端库与构建工具；**不得出现 `apps/` 或任何应用壳**，应用入口归宿主 `ui/`。
- 公共 API、模块边界、配置模型与默认行为必须适用于**多个宿主、多个行业和多个部署环境**；优先提供
  语义清晰的 API / SPI / DI 与配置扩展点，不在库内堆叠业务条件分支或宿主专用适配。
- 只有**仓库根目录名称**可以保留当前项目名；源码、配置、环境变量、包名、类名、模块名、制品名、
  存储键、日志标识、展示文本与示例数据中**不得复用**该品牌名或其大小写变体。
- 不得硬编码公司、客户、项目、厂区、租户、设备、服务器地址、数据库地址、账号、凭据或部署目录；
  默认值必须安全、中性、可在本地独立运行，业务值由宿主注入；示例只用 `Example` / `Demo` /
  `Application` 并放在明确的示例或测试边界。不把当前宿主的接口兼容误认为库的通用领域模型。
- **命名分工固定**：包名与目录名 kebab-case 且不带大写，组件名（`.vue` 文件名与
  `defineOptions({ name })`）PascalCase（`bun run test:naming` 会拦）。通用组件按**泛化功能**命名，
  `packages/common/*` 不得出现 `DictSelect` / `DictTag` / `UserSelect` 这类业务名或 `dictType` /
  `userId` 等业务参数（见 `packages/vue-component-convention.md`）。

完整清单见 [`docs/agents/generalization.md`](docs/agents/generalization.md)。

## 标识由名称派生

- 凡「xx 标识」都由同表名称字段派生（中文转拼音 + camelCase，`设备模型` → `sheBeiMoXing`），
  **不接受手输**：标识是点位 / 告警 / 组态 / 采集绑定的对齐键，落库后改名会让引用集体失联。
  派生规则**只有一份**（`@zjarlin/ui-foundation/value/name-identifier` + `value/identifier`），
  禁止业务包再写 `toPinyinIdentifier`、手写字符表或另一套切词参数。
- **落库口径默认在后端**：`insert` 按名称派生、`update` 时该列**不出现在可写列清单**（两处都要有，
  绕过表单直接打接口也必须改不动）。**迁移期例外**只有 `iot-device` 旧协议写侧（JVM 翻译层，判据
  「同一请求两端同结果」）；**别把例外推广**，SCADA 资产那一族的「后端拒改」没变。
- 重名按 `uniqueIdentifier` 加序号（`wenDu2`、`_1HaoBeng2`），不生成 `xxxCopy` / `xxx_2`；纯符号名称
  **不编造** `untitled` 回退名，报「请填写名称」。

适用范围与逐资源清单见 [`docs/agents/naming-and-identity.md`](docs/agents/naming-and-identity.md)。

## 目录与导入边界

- 前端只用无头组件库 `@zjarlin/ui-overlay` 的 `Ui*`；`element-plus` 仅限 `*adapter-*` 适配包。禁止 `El*`/`Bui*` 别名与「兼容」双导出，详见 [`docs/agents/headless-ui.md`](docs/agents/headless-ui.md)。

- 前端包根按**半边**分：`shared/`（契约 + `shared/api.ts` 这个 API 默认实现）、`backend/`（**只放服务端
  半边**）、`frontend/`、`tests/`、`migrations/`。**没有 `src/` 这一层**；47 个包已全部是
  `frontend/views`，不要再新开 `src/`。
- 纯后端包 = `shared/ + backend/ + tests/`（无 `frontend/` 不是缺陷）；纯前端包 = `frontend/`；
  带页面的包 = `frontend/views/**`（`pages.ts` 可选，只在要收窄页面集合时写）。
- **HTTP 默认实现住 `shared/api.ts`，不住 `backend/di.ts`**（`frontend-architecture-check` 的
  `di-impl-in-backend` 按**文件存在**判红）。**不要**把 `shared/api.ts` 折进 `shared/index.ts`
  （ESM 的 TDZ 环，装载期抛 `Cannot access 'X' before initialization`）；**不要**把某一侧的 provider
  藏进另一侧。

## 文档与截图内聚

- 一个功能的说明、截图、示例与实现必须待在**同一个包/目录**（`<feature>/README.md` +
  `<feature>/docs/*.png` + 同目录源码）：**工具集中，产物不集中**。
- 禁止建集中式聚合图片目录作为产物**唯一**存放处；图片唯一副本必须和它描述的组件同目录。
- 新增 UI 组件时同时补 `README.md` 与至少一张真实渲染截图；无法截图（外部密钥 / 真实后端 / 硬件）的
  组件在 README 写明**为什么没有**，不留空占位。`bun run test:component-docs` 会直接判红。
- 组件 `README.md` **不参与** Prettier 文档格式化；不要为对齐表格跑 `prettier --write **/*.md`。

## 依赖约束

- **严禁直接或间接引入任何 Hutool 制品**（源码中不得出现 `cn.hutool`）；新增 / 升级依赖后必须检查实际
  解析的依赖图，发现传递引入必须显式排除或替换来源。
- 低代码导入导出的元数据、模板、表头映射、字典、校验、行转换与实体转换**必须自研**；Apache POI 仅允许
  作为 `.xls` / `.xlsx` 格式读写层。**严禁** FastExcel / AutoPoi 等第三方 Excel 业务封装。

**包管理器通用规则**见仓库根 `AGENTS.md` 的「依赖与构建工具」。studio 特有的只有：

- **studio 不再是独立工作区根**：`studio/package.json` 与 `plugin-foundation/*/package.json` 不带
  `workspaces`、`catalogs`、`bunfig.toml`、`bun.lock`；依赖与 `catalogs` 只认 std-aio 仓库根
  `package.json` / `bun.lock`。包管理器守卫（`scripts/lib/package-manager.mjs`）仍由本仓 `preinstall`
  调用，`package-manager.test.mjs` 钉住它与 `package.json` 的版本一致。
- 本目录 `bun.lock` 已删除；不要在 `studio/` 里跑 `bun install`，一律回仓库根。
- **包内 `typecheck` 写 `tsc`**，不写 `bun x tsc` / `npx tsc`：`.bin/tsc` 指向 TS 7 原生 `tsgo`，
  `bun x tsc` 在同时声明两个 TypeScript 时解析有歧义，**找不到可执行文件时退出码仍是 0**（门禁空转）。
- 版本号只有宿主根 `packageManager` 一处真源；本目录的 `packageManager` / `engines.bun` 是**副本**。

## 元数据优先（生成链已退役）

**2026-11-13 起没有代码生成器，也没有元数据编译器**；2026-11-14 起脚手架 CLI 也已删除。**不要再新增、
恢复或依赖编译期生成与工程脚手架**，也不要写「等生成器补上」。

- **界面一律走运行时元数据**：给**已存在**的表做列表 / 查询 / 增删改，往 `runtime_resource(code, definition)`
  插一行，`definition` 是 **Avue 原生 `option`**。判据：表已存在、字段已存在 → 登记元数据，**不新增实体 /
  Controller / Service，不改表结构**。**这是新常规业务的第一选择。**
- **每列的非展示信息放 `storage`**（物理列名、类型、nullable、`create` / `update` 是否可写）；下发
  `metadata` 时后端剥掉并翻译成 Avue 的 `addDisabled` / `editDisabled`。Avue 是整表单提交，所以
  **只读列必须被忽略而不是 400**。
- **只支持 PostgreSQL 与 SQLite**；`db/migration` 与 `db/migration-sqlite` 成对维护，新增一条资源 =
  一条 Flyway 迁移（PG）+ 对应 SQLite 迁移。
- **后端领域代码一律手写**（聚合不变量、跨聚合事务、授权决策、设备命令、调度算法、外部副作用编排、
  宿主适配），写在 `packages/{biz,system,common}/<feature>/backend`，通过 Inversify 注入或 SPI 接入。
  完整说明见 [`docs/agents/metadata-first.md`](docs/agents/metadata-first.md)。

## Controller 归属与响应构造

- 业务 HTTP 传输统一归 `Controller`；任何 `routeApp`、`*Routes`、`*RouteApp` 工厂**本质都是 Controller**。
  **功能包内不写 `new Elysia()`**：唯一创建点是 `@zjarlin/platform-http` 的 `defineRouteApp(...)`
  （自己 `new Elysia()` 会让鉴权 / 错误翻译 / OpenAPI 采集全部失效）。
- 同一前缀下的自定义端点、鉴权、请求解析、流式响应与 OpenAPI 逻辑必须**合入该前缀的那一个 Controller**；
  无法成型的装配边界也必须以 `*Controller` 命名并登记进本包 `backend/controllers.ts`，**不得回退到
  `Routes` / `RouteContributor` 命名**。
- **路由不再手写鉴权**：`defineRouteApp` 自动装「非匿名路由需要主体」的切面，401 在进处理器之前就抛。
  需要主体用 `requireCurrentPrincipal()`、需要租户用 `currentVisitTenantId()`；**真正公开的端点写
  `detail: { anonymous: true }`**，那是唯一开口。新横切能力（审计 / 限流 / 事务 / 打点）一律用
  `@zjarlin/aspectt` 的切入点表达式。
- **handler 只把准备好的值 `return` 出去**：不得在 `return` 表达式里现场调 Service、解析请求体或转换
  形状；请求解析、参数转换、Service 调用、响应构造必须**分成独立语句**。改状态码 / 头部走平台响应
  辅助，**不要手搓 `new Response(...)`**（流式响应 API 要求的 writer lambda 除外）。端点要**通过
  `routeAppsOf(...)` 装配后的真实路由**验证。

## 模块归属（`packages/{biz,system,common}` 三桶）

- `system/`：平台自身管理域（用户、角色、菜单、字典、租户、运行时 CRUD、实体注册），**与具体业务无关**；
- `biz/`：**业务领域能力**（IoT、SCADA、告警、工单），只被需要它的宿主装配；
- `common/`：**跨业务复用**的通用库（`ui-kit`、`cordis-ext`、`tgm-ext`、`tree-kit`、`layout`），
  **不得反向依赖 `biz/`**。
- **禁止把业务实现下沉到 `system` / `common`**；与业务数据源无关的通用组件必须下沉 `packages/common/*`，
  **不得在宿主 `ui/` 与 Studio 各留一份**。

## 后端服务命名与分层

| 角色         | 名字             | 位置                                                     | 职责                           |
| ------------ | ---------------- | -------------------------------------------------------- | ------------------------------ |
| 契约 / token | `XxxService`     | 功能包 `shared/`（`interface` 或抽象类 + `Symbol` token） | 对外语义，页面与其它功能只认它 |
| 服务实现     | `XxxServiceImpl` | 功能包 `backend/`                                         | 业务编排、事务边界、授权判定   |
| 持久化       | `XxxRepository`  | 功能包 `backend/`                                         | 只做数据访问，不写业务判断     |

- **复杂业务**：`Controller` 只做传输编排 → 注入 `XxxService` → 实现是 `XxxServiceImpl` → 落库时由实现注入
  `XxxRepository`。Service **不直接拼 SQL 表名**，Repository **不判断**租户 / 权限 / 业务规则。
- **简单业务**：一个 `XxxService` 直接做完；**没有第二个实现、没有独立事务边界时，不要为了「分层整齐」
  再补一层** `ServiceImpl` 或 `Repository`。
- **禁止**新增 `*Store` / `*Helper` / `*Util` 结尾的后端业务或数据访问类型（前端 pinia 状态容器不受此限）；
  `*Manager` 只留给**确实拥有生命周期**的资源。**存量**按现有源码维护，改到该文件时顺手收敛，
  **不要为「统一」做与业务无关的全仓改名**。
- 契约与实现分处 `shared/` 与 `backend/` 时，**DI 只绑定 `XxxServiceImpl`**，页面与其它功能只 import
  `shared` 的 `XxxService`；不要在 `shared` 里塞默认实现，也不要把 `ServiceImpl` 暴露给 `frontend/`。

### 后端目录与写法：`controller / service / model` 三层

`backend/` 下必须有 `controller/`（`@Single(ApiController)`，声明 `routeKey` 与 `routeApp`）、
`service/`（业务与事务）、`model/`（行形状 / DTO / 写入形状，**无逻辑无 IO**）；`repository/` **仅当
需要时才有**。包根只留 `di.ts` 与 `index.ts`，`index.ts` 是后端对外的**唯一**出口。`model/` 与
`service/` 是硬边界：模型只描述**对外形状**，**读写形状不同就写两个类型**。

四条不可省的约束（都在真实宿主上踩过）：① **`@inject(Token)` 必须显式写**（包 tsconfig 不开
`emitDecoratorMetadata`，省略后报 `Found unexpected missing metadata`）；② **`routeApp` 在构造函数里
赋值**（求值顺序 `super()` → 字段初始化 → 参数属性赋值），唯一例外是宿主**可选端口**的 Controller
必须改成 getter；③ **服务用自己的类做 token**，不复用页面的 `XxxService` 抽象类（再绑同一 token
会让 `get()` 报 `Ambiguous bindings`，而 `getAll()` 只是静默返回两个）；④ **可选构造参数必须标
`@unmanaged()`**（TS 可选参数仍计入 `constructor.length`）。

目录表、Controller 样板、五种可选端口的错误形态见 [`docs/agents/service-layering.md`](docs/agents/service-layering.md)。

## 实体注册（`@Entity`）

**没有第二份实体清单**：「装了哪个包」就是「有哪张表」的唯一事实来源。`@Entity` 跟着功能包走，
`registerGrmModels()` 从 `getAll()` 收集并建表；功能包只声明「我要哪些属性」，不声明连接 / schema / 驱动。

## 前端页面来源

- Studio **只提供**后端 API、OpenAPI 契约、运行时元数据与可复用功能包，**不托管独立 Web 工作台**；
  应用壳、路由装配与专属页面归宿主 `ui/`。
- 前端复用一律放 `packages/{biz,system,common}/<name>`；宿主按 `package.json.dependencies` 发现**装了**的
  包，由 `pageCatalog()` 统一装配，**不复制页面**。**不要求 `pages.ts` / `exports['./pages']`**。
- 功能包 `frontend/` 只能依赖本包 `shared/` 与通用前端包；页面用 `useService(sharedToken)` 取实现，
  **禁止直接 import 本包 `backend/`、Cordis、HTTP 适配器或 PLC 实现**。
- `cordis-ext` 为每个根 Context 建独立 Inversify `Container`，通过 `static provide = 'di'` 暴露
  `ctx.di.get(token)`（可传 `{ optional: true }`）与 `ctx.di.getAll(token)`（无绑定返回空数组）——
  **容器上只有这两个读入口**，不再有 `useService` / `getOptional` / `resolve` 等同义别名。
- `bindInstance` / `bindClass` 只返回当前 binding 的精确 disposer；注册插件必须用
  `ctx.effect(() => ctx.di.bindClass(...))` 托管，卸载时按 binding id `unbind`。`getAll()` **不要缓存成
  跨插件生命周期的单例**；`get()` 遇到多个绑定应**保留歧义错误**。

半边走位的完整规则、内核插件下沉的反例清单、i18n 与 Vant 归属见
[`docs/agents/frontend-pages.md`](docs/agents/frontend-pages.md)。

## 线上排查入口（Vue DevTools）

- 逻辑**只允许**在 `packages/common/infra-ui/devtools`，宿主不得自带副本、手写 hook 或另起入口。
- 宿主必须同时满足：`vue({ features: { prodDevtools: true } })`、在 `createApp()` / `mount()` 之前
  `installDevTools()`、`vueDevTools()` 把客户端拷进 `dist/devtools/`。
- 入口必须**权限门控**（默认仅 `super_admin`，演示模式放行）；`/devtools/` 由网关直接服务，
  **不得回落到 SPA 的 `index.html`**。改接入方式时同步
  `packages/common/infra-ui/devtools/AGENTS.md` 与 CLI 模板。四条完整措辞见
  [`docs/agents/devtools-entry.md`](docs/agents/devtools-entry.md)。

## 测试文件位置

- 单元测试一律放所属包 / 工具自己的 `tests/`（存量 `test/` 也接受），**不准与源码同目录**。三条真实代价：
  测试会跟着 `frontend/` 每次搬文件改 import；`packages/**/*` 通配会把测试捞进 program 与产物候选；
  测试 glob 落空时命令**静默通过**，看起来像全绿。
- 目录即入口：包级写 `bun test tests` 或 `node --test 'tests/**/*.test.mjs'`；宿主聚合写跨包 glob，
  **不再按 `frontend/<子目录>` 逐条列举**。夹具可留在源码旁，但**只有测试能 import** 它
  （`*.testkit.mjs` / `widget-test-kit.mjs` / 固定语料）。
- 零引用代码不留：只被测试引用的实现也算死代码，判据见 `scripts/dead-code-check/README.md`。
- 门禁：`node studio/scripts/feature-package-check/cli.mjs` 第十五条逐个扫描 `*.test.*` / `*.spec.*`，
  出现在 `tests/` / `test/` / `__tests__/` 之外即红；回归在
  `scripts/feature-package-check/tests/index.test.mjs`。完整五条见
  [`docs/agents/delivery-checklist.md`](docs/agents/delivery-checklist.md)。

## 库的 Agent 使用指南 / 加密约束

- 新增可复用 `lib` 时**必须在模块根目录配套 `AGENTS.md`**（适用场景、真实依赖入口、公共 API 与最小
  示例、配置与运行依赖、生命周期与错误处理、验证命令及工作目录）；必须指向**真实**源码 / 测试 /
  脚本，**不得虚构**坐标或验证结果。完整清单见 [`docs/agents/crypto-and-library-docs.md`](docs/agents/crypto-and-library-docs.md)。
- 加解密优先使用经过广泛验证的知名库与标准协议；业务代码**不得**直接用底层密码 API 自行拼装密钥
  派生、随机数、nonce、认证标签或密文格式。允许在通用 `lib` 提供**不泄漏具体密码库类型**的薄层
  封装，对调用方只暴露 `encrypt(value)` / `decrypt(value)`；历史密文兼容只能集中在加密边界并保持只读。

## 交付检查

- 新增能力前先判桶与「通用库 / 宿主适配层 / 业务应用」；**禁止把业务实现下沉到 `system` / `common`**。
  改公共契约时检查兼容性、可配置性、错误语义与跨宿主复用能力，并提供测试。
- 新增常规业务代码时**先判断能否用运行时元数据覆盖**（Avue `option`），不能覆盖的交互才写手写页面与
  Controller，并把手写部分限制在明确的领域逻辑或适配边界内。
- 检查所有 `call.respond*` 都是独立响应语句，且没有内联请求解析、Service 调用、响应构造或转换逻辑。
- 完成修改后扫描源码、配置、文档与有效路径，确认**没有品牌前缀或业务环境硬编码残留**。

## 样式（UnoCSS 原子类优先）

- 组件优先用 UnoCSS 原子类与 `ui-uno` 语义类；`<style>` 仅限原子类表达不了的例外，可迁移的警告并迁移；禁止新增独立样式文件。详见 [`docs/agents/style.md`](docs/agents/style.md)。
