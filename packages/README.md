# 前端复用包

Studio 的前端复用统一放在 `packages/{biz,system,common}/<name>`，每个包至少有 `package.json` 与自己那一半源码目录（`frontend/` 或 `backend/`，多半边都有就都放）；**页面包**就是带 `frontend/views/` 的那个（**不需要 `pages.ts`**），其余是能力包、构建/工具包或 Node 半边包。应用壳只保留在宿主仓库的 `ui/`，本目录不提供第二套壳。

> 这里不写死包的总数：那种数字每次拆分就过期一次，而没有任何门禁会拦住它（真实的页面包数量由
> `feature-package-check` 自己数，本次实测 24 个）。要数字就读门禁输出，不要读这段散文。

约定外的形态：`common/plc4x-ts` 只有 Node 两半（`shared/` + `backend/`，无 `frontend/`、无 Vue）；`common/json-kit`、`common/tree-kit`、`common/date-kit`、`common/scalar-kit` 与 `common/infra-backend/grm-db-core` 只有 `shared/`（纯函数 / 纯类型、零运行时依赖）；`common/infra/platform-logger` 是**一份实现 + 两个 sink** 的形态（`shared/` 契约与 `createLogger` + `backend/` 写 stdout + `frontend/` 写 console），因为它存在的目的就是「前后端同一套抽象、只换落点」：判档与字段归一只有 `shared/core.ts` 一份，两个入口都 `export * from "./shared"`，各自的工厂只做 sink 适配。

- `common/`：与业务数据源无关的基础 UI、平台契约、工具与生成物。
- `system/`：平台自带的系统域页面与特化组件，如用户、部门、租户、字典、菜单。
- `biz/`：业务域页面与特化组件，如 IoT、SCADA、项目业务。
- 依赖方向保持单向：`biz → system | common`；`common` 不得反向依赖 `system` / `biz`，也不得 import 宿主页面或 store。

## 全量清单

`宿主` 一列指当前宿主 `ui/package.json` 是否显式安装了该包；`页面` 一列指包内是否有 `frontend/views/` —— **有就参与 `pageCatalog()` 的页面发现与菜单采集，没有就只作为能力库被 import**。`pages.ts` 是可选的收窄入口，不再是发现判据，所以表里不再单列。

### common —— 通用能力

