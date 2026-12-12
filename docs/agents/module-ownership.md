# 模块归属（三桶）

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 是独立 git 子仓，它的 `AGENTS.md`
> 与包级 `AGENTS.md` 共用同一份 32768 字节项目指令预算，超出的尾部会被静默丢弃；
> 本文件不计入预算，按需打开。

## 模块归属（`packages/{biz,system,common}` 三桶）

业务放 `biz`、系统放 `system`、通用放 `common`：**前后端同住一个包**，`packages/{biz,system,common}/<name>/{shared,backend,frontend}`。本仓没有独立的「后端库」目录 —— 后端就是功能包的 `backend/` 半边，`shared/` 是两端共用的契约。一个功能只落一处。

- **业务 `biz`**：面向具体领域与租户，含领域模型、业务不变量、授权与业务页面，换租户即无意义。`packages/biz/iot/{iot-device,iot-data,iot-driver,iot-alert}`（`iot-overview` / `iot-rule` / `iot-workorder` 已并入或退役）、`packages/biz/scada/{scada-ui,scada-kernel,scada-evaluator,scada-asset,…}`、`packages/biz/login-ui` —— 一个功能一个包，`iot-device` 承载产品与设备、物模型、装配、连接配置与采集运行时；其余 IoT 能力各自独立成包，归并目录不改接口或组件路径。
- **租户是唯一隔离维度，没有「业务项目」**：`tenant_id`（后端）+ `visit-tenant-id`（传输）就是全部隔离语义，天津北玻、水处理厂各自是一个租户。此前的 `iot_project` / `project_id` / 顶栏项目下拉 / `biz-project` / `packages/biz/project` 已整体退役，`V20261111_180000`、`V20261111_190000`、`V20261111_193000` 负责数据与元数据侧的清理。全局租户切换归 `packages/system/system-tenant`（`frontend/components/TenantSelect.vue`），宿主只消费，不再有第二个项目上下文。
  唯一约束一律「租户内唯一」（如 `uk_iot_device_device_key(tenant_id, device_key)`）；跨租户代访问要求 `GET:/system/tenant/**` 或 `*:*`，其余主体看到的是自己租户的数据。需要在新表上做隔离时补 `tenant_id` 与租户内唯一索引，不要再引入第二层分组维度。
- **系统 `system`**：平台内置、宿主选装的通用业务底座。`packages/system/{system-user,system-tenant,system-file,system-message,system-sms,system-area,system-logger,system-foundation,system-agent,system-llm,system-api,system-auth,system-dict,system-permission,system-post,system-runtime-crud,system-user-profile}`（`system/mail` 的页面已删，三张表改由运行期资源 `mail_account` / `mail_template` / `mail_log` 接管；`system-message` / `system-sms` 的前端页面也已删除，只保留后端与 `shared` 契约；`system-llm` 的前端配置页已删除，只保留 `LlmService` 共享契约），系统服务契约由各 `system-*` 包自己的 `shared/` 提供（`./di` 绑定 HTTP 实现）。`system-agent` 是**平台 AI 能力的唯一归属**（通用页面助手 + 业务聊天面板 + 两套 OpenAI 协议，原 `common/components/page-agent` 已并入）。
- **通用 `common`**：与具体业务无关的技术能力。`packages/common/{ui-kit,components/{canvas-kernel,online-openapi,ui-foundation,finder,icon-rail,large-screen-cockpit},infra/{aspectt,captcha,config-center,cordis-ext,date-kit,json-kit,platform-bus,platform-http,platform-http-contract,platform-wire,runtime-crud,scalar-kit,tree-kit},infra-backend/{entity-model,flyway-ts,tgm-ext,mqtt-ts,openapi-workbench,plc4x-ts,ts-grm-ext,ts-grm-migrate},infra-ui/{devtools,element-picker,http,i18n,layout,permission-meta,plugin-market}}`；`packages/common/infra-backend/plc4x-ts` 与 `packages/common/infra-backend/mqtt-ts` 是同一归属下的两个 **Node 半边协议包**（`shared/` + `backend/`，Cordis 插件，无 Vue 组件）：`plc4x-ts` 管采集型协议，`mqtt-ts` 管订阅型协议（mqtt.js 会话与 MQTT 地址 / 报文质量语义），两种协议底层各只此一份，不在 `biz/iot` 或宿主里再写一遍；`plc4x-ts` 的「协议词汇」同样只此一份 —— 地址换算、工程换算、读数质量码与「质量非 `OK` 即置空」的门控、类型名与字节宽度、Modbus 存储区（含驱动短名/功能码）与显示口径、字节序两套记法与中文标题、S7/三菱/欧姆龙/GE 的区表与地址上界，业务侧只渲染不维护第二份（判据见该包 AGENTS「不能做的事」）；`packages/common/infra/json-kit`、`packages/common/infra/tree-kit`、`packages/common/infra/date-kit` 与 `packages/common/infra/scalar-kit` 是同一归属下只有 `shared/` 的纯函数包（零运行时依赖，Node / Bun / 浏览器三边通用；JSON 解析与 `$` 指令键剥离、平铺列表↔树与树的遍历/查找/过滤、本地墙钟的格式化与归一、原始标量→协议形状的归一各只此一份）；`packages/common/components/ui-foundation`（`@zjarlin/ui-foundation`）是与组件像素无关的通用 UI 底座：值语义 / 样式与视觉 / 时间 / 文件 / 控制台 / Vue 辅助 / 通用枚举 / Table·Form·Crud 类型，原先混在 `ui-kit` 的 `utils/` 与 `types/` 里（后端 `di.ts` 引个 `EntityId` 就要背上整包 peer）；`packages/common/infra-ui/i18n`（`@zjarlin/i18n`）是扁平键国际化能力包：词条表、`host:i18n` 端口契约、vue-i18n 适配与自注册插件只此一份。