| 包 | 目录 | 用途 | 关键入口 | 宿主 | 页面 |
| --- | --- | --- | --- | --- | --- |
| `@zjarlin/ui-kit` | `common/ui-kit` | 基础 UI 组件与主题、少量宿主端口（消息/权限/缓存/视口/图标）；纯函数与类型在 `@zjarlin/ui-foundation`，请求在 `@zjarlin/http`，账号在 `@zjarlin/system-auth`，导航在 `@zjarlin/navigation` | `./components/*`、`./host`、`./shared/*`、`./styles/theme.css` | ✅ | — |
| `@zjarlin/layout` | `common/infra-ui/layout` | 布局扩展契约（token）；壳实现已合入 `std-studio` 底座 `frontend/plugins/layout/` | `.`、`./shared` | — | — |
| `@zjarlin/navigation` | `common/infra-ui/navigation` | 菜单目录、访问态、路由规格、菜单事件、宿主路由端口与路由兜底页 | `.`、`./access`、`./catalog.mjs`、`./menu-routes.mjs`、`./router`、`./RouteFallback.vue` | ✅ | — |
| `@zjarlin/finder` | `common/finder` | Finder 式分栏浏览：按选中路径渲染多栏、键盘漫游与选中事件；只认 `id`/`label`/`children` | `.`（`Finder`、`FinderNode`）、`./frontend/columns.mjs` | ✅ | — |
| `@zjarlin/icon-rail` | `common/icon-rail` | 竖向图标导轨（根级切换）：一列等宽按钮只有一项选中，图标走插槽 | `.`（`IconRail`、`IconRailEntry`） | ✅ | — |
| `@zjarlin/large-screen-cockpit` | `common/components/large-screen-cockpit` | 首屏驾驶舱**槽位**：驾驶舱选择存用户偏好、呈现器 SPI（`CockpitCanvasContribution`）、首屏面板与设置页签；不渲染任何画面，画面由业务包注册成可装卸的市场条目 | `.`（`CockpitPanel`、`CockpitSettings`、`CockpitCanvasContribution`）、`./shared`、`./di`、`./cordis-plugin` | ✅ | — |
| `@zjarlin/canvas-kernel` | `common/canvas-kernel` | LeaferJS 画布内核：视口、插件注册表、图元模板编译器；零业务认知 | `./catalog`、`./plugin`、`./template`、`./layout`、`./events` | ✅ | — |
| `@zjarlin/config-center` | `common/infra/config-center` | 运行期应用配置中心与自治 Cordis 插件：品牌/登录页/开关由后端下发，失败回落内置默认；`shared` 另提供后端配置的 `OpenRecord`、动态键读取与覆盖合并 | `.`、`./di`、`./shared` | ✅ | — |
| `@zjarlin/login-ui` | `biz/login-ui` | 登录页与账号表单：布局/品牌/背景/欢迎区、账号/验证码表单、设置面板与预览弹窗、配置导出 | `.`、`./page`、`./settings`、`./preview`、`./messages`、`./export` | ✅ | — |
| `@zjarlin/permission-meta` | `common/permission-meta` | 编译期采集 `v-meta` 生成权限元树、注入 `v-permission-meta`；`pageCatalog()` 做页面发现与菜单采集 | `./vite`、`./meta`、`./runtime`、`./page-catalog-plugin`、`./menu-catalog` | ✅ | — |
| `@zjarlin/plugin-market` | `common/plugin-market` | Cordis 前端微内核与 VS Code 风格内置插件市场 | `.`、`./pages`、`./frontend/*` | — | ✅ |
| `@zjarlin/element-picker` | `common/element-picker` | 元素拾取 → 源码定位（编译期写 `data-source-loc`，运行期 Chrome 式拾取器） | `./vite`、`./location`、`./browser`、`./editor-bridge` | — | — |
| `@zjarlin/devtools` | `common/devtools` | 生产构建可用的 Vue DevTools：页内 iframe 面板 + 元素拾取浮条（入口默认隐藏，按浏览器偏好记住） | `./vite`（拷贝官方客户端）、`./runtime`（注册钩子）、`./DevToolsSection.vue` | — | — |
| `@zjarlin/online-openapi-ui` | `common/online-openapi` | 接口资产库（方法/URL/头/体）+ OpenAPI/curl 导入 + 在线试读 + 按接口取值 | `.`、`./components/*`、`./openapi.mjs`、`./curl.mjs`、`./api-value.mjs` | ✅ | — |
| `@zjarlin/openapi-workbench` | `common/openapi-workbench` | 无框架纯 TS：OpenAPI 3.1 投影、请求构造、响应解析、TS 代码生成 | `.`（`frontend/index.ts`） | — | — |
| `@zjarlin/runtime-crud-ui` | `common/runtime-crud` | 把后端 `runtime_resource` 的 Avue option 元数据解释执行为 CRUD 页面 | `.`（`RuntimeCrud`）、`./pages`、`./install` | ✅ | ✅ |
| `@zjarlin/http` | `common/infra-ui/http` | 请求层的三件事合在一个包：端口契约（`HOST_REQUEST_CLIENT` / `HOST_NETWORK_FETCH`）、axios 策略实现（`./client`）、请求配置面板（`./AxiosConfigPanel.vue`） | `.`、`./contract`、`./client`、`./service`、`./config`、`./error-code`、`./model`、`./messages`、`./AxiosConfigPanel.vue` | — | — |
| `@zjarlin/cordis-ext` | `common/cordis-ext` | Cordis 生命周期与 InversifyJS 类型化 DI 桥接：构造函数注入、`get` / `getAll`、Fiber 级自动解绑，以及 Vue 通用 resolver | `.` / `./backend` / `./frontend` / `./frontend/vue` / `./frontend/vue-app` | — | — |
| `@zjarlin/plc4x-ts` | `common/plc4x-ts` | PLC 统一抽象（Node 半边）：连接、点表、结构化地址、质量与时间戳，14 个驱动；Cordis 插件，无前端半边 | `.` / `./backend`、`./shared`、`./drivers`、`./debug` | — | — |
| `@zjarlin/platform-logger` | `common/infra/platform-logger` | 前后端共用日志抽象：档位、记录形状、保留字（`at`/`level`/`message`）、`BigInt`/循环引用/`Error` 的安全归一，以及唯一的 `createLogger(level, sink)`；两个落点只是 sink（`./backend` 写 NDJSON 到 stdout/stderr，`./console` 写 console） | `.`、`./shared`、`./backend`、`./console` | — | — |
| `@zjarlin/tree-kit` | `common/tree-kit` | 与领域无关的树能力（Node/浏览器通用）：平铺列表↔树、遍历、查找、过滤、映射、按 id 摘子树、`el-tree` 默认字段映射；纯函数、零运行时依赖，只有 `shared/` 半边 | `.`、`./shared` | ✅ | — |
| `@zjarlin/date-kit` | `common/date-kit` | 与领域无关的时间能力：本地墙钟 `yyyy-MM-dd HH:mm:ss` 的格式化与归一、`date` / `time` 列的读侧归一、墙钟↔epoch 毫秒换算、秒/分钟加减与比较；纯函数、零运行时依赖，只有 `shared/` 半边 | `.`、`./shared` | ✅ | — |
| `@zjarlin/scalar-kit` | `common/scalar-kit` | 与领域无关的标量归一：驱动交回的原始值 → 协议要的形状，三种「没值」口径（写 `null` / 键缺失 / trim 后判空）各自显式命名；纯函数、零运行时依赖，只有 `shared/` 半边 | `.`、`./shared` | ✅ | — |
| `@zjarlin/flyway-ts` | `common/infra-backend/flyway-ts` | Flyway 兼容的 PostgreSQL/SQLite 迁移引擎：版本/checksum 校验、`flyway_schema_history` 记账、启动门禁与 `migrate`/`status` CLI；迁移集合由宿主显式提供 | `.` / `./backend`、`./backend/*` | — | — |
| `@zjarlin/tgm-ext` | `common/infra-backend/tgm-ext` | 数据库半边：ts-grm 的驱动表（PostgreSQL + sql.js）、连接与模型注册表、只读查询、显式写入端口与 `save` 一族，外加免注入的 `sqlClient` 门面；业务代码的库访问只经过这里 | `.` / `./backend`、`./shared`、`./contract`、`./postgres`、`./sqljs`、`./drivers`、`./node-connection`、`./di`、`./host-plugin` | — | — |
| `@zjarlin/grm-db-core` | `common/infra-backend/grm-db-core` | 实体公共契约的唯一一份：`EntityId` / `EntityInput` / `PageResult`；纯类型、零 import，页面 / SPI / 后端共用 | `.`、`./shared` | — | — |
| `@zjarlin/ui-foundation` | `common/components/ui-foundation` | 通用 UI 底座：与业务无关、与组件像素无关的纯函数、类型与少量 Vue 辅助（值语义/样式与视觉/时间/文件/Vue 辅助/通用枚举/Table·Form·Crud 类型），七组各一个 barrel；不产出组件像素（控制台着色已退役：日志统一走 `@zjarlin/platform-logger`） | `./{value,style,time,file,vue,enum}`、`./{value,style,time,file,vue,enum}/<file>`、`./types` | ✅ | — |
`common/element-picker/opener` 是配套的 VS Code 扩展（`zjarlin.zj-opener`，不随 npm 发布），一条 `vscode://` 链接同时设工程根并定位行列。

### system —— 平台系统域

| 包 | 目录 | 职责 / 页面 | 接口来源 | 宿主 | 页面 |
| --- | --- | --- | --- | --- | --- |
| `@zjarlin/system-user-ui` | `system/system-user` | 用户、部门、角色、菜单、个人资料 | 本包 `shared`（用户/部门/角色/菜单/授权） | ✅ | ✅ |
| `@zjarlin/system-user-profile-ui` | `system/system-user-profile` | 个人中心固定路由页，装配账号资料、改密和头像操作 | `@zjarlin/system-auth/account/profile`、`@zjarlin/system-user-ui` | ✅ | — |
| `@zjarlin/system-dict-ui` | `system/system-dict` | 字典领域**能力包**（页面已迁到 `runtime-crud` 的 Avue 资源）：读模型与 `DICT_TYPE`（`@zjarlin/system-dict-ui/dict`）、端口契约与解析（`/shared`、`/dict-data`）、标签组件（`/DictTag.vue`）与取数插件 | `@zjarlin/system-dict-ui/shared`、`/dict`、`/DictTag.vue` | — | — |
| `@zjarlin/system-post-ui` | `system/system-post` | 岗位管理；**同时承载 `/system/post` 十六个路径 / 十七个「方法 × 路径」**（一读一写两个服务，零手写 SQL，Excel 三条是 404 占位） | `@zjarlin/system-post-ui/shared`（浏览器侧）+ `@zjarlin/system-post-ui/backend`（宿主装配） | — | ✅ |
| `@zjarlin/system-demo` | `system/system-demo` | 系统管理域演示数据与内存传输，只在 `dataMode=demo` 装配 | `./model.mjs`、`./seeds.mjs` | — | — |
| `@zjarlin/system-auth` | `system/system-auth` | 浏览器会话、认证编排、账号状态、个人资料、请求策略与 Cordis 认证插件 | `.`、`./session`、`./account`、`./request/transport`、`./permission`、`./di` | ✅ | — |
| `@zjarlin/system-tenant-ui` | `system/system-tenant` | 租户、租户套餐；含顶栏 `TenantSelect` | 本包 `shared`（租户/套餐） | ✅ | ✅ |
| `@zjarlin/system-logger-ui` | `system/system-logger` | API 访问/错误日志、登录日志、操作日志 | 本包 `shared`（访问/错误/登录/操作日志） | ✅ | ✅ |
| `@zjarlin/system-message-ui` | `system/system-message` | 通知公告、站内信模板/列表/我的消息 | 本包 `shared`（公告/站内信模板与消息） | — | ✅ |
| `@zjarlin/system-sms-ui` | `system/system-sms` | 短信渠道、模板、发送日志 | 本包 `shared`（短信渠道/模板/日志） | — | ✅ |
| `@zjarlin/system-oauth2-ui` | `system/system-oauth2` | OAuth2 客户端/令牌、第三方登录绑定 | 本包 `shared` | — | ✅ |
| `@zjarlin/system-file-ui` | `system/system-file` | 文件记录、存储配置 | 本包 `./shared`、`./di`；为通用上传控件提供 `UploadFileApi` | ✅ | ✅ |
| `@zjarlin/system-area-ui` | `system/system-area` | 地区树维护 | 本包 `shared`（地区） | — | ✅ |
| `@zjarlin/system-agent-ui` | `system/system-agent` | **平台 AI 能力的唯一归属**：`components/page-agent` 通用页面助手（两种 OpenAI 协议 + 白名单工具，顶栏入口由本包 `./layout-plugin` 贡献）× `components/ai-agent-chat` 系统域业务聊天面板 | 自身协议实现 | ✅ | — |
| `@zjarlin/system-llm-ui` | `system/system-llm` | 模型服务商与提示词配置页（`/system/llm/config`）；端点尚未迁移，**未装进宿主** | 本包 `shared`（模型与提示词） | — | ✅ |