判定顺序：有领域模型或业务不变量 → `biz`；是平台自带的通用业务底座 → `system`；只是与领域无关的技术能力（缓存、加密、文本、存储、UI 基础件）→ `common`。

通用工具函数不许堆在功能文件里：判据是「这段逻辑认不认识表、租户、权限、字段类型」。不认识的通用能力（JSON 解析、时间格式化、标识生成等）一律落 `packages/common/<domain>-kit`，纯函数、零运行时依赖、带自己的 `AGENTS.md` + `README.md` 与测试；认识的业务校验（报错文案带业务字段名、默认值按业务语义取）留在功能文件。功能文件只写编排——不要在同一份代码里内置一套私有 `parseJson` / `isObject`，两份副本会各自漂移且让真实依赖关系看不出来。

- 依赖方向单向：`biz → system | common`；`system`、`common` 反向依赖 `biz` 属缺陷。
- **通用库尽量不要依赖其它 `@zjarlin/*` 包**：`common/**` 下的包要尽量能单独安装、单独测试。
  协议包（`plc4x-ts` / `mqtt-ts` / `opcua-ts`）与 `<domain>-kit` 是重点：日志、HTTP、DI、
  数据库驱动不得进它们的依赖图；日志用自己的函数端口（`plc4x-ts` 的 `PlcLogger`），
  由宿主适配一次。确实需要复用时，只依赖更底层、可单独安装的包，并在包 README 写明理由；
  `plc4x-ts/tests/dependency-boundary.test.ts` 是这条规则的样板判据。
- **IoT 只有一个家：`packages/biz/iot/`。** 业务聚合（`iot` 本体：产品、设备、装配、采集、告警、组态资产）与协议驱动（`iot-driver` 的驱动编解码、`common/infra-backend` 的 `plc4x-ts` / `mqtt-ts`）在这个目录下平级共存：协议实现只服务设备采集，与具体租户无关也没有通用价值，因此就近放在 `biz/iot`，不再单开 `common/iot`。两者本来就由同一个宿主一起引入，拆成 `biz/iot` + `common/iot` 只会让人以为可以单独使用；不要为了「分层好看」把它们再拆开，也不要在别处留第二份协议或驱动。
- 判断一个模块该不该进 `biz/iot`：它是否只对 IoT 领域有意义。协议编解码、驱动 SPI、物模型映射都只服务设备采集，跟具体租户无关但也没有通用价值，因此就近放在 `biz/iot`，不再单开 `common/iot`。
- 顶层 `packages/<name>`、`packages/system-<feature>` 已全部迁入三桶；新增一律按三桶归位，不得再往顶层或旧命名添新库。
- 搬迁一个包是改一组登记面，不是只挪目录：包内 `package.json` 的 `exports` 与相对依赖、`tsconfig.json` 的 `paths`、`scripts/feature-package-check/aliases.mjs` 的别名，以及宿主 `ui/vite.config.ts` 的 alias 与 `ui/package.json` 的显式页面包依赖都要同时改；只动一处会静默漏掉模块或页面。`workspaces` **不在**这份清单里 —— 两处（根 `package.json` 与 `backend-ts/package.json`）都是通配模式，新包自动是工作区成员。
- **接一个新包只改一条依赖**：进宿主 `ui/package.json` 的 `dependencies`，写 `workspace:*`，不要写 `file:../studio/...`（`file:` 是逐文件建链，studio 里新增的文件看不见）。页面（`frontend/views`）与后端半边（`./controllers` / `./entities` / `./operations`）都由这一条推导：三个生成器的判据是 `ui/package.json` ∪ `backend-ts/package.json` 的直接依赖（`backend-ts/scripts/feature-dependencies.ts`），同属一个包的两半不该登记两次。只有**纯后端包**（没有前端半边）才写 `backend-ts/package.json`。`alias` / `paths` 只服务既有包的短别名，不是接新包的前提。推导链断掉不会报错（workspaces hoist 让 `import` 照样解析），只会让端点静默 404 —— 门禁第十七条 `checkBackendHalves` 专拦这个。

## 目录与导入边界（子目录切分与跨切片引用）

## 目录与导入边界

- **同一目录达到 3 个及以上源文件，就按职责建子目录**，不要继续平铺。源码包根只保留公开接线入口（`index.ts` / `di.ts`），实现放进能说明职责的子目录；`package.json`、README、AGENTS 与测试仍按既有约定留在包根或自己的 `tests/`。
- **最小内聚优先**：同一功能的实现、类型、纯函数、组件、样式与测试就近放在同一目录，优先使用同目录相对引用；不要仅因文件类型相同就把互不相关的文件堆进 `utils/`、`misc/` 这类无法判断归属的桶。
- **尽量不跨目录导包**：包内跨切片复用时，只从对方目录的 `index.ts` 或明确声明的入口引用，不写 `../另一职责/内部文件`；跨包只消费 `package.json` 的 `exports` 或宿主已登记的公开别名，不得绕过入口直接引用另一个包的内部目录。
- 目录按职责命名，一个文件只表达一件事；需要跨切片共享的能力先判断是否应下沉为独立公共包，不要在两侧各留一份实现或相互反向引用。