### biz —— 业务域

| 包 | 目录 | 用途 | 依赖的姊妹包 | 宿主 | 页面 |
| --- | --- | --- | --- | --- | --- |
| `@zjarlin/iot-device-ui` | `biz/iot/iot-device` | 产品与设备、分类、物模型、装配、协议接入与采集运行时 | `@zjarlin/iot-driver-ui`、`@zjarlin/ui-kit` | ✅ | ✅ |
| `@zjarlin/iot-data-ui` | `biz/iot/iot-data` | 设备遥测数据（单表查询 + 只读详情，无菜单锚点）；另有独立 npm 形态（采集 SPI + 一行渲染 + 路由注册） | `@zjarlin/cordis-ext`、`@zjarlin/http`、`@zjarlin/plugin-market`（仅宿主半边；独立形态只 peer `vue` / `element-plus` / `vue-router`） | ✅ | ✅ |
| `@zjarlin/iot-driver-ui` | `biz/iot-driver` | 驱动目录 / 能力清单 / 试连 + 驱动连接配置 + **运行期 TS 驱动**（`/iot/driver/runtime`：瀑布阵列 + 驱动族图标、Monaco 作者面、启停） | `@zjarlin/ui-kit`、`@zjarlin/plc4x-ts` | ✅ | ✅ |
| `@zjarlin/scada-kernel` | `biz/scada-kernel` | 组态场景模型、图元目录与纯协议（零 Vue / 零 HTTP / 零路由） | `@zjarlin/canvas-kernel` | ✅ | — |
| `@zjarlin/scada-host` | `biz/scada-host` | 组态宿主端口：请求客户端与身份注入、资产取数与轮询、发布页 API、词条 | `@zjarlin/scada-kernel`、`@zjarlin/canvas-kernel`、`@zjarlin/online-openapi-ui` | ✅ | — |
| `@zjarlin/scada-widgets` | `biz/scada-widgets` | 组态图元插件：仪表、控件、表单、图表、导航、弹窗、告警卡与工艺值 | `@zjarlin/canvas-kernel`、`@zjarlin/ui-kit` | ✅ | — |
| `@zjarlin/scada-symbols` | `biz/scada-symbols` | 组态图元作者：源码包编译、图元编辑器、图元库与资产历史 +「共享图库」页 | `@zjarlin/scada-kernel`、`@zjarlin/scada-host`、`@zjarlin/scada-widgets`、`@zjarlin/ui-kit` | ✅ | ✅ |
| `@zjarlin/scada-fbd` | `biz/scada-fbd` | 组态功能块图：块模型求值引擎、连线呈现与插件定义 | `@zjarlin/scada-kernel`、`@zjarlin/canvas-kernel` | ✅ | — |
| `@zjarlin/scada-cad` | `biz/scada-cad` | 组态 CAD 导入：DWG/DXF 解码、几何转换与 Worker 入口 | `@zjarlin/scada-kernel` | ✅ | — |
| `@zjarlin/scada-editor` | `biz/scada-editor` | 组态画面编辑器：画布、工具条、选择检查器、属性/事件/动作面板、组合图元 | `@zjarlin/scada-symbols`、`@zjarlin/scada-fbd`、`@zjarlin/scada-widgets`、`@zjarlin/scada-agent`、`@zjarlin/scada-host`、`@zjarlin/scada-kernel`、`@zjarlin/canvas-kernel`、`@zjarlin/ui-kit` | ✅ | — |
| `@zjarlin/scada-agent` | `biz/scada-agent` | 组态画布 AI 助手：编辑动作编排成画布工具（模型调用复用页面助手） | `@zjarlin/scada-3d`、`@zjarlin/scada-cad`、`@zjarlin/scada-kernel`、`@zjarlin/system-agent-ui` | ✅ | — |
| `@zjarlin/scada-3d` | `biz/scada-3d` | 组态文字生成三维：工业场景 DSL 编译与 three.js 视口 +「文字生成 3D」页 | `@zjarlin/scada-host`、`@zjarlin/scada-kernel` | ✅ | ✅ |
| `@zjarlin/scada-flow` | `biz/scada-flow` | 组态流程画布：节点式流程的编辑与呈现 | `@zjarlin/scada-kernel`、`@zjarlin/canvas-kernel` | ✅ | — |
| `@zjarlin/scada-runtime` | `biz/scada-runtime` | 组态运行态：图纸运行器、发布页、变量历史与趋势/资产过滤/安全域 +「首页」「已发布页面」 | `@zjarlin/scada-editor`、`@zjarlin/scada-symbols`、`@zjarlin/scada-widgets`、`@zjarlin/scada-host`、`@zjarlin/scada-kernel`、`@zjarlin/canvas-kernel`、`@zjarlin/online-openapi-ui` | ✅ | ✅ |
| `@zjarlin/scada-ui` | `biz/scada-ui` | 组态装配壳：工作台、发布对话框、模块入口、页面符号适配；装它一个即得到全部组态能力 | `@zjarlin/scada-editor`、`@zjarlin/scada-runtime`、`@zjarlin/scada-symbols`、`@zjarlin/scada-widgets`、`@zjarlin/scada-flow`、`@zjarlin/scada-host`、`@zjarlin/scada-kernel`、`@zjarlin/canvas-kernel`、`@zjarlin/finder`、`@zjarlin/icon-rail`、`@zjarlin/online-openapi-ui`、`@zjarlin/ui-kit` | ✅ | ✅ |

组态（SCADA）也是同一套规则：`biz/scada-ui` 已按功能拆成 12 个包（上表 12 行），依赖方向只允许向下
`scada-kernel ← scada-host ← 各功能包 ← scada-ui`。**装 `@zjarlin/scada-ui` 仍是完整组态**（它只做装配，
peer 依赖其余 11 个）；只装 `@zjarlin/scada-runtime` 就是一套运行态，只装 `@zjarlin/scada-editor` +
`@zjarlin/scada-kernel` 就是可嵌入的画面编辑器。页面 `component`、URL 与 `v-meta` 锚点逐字未变，
新增门禁是 `studio/scripts/feature-package-check/boundaries.mjs`（包清单契约 / 跨包相对路径 / 伸手进别人
源码目录（`frontend/*` 或历史 `src/*`）/ 包级成环 / 模板与样式引用可解析）。规格见 [Studio 组态功能包](../docs/features/scada-feature-packages/README.md)。
`biz/iot-device`、`biz/iot-data`、`biz/iot-driver`、`biz/iot-alert` 都是从 `biz/iot` 拆出的独立功能包（规则引擎 2026-12 并入 `iot-alert`）：宿主加一条依赖就整块可用，
不必引用包内深层文件。拆分只搬目录、不改组件路径，后端菜单 `component` 与 `v-meta:id` 全部保持原值，
所以「装哪个包」是独立的决定，不会改任何一个既存 URL。

**新业务（新的业务域 / 产线 / 行业模块）默认在这里开包，而且先只开最小可用页面**：一个 `frontend/views/<切片>/index.vue`（里面只有 `v-meta="{ name, parentName }"`）、一个同切片接口文件即可交付 —— 装一条依赖就出现在侧栏，之后按真实需求往里长。**不写 `pages.ts`**，也不改宿主 alias / paths。包模板、锚点字段规则、宿主接入与验收命令见 [biz/README.md](biz/README.md)。

## 包的三种形态

| 形态 | 判断依据 | 例子 |
| --- | --- | --- |
| **页面包** | 有 `frontend/views/**`（`pages.ts` 可选），宿主靠 `pageCatalog()` 发现 | `biz/*`（12）、`common/runtime-crud`、`system/*` 里带 `pages.ts` 的那些（含未装进宿主的 `system-llm`） |
| **能力包** | 无 `frontend/views/`，导出组件/函数/hook，由宿主或其它包显式 import | `ui-kit`、`navigation`（含兜底页）、`layout`、`login-ui`、`system-user-profile`、`canvas-kernel`、`online-openapi`、`system-agent`（原 `page-agent`）、`config-center`、`http` |
| **构建/工具包** | 运行在 Node 侧（Vite 插件、编译器） | `permission-meta/vite`、`element-picker/vite`、`devtools/vite` |
| **纯后端包** | 只有 `shared/` 和/或 `backend/` 与 `tests/`，无 `frontend/` | `platform-bus`、`platform-http`、`platform-http-contract`（只 `shared/`，浏览器可安全 import）、`platform-wire`（只 `backend/`）、`plc4x-ts`、`json-kit`（只 `shared/`）、`tree-kit`（只 `shared/`）、`date-kit`（只 `shared/`）、`scalar-kit`（只 `shared/`）、`grm-db-core`（只 `shared/`：纯类型，浏览器与后端共用）、`flyway-ts`（只 `backend/`：Flyway 引擎与迁移 CLI）、`tgm-ext`（`shared/` + `backend/`：驱动表、连接、端口与 `save` 一族）、`entity-model`（只 `backend/`：`EntitySchema` 与 `typeorm` 在浏览器侧没有意义） |
| **DI 桥接包** | 同时提供 `backend/` 的 Cordis/Inversify 生命周期桥接与无业务含义的 `frontend/` Vue resolver，不提供页面 | `cordis-ext` |

「纯后端包」这一行是**结构形态**（没有 `frontend/`），不是运行环境：`json-kit`、`tree-kit`、
`date-kit` 与 `scalar-kit` 的 `shared/` 都可被 Vue 页面直接 import，只是它们自己不拥有任何组件与页面。

### 包根只有半边，**没有 `src/` 这一层**

一个功能包根下只放它真正拥有的那几块：`shared/`（Zod 物模型 / DTO / 事件名，Node·Bun·浏览器三边可 import；
**API 默认实现 `shared/api.ts` 也在这里**，由 `exports['./di']` 暴露）、`backend/`（**只放服务端半边**：
Cordis 插件入口、ORM/Repository、`router.ts`、`service.ts`、`migrations/`）、`frontend/`（页面与前端实现）、
`tests/`、`migrations/`。不是每个包都要把这些目录凑齐 —— **纯后端包就到 `backend/` 为止，纯前端包就到
`frontend/` 为止**，`package.json` 的 `exports` 也只写真实存在的半边。

`shared/api.ts` 与 `backend/` 的分界（`frontend-architecture-check` 的 `di-impl-in-backend` 按文件存在判红）：
`./di` 的默认实现只依赖本包 `shared/` 契约与 `HOST_REQUEST_CLIENT`，浏览器与 Node 编译同一份代码；
`backend/` 里的是只有 Node 侧才成立的实现。把它放进 `backend/` 会让 `./di` 读起来像「服务端装配」，
后来的人就会把「打哪个端点」的知识也塞进服务端目录。前后两侧都有 provider 的包（`common/ui-kit`、
`common/infra/config-center`）用包根入口或 `frontend/di.ts` 汇合 `./shared/api.ts` 与 `./frontend/di.ts`，`exports['./di']` 仍指 `./di.ts`。

带页面的功能包只有一种布局（本仓 47 个包全部如此）：

| 页面位置 | 需要 `pages.ts`？ | `component` 推导 |
| --- | --- | --- |
| `<包>/frontend/views/**` | 不需要（目录即契约；要收窄集合时才写一行 `import.meta.glob`） | `frontend/views/` 之后去扩展名 |

`permission-meta/frontend/page-packages.ts` 的 `PAGE_VIEWS_DIRS` 仍按 `['src/views', 'frontend/views']` 顺序探测，
那是给外部存量项目用的兼容分支；**本仓不要再新开 `src/`**。两种布局对后端菜单完全等价：`component` 都是
「页面目录之后的相对路径」，所以从 `src/views` 搬到 `frontend/views` **不需要改任何菜单、URL 或 `v-meta:id`**。

## 宿主怎么消费

**接一个新包只需要改依赖**：在 `ui/package.json` 里写 `"@zjarlin/xxx": "workspace:*"`，然后在
**仓库根** `bun install`（根与 `backend-ts` 的 `workspaces` 都是通配模式，新包自动是工作区成员，
不用往里加条目）。包带后端半边（导出 `./controllers` / `./entities` / `./operations` 之一）时，
**不需要**再往 `backend-ts/package.json` 加一次：三个后端生成器的判据是「宿主装了的包」
= `ui/package.json` ∪ `backend-ts/package.json` 的直接依赖，同一个包的两半不登记两次
（只有纯后端包才写 `backend-ts`）。推导链断掉不会报错，只会静默 404 ——
门禁第十七条 `checkBackendHalves` 拦这个。之后：

- 页面从 `frontend/views/` 被发现、菜单从 `v-meta` 采集 —— 由 `pageCatalog()` 在构建期完成；
- 包里导出的东西按**包名**引用（`@zjarlin/xxx/frontend/foo.vue`）—— Node / Vite / `vue-tsc` 都走
  `node_modules` 软链 + 包的 `exports`，不需要改宿主任何配置文件。

`vite.config.ts` 的 `resolve.alias` 与 `tsconfig.json` 的 `paths` 只服务**短别名**写法（`@ui-kit`、
`@scada`、`@iot-device`），那是给既有包做简写，**不是接新包的前提**。维护时要记住：**`@iot-*`
必须排在 `@iot` 之前、`@scada-*` 必须排在 `@scada` 之前** —— 字符串前缀相同时，短的那条会把长别名
整段吃掉（组态 12 个包的别名见 `ui/vite.config.ts` 与 `studio/scripts/feature-package-check/aliases.mjs`，
两处必须逐条一致）。

`studio/packages/**` 里的裸依赖（`vue`、`element-plus`、`echarts`…）全部由宿主提供，包只用 `peerDependencies` 声明；`studio/tsconfig.json` 把裸模块回落到 `../ui/node_modules`。**不要在包内安装第二套 Vue / Element Plus。**

## 页面包的三个要素

页面能被菜单发现，缺一不可：

1. **被宿主显式依赖** —— 只有出现在 `ui/package.json` 的 **`dependencies`**（不是 `devDependencies`）里的包才会被 `pageCatalog()` 扫描。包里**只要有 `frontend/views/` 就算页面包**，不需要 `exports['./pages']`、也不需要 `pages.ts`。
2. **页面锚点写在模板最外层** —— 最外层第一个 `v-meta` 元素就是页面锚点，`v-meta="{ parentName, name }"` 即算声明（`componentName` 不用写：取同文件 `defineOptions({ name })`，读不到静态字符串时按组件路径兜底；写进 `v-meta` 会告警）（`page: true` / `v-meta:id` 都可省：`page: true` 在 `*.vue` 里是 0 命中，63 个 `v-meta` 文件里只有 5 个保留 `v-meta:id`），编译期被采集为菜单默认值与权限元数据。锚点不在最外层而又不写 `page: true` 时，该文件被当成「没有页面锚点」而**静默漏页**。硬校验：`parentName`（旧名 `group`）不能含 `/`、页面必须写 `name`。`component` 由文件位置推导（页面目录 `frontend/views/` 之后去扩展名）；写了 `pages.ts` 时必须被它的 glob 命中，否则报「页面锚点不在所属包的页面目录里」。`icon` / `order` **也不要写**：侧栏图标与排序以后端菜单配置为准（管理员界面的图标选择器 + 拖拽排序），写了会告警，值只作为「库里还没有这条菜单」时的首扫默认值。

   **菜单树上的字段都写在这个 `v-meta` 上，没有旁路配置表**：`path` / `hidden` / `button` / `permission` 都加在同一个对象里；而**页面形状**（`layout` / `mobileScreen` / `mobileFooter` / `keepAlive`）写在同文件的 `defineOptions({ … })` 里，`v-meta` 里写仍被采集但 `feature-package-check` 第九条会报（旧写法不该再扩散）。**URL 全部由文件位置决定**：目录段取这一组页面共用的文件夹名（`system/` → `/system`、`iot/` → `/iot`、`mobile/` → `/mobile`），页面段取自己的文件/文件夹名，所以页面只写 `name` + `parentName`。改中文菜单名不改 URL，`system_menu` 的目录行与 `role_menu_mapping` 的授权都不会漂。`path` / `parent` 是逃生口：要保住历史地址（`/Repair`）或一个中文目录跨了两棵文件夹树时才写；推不出唯一 URL 且由 ≥2 个包供页面的目录，门禁会要求有人写 `parent`。字段清单只有一处：`common/permission-meta/frontend/catalog/meta-fields.ts`（未登记的键由门禁第九条拦下）。其中 `layout: 'mobile'`（旧写法 `mobileScreen`）**只选壳**（这一页用 `MobileLayout` 还是 `AdminLayout`），不是移动端菜单显隐；菜单显隐任何一端都只认 `hidden`，移动壳要导航条就读 `@zjarlin/layout` 的 `MENU_ITEMS`（与后台侧栏同一份），第二套显隐由门禁第十四条拦下。
3. **管理员会话同步过一次后端菜单** —— 宿主管员登录时把清单同步到 `/system/menu/metadata/sync`，之后路由与侧栏从后端生效菜单装配。

`pages.ts` 现在是**可选的收窄入口**（23 个包还在用，多数是历史写法），写的时候是一行 `import.meta.glob`：

- 通用写法 `./frontend/views/**/*.{vue,tsx}`；
- `system-user` 收窄成 `./frontend/views/system/**/index.vue`（`frontend/views/Profile/` 的个人中心由宿主 props 装配，不进页面表），`common/runtime-crud` 收窄成 `./frontend/views/**/*.vue`（没有 tsx 页面）。

新包不需要写它：不写时 `frontend/views/**/*.{vue,tsx}` 全量按约定装配。

组件路径与后端菜单 `component` 字段一一对应。

## 通用组件硬约束

- **通用组件按能力命名**：名字描述“做什么”，不描述数据来源、业务域、页面或宿主。字典下拉是 `OptionSelect`，不是 `DictSelect`；字典标签是 `TagList` / `EnumTag`，不是 `DictTag`。
- **通用组件必须下沉本目录**：与数据源无关的基础件放 `common/*`，不得在 `ui/` 与本目录各留一份；只有一个真实调用方的组件留在所属 feature 的 `components/`。
- **特化接口用二次封装**：需要 `dictType` / `userId` / `deptId` 等业务语义时，不修改通用组件，在 `system` / `biz` / 功能包写薄包装；包装层只做参数翻译，透传全部 attrs 与 slots，禁止复制通用模板。
- **完整规范**：[vue-component-convention.md](vue-component-convention.md)。

## 页面锚点声明

2026-11-06 的菜单迁移仅在已有根元素增加编译期 `v-meta` 属性，不新增模板块、状态或交互职责。对本次仅增加锚点的既有大组件保留行数例外；后续触碰功能职责仍需按组件规范拆分。辅助表单和组件不声明 `page: true`。

## 源码形态：`.mjs` + `.d.mts` 还是 `.ts`

29 个包全部**不产物化**（脚手架 CLI 的 `code-studio` 是唯一的 npm 发布物，2026-11-14 已删除），Vite 直接吃源码，因此：

| 文件 | 何时用 |
| --- | --- |
| `.mjs` + 同名 `.d.mts` | 纯逻辑（无 Vue、无 DOM），要被 `node --test` 直接执行。类型由 `.d.mts` 提供，改 `.mjs` 必须同步 `.d.mts` |
| `.ts` / `.vue` | 组件、hook、依赖注入、需要泛型或 SFC 的场景 |
| `scripts/*.mjs` | 一次性校验/截图脚本，TS 永远不 import 时不必配 `.d.mts` |

判定标准：**这个文件要不要被裸 Node 直接执行？** 要 → `.mjs`；只被 Vite / `vue-tsc` 处理 → `.ts`。`studio/tsconfig.json` 用 `allowJs: true` + `checkJs: false` 保证 `.mjs` 被收进类型图但不做 JSDoc 推断，类型一律以 `.d.mts` 为准。

### 为什么明明 `type: "module"` 还写 `.mjs`

29 个包的 `package.json` 全部声明了 `"type": "module"`，理论上裸 `.js` 就已经是 ESM。仍然一律写 `.mjs`，是为了**让扩展名自己说明模块制式**：

- 文件被复制/软链到别人的工程（宿主侧车、Electron 壳）时，最近的 `package.json` 未必是 `type: module`，`.mjs` 在任何作用域下都是 ESM，不会因为落点变了而 `Cannot use import statement outside a module`。
- 反过来，`studio/package.json` **没有** `type` 字段（CJS 作用域），`studio/scripts/**` 里那 4 个脚本（`feature-package-check/*`）全是 `.mjs` —— 这是必需的，写成 `.js` 会在 `import` 那行直接语法错误。
- `ui/package.json` 是 `type: module`，所以 `ui/src/` 下**一个 `.mjs` 都没有**，普通 `.ts`/`.js` 已经是 ESM，再加 `.mjs` 只是噪音。

### 什么时候用 `.cjs`

`.cjs` 只出现在**必须走 CommonJS** 的地方：本目录已无（2026-11-14 随脚手架 CLI 删掉了 `common/cli/templates/`）。
宿主 ESLint 已升到 10，配置改成 flat config 的 `ui/eslint.config.mjs`（ESLint 10 不再读 `.eslintrc.*`，
旧的 `ui/.eslintrc.cjs` 已删）。全仓只剩一处：`ui/scripts/html-in-canvas-electron/main.cjs`
—— 那是 Electron 主进程的入口，Electron 按 CommonJS 加载它。

一句话：**包内业务代码一律 ESM（`.mjs` / `.ts` / `.vue`），`.cjs` 只用于「宿主环境强制 CJS」的边界文件**；本目录 `frontend/` 下没有、也不应该有 `.cjs`。

## 验证

下面的命令在装好依赖后本地可跑（`ui/node_modules`、`studio/node_modules`）；需要真实浏览器、`bun` 或生产打包的验收在 182 TeamCity 执行。

```bash
# Studio 自身的测试与类型检查（仓库根 studio/）
cd studio
bun run test              # openapi-workbench + permission-meta + cli + feature-package
bun run typecheck         # openapi-workbench + permission-meta

# 单个包的纯函数测试
node --test studio/packages/common/infra/runtime-crud/tests/controller.test.mjs
node --test packages/biz/scada-kernel/tests/*.test.mjs   # 组态拆包后纯模型测试在 kernel / host / runtime 等包的 tests/ 内

# 宿主侧（页面包的真实入口）
cd ../ui
bun run typecheck && bun run test && bun run build
```

宿主侧的浏览器验收（截图/交互断言）在各包的 `README.md` 里单独给出，例如 `ui/scripts/verify-web.mjs`（page-agent）、`verify-symbol-library.mjs`（图元库）。**纯协议测试不能替代真实浏览器证据。**