# 前端复用包

Studio 的前端复用统一放在 `packages/{biz,system,common}/<name>`，每个包至少有 `package.json` 与 `src/`；**页面包**（30 个里的 17 个）额外带一个 `pages.ts`，其余 13 个是能力包或构建/工具包。应用壳只保留在宿主仓库的 `ui/`，本目录不提供第二套壳。

- `common/`：与业务数据源无关的基础 UI、平台契约、工具与生成物。
- `system/`：平台自带的系统域页面与特化组件，如用户、部门、租户、字典、菜单。
- `biz/`：业务域页面与特化组件，如 IoT、SCADA、项目业务。
- 依赖方向保持单向：`biz → system | common`；`common` 不得反向依赖 `system` / `biz`，也不得 import 宿主页面或 store。

## 全量清单

`宿主` 一列指当前宿主 `ui/package.json` 是否显式安装了该包；`pages.ts` 一列指包内是否有该文件（有即会参与 `pageCatalog()` 的页面发现与菜单采集）。没有 `pages.ts` 的包不会被菜单发现，装上也只作为能力库被 import。

### common —— 通用能力

| 包 | 目录 | 用途 | 关键入口 | 宿主 | `pages.ts` |
| --- | --- | --- | --- | --- | --- |
| `@zjarlin/ui-kit` | `common/ui-kit` | 基础 UI 组件、工具函数、`@ui-kit/http` 请求门面与 `@ui-kit/host` 宿主端口 | `./components/*`、`./host`、`./http`、`./hooks/*`、`./utils/*` | ✅ | — |
| `@zjarlin/canvas-kernel` | `common/canvas-kernel` | LeaferJS 画布内核：视口、插件注册表、图元模板编译器；零业务认知 | `./catalog`、`./plugin`、`./template`、`./layout`、`./events` | ✅ | — |
| `@zjarlin/config-center` | `common/config-center` | 运行期应用配置中心：品牌/登录页/开关由后端下发，失败回落内置默认 | `.`（`createConfigurationCenter`、`readBuildConfiguration`） | ✅ | — |
| `@zjarlin/feature-login` | `common/feature-login` | 登录页展示：布局/品牌/背景/欢迎区、设置面板与预览弹窗、配置导出；账号表单仍在 `ui-kit/features/account` | `.`、`./page`、`./settings`、`./preview`、`./messages`、`./export` | ✅ | — |
| `@zjarlin/permission-meta` | `common/permission-meta` | 编译期采集 `v-meta` 生成权限元树、注入 `v-permission-meta`；`pageCatalog()` 做页面发现与菜单采集 | `./vite`、`./meta`、`./runtime`、`./page-catalog-plugin`、`./menu-catalog` | ✅ | — |
| `@zjarlin/element-picker` | `common/element-picker` | 元素拾取 → 源码定位（编译期写 `data-source-loc`，运行期 Chrome 式拾取器） | `./vite`、`./location`、`./browser`、`./editor-bridge` | — | — |
| `@zjarlin/devtools` | `common/devtools` | 生产构建可用的 Vue DevTools：页内 iframe 面板 + 元素拾取浮条（入口默认隐藏，按浏览器偏好记住） | `./vite`（拷贝官方客户端）、`./runtime`（注册钩子）、`./DevToolsSection.vue` | — | — |
| `@zjarlin/online-openapi-ui` | `common/online-openapi` | 接口资产库（方法/URL/头/体）+ OpenAPI/curl 导入 + 在线试读 + 按接口取值 | `.`、`./components/*`、`./openapi.mjs`、`./curl.mjs`、`./api-value.mjs` | ✅ | — |
| `@zjarlin/openapi-workbench` | `common/openapi-workbench` | 无框架纯 TS：OpenAPI 3.1 投影、请求构造、响应解析、TS 代码生成 | `.`（`src/index.ts`） | — | — |
| `@zjarlin/runtime-crud-ui` | `common/runtime-crud` | 把后端 `runtime_resource` 的 Avue option 元数据解释执行为 CRUD 页面 | `.`（`RuntimeCrud`）、`./pages`、`./install` | ✅ | ✅ |
| `@zjarlin/page-agent` | `common/page-agent` | 页面底部/顶栏悬浮助手：两种 OpenAI 协议 SSE + 白名单工具多轮调用 | `.`（`PageAgent`、`providePageAgent`、`usePageAgent`） | ✅ | — |
| `@zjarlin/axios-configuration` | `common/axios-configuration` | 请求配置面板：路径 + 请求头 + Query + JSON body，经宿主注入的客户端发送 | `.`、`./AxiosConfigPanel.vue`、`./model`、`./messages` | — | — |
| `@zjarlin/demo-screen-ui` | `common/demo-screen` | 最小 v-meta 页面示例：页面锚点 + 调后台接口的屏幕组件 | `.`、`./pages` | — | ✅ |
| `code-studio` | `common/cli` | 工程脚手架 CLI（web/desktop 目标、TeamCity 配置、部署模板），npm 上是仓库启动器 | `bin/code-studio.js` | — | — |

`common/element-picker/opener` 是配套的 VS Code 扩展（`zjarlin.zj-opener`，不随 npm 发布），一条 `vscode://` 链接同时设工程根并定位行列。

### system —— 平台系统域

| 包 | 目录 | 职责 / 页面 | 接口来源 | 宿主 | `pages.ts` |
| --- | --- | --- | --- | --- | --- |
| `@zjarlin/system-api` | `system/system-api` | 无页面：系统/基础设施 REST 客户端的**唯一实现** | `@zjarlin/system-api/{system,infra}/*` | ✅ | — |
| `@zjarlin/system-user-ui` | `system/system-user` | 用户、部门、角色、菜单、个人资料 | `system-api/system/{user,dept,role,menu,permission}` | ✅ | ✅ |
| `@zjarlin/system-foundation-ui` | `system/system-foundation` | 参数配置、字典类型/数据、岗位 | `system-api/infra/config`、`system-api/system/{dict,post}` | ✅ | ✅ |
| `@zjarlin/system-tenant-ui` | `system/system-tenant` | 租户、租户套餐；含顶栏 `TenantSelect` | `system-api/system/tenant*` | ✅ | ✅ |
| `@zjarlin/system-logger-ui` | `system/system-logger` | API 访问/错误日志、登录日志、操作日志 | `system-api/infra/{apiAccessLog,apiErrorLog}`、`system-api/system/{loginLog,operatelog}` | ✅ | ✅ |
| `@zjarlin/system-message-ui` | `system/system-message` | 通知公告、站内信模板/列表/我的消息 | `system-api/system/{notice,notify/*}` | — | ✅ |
| `@zjarlin/system-mail-ui` | `system/system-mail` | 邮件账号、模板、发送日志 | `system-api/system/mail/*` | — | ✅ |
| `@zjarlin/system-sms-ui` | `system/system-sms` | 短信渠道、模板、发送日志 | `system-api/system/sms/*` | — | ✅ |
| `@zjarlin/system-oauth2-ui` | `system/system-oauth2` | OAuth2 客户端/令牌、第三方登录绑定 | `system-api/system/{oauth2,social}/*` | — | ✅ |
| `@zjarlin/system-file-ui` | `system/system-file` | 文件记录、存储配置 | `system-api/infra/{file,fileConfig}` | ✅ | ✅ |
| `@zjarlin/system-area-ui` | `system/system-area` | 地区树维护 | `system-api/system/area` | — | ✅ |
| `@zjarlin/system-agent-ui` | `system/system-agent` | 模型配置页；另可复用 `components/ai-agent-chat` 聊天面板 | `system-api/system/llm` | — | ✅ |

### biz —— 业务域

| 包 | 目录 | 用途 | 依赖的姊妹包 | 宿主 | `pages.ts` |
| --- | --- | --- | --- | --- | --- |
| `@zjarlin/iot-ui` | `biz/iot` | 产品与设备（左产品右设备）、装配与运行、协议接入、插件、IoT 首页 | `@zjarlin/system-api`、`@zjarlin/ui-kit` | ✅ | ✅ |
| `@zjarlin/iot-alert-ui` | `biz/iot-alert` | 告警配置/记录/推送人 + 实时告警通道（含宿主挂载点） | `@zjarlin/system-api`、`@zjarlin/ui-kit` | ✅ | ✅ |
| `@zjarlin/iot-rule-ui` | `biz/iot-rule` | 规则引擎（条件/动作/模拟）+ 数据桥接 | `@zjarlin/ui-kit` | ✅ | ✅ |
| `@zjarlin/scada-ui` | `biz/scada-ui` | 组态画面、大屏、流程画布、图元编辑器、3D 文本；浏览器与 Electron 共用 | `@zjarlin/canvas-kernel`、`@zjarlin/online-openapi-ui`、`@zjarlin/ui-kit` | ✅ | ✅ |

`biz/iot-alert` 与 `biz/iot-rule` 是从 `biz/iot` 拆出的独立功能包：宿主加一条依赖就整块可用，不必引用包内深层文件。

**新业务（新的业务域 / 产线 / 行业模块）默认在这里开包，而且先只开最小可用页面**：一个 `pages.ts`、一个 `v-meta` 锚点、一个同切片接口文件即可交付，装一条依赖就出现在侧栏，之后按真实需求往里长。包模板、锚点字段规则、宿主接入三处、后端菜单放行与验收命令见 [biz/README.md](biz/README.md)。

## 包的三种形态

| 形态 | 判断依据 | 例子 |
| --- | --- | --- |
| **页面包** | 有 `pages.ts`，页面写在 `src/views/**`，宿主靠 `pageCatalog()` 发现 | `biz/*`（4）、`common/runtime-crud`、`common/demo-screen`、`system/*` 中除 `system-api` 外的 11 个 |
| **能力包** | 无 `pages.ts`，导出组件/函数/hook，由宿主或其它包显式 import | `ui-kit`、`feature-login`、`canvas-kernel`、`online-openapi`、`page-agent`、`config-center`、`axios-configuration` |
| **构建/工具包** | 运行在 Node 侧（Vite 插件、CLI、编译器） | `permission-meta/vite`、`element-picker/vite`、`devtools/vite`、`common/cli` |

## 宿主怎么消费

三条路径必须同时成立，少一条就 `Cannot find module`：

1. **声明依赖** —— `ui/package.json` 里写 `"@zjarlin/xxx": "file:../studio/packages/<group>/<name>"`（pnpm workspace 内部用 `workspace:*`）。
2. **Vite 别名** —— `ui/vite.config.ts` 的 `resolve.alias` 把 `@ui-kit`、`@scada`、`@iot`、`@studio` 等前缀指到 `studio/packages/*/src`，让宿主直接吃源码，不依赖包是否产物化。
3. **TS 路径** —— `ui/tsconfig.json` 的 `paths` 与 `studio/tsconfig.json` 的 `paths` 各写一份，供 `vue-tsc` 与编辑器解析（Vite 的 alias 对 TypeScript 不可见）。

`studio/packages/**` 里的裸依赖（`vue`、`element-plus`、`echarts`…）全部由宿主提供，包只用 `peerDependencies` 声明；`studio/tsconfig.json` 把裸模块回落到 `../ui/node_modules`。**不要在包内安装第二套 Vue / Element Plus。**

## 页面包的三个要素

页面能被菜单发现，缺一不可：

1. **被宿主显式依赖** —— 只有出现在 `ui/package.json` 的 **`dependencies`**（不是 `devDependencies`）里的包才会被 `pageCatalog()` 扫描；而且包清单必须导出 `exports['./pages']`，否则发现不了。
2. **页面锚点写在模板最外层** —— 最外层第一个 `v-meta` 元素就是页面锚点，`v-meta="{ name, parentName }"` 即算声明（`componentName` 不用写：取同文件 `defineOptions({ name })`，读不到静态字符串时按组件路径兜底；写进 `v-meta` 会告警）（`page: true` / `v-meta:id` / `path` 都可省，存量 43 页全是这种写法），编译期被采集为菜单默认值与权限元数据。锚点不在最外层而又不写 `page: true` 时，该文件被当成「没有页面锚点」而**静默漏页**。硬校验：`path` / `parent` 若写必须绝对路径（以 `/` 开头）、`parentName`（旧名 `group`）不能含 `/`、页面必须写 `name`；另外 `path` 写在 `parent` 之下时必须以该 `parent` 为前缀。`component` 由文件位置推导（`src/views/` 之后去扩展名），必须能被 `pages.ts` 的 glob 命中，否则报 `页面锚点没有通过 /pages 导出`。`icon` / `order` **也不要写**：侧栏图标与排序以后端菜单配置为准（管理员界面的图标选择器 + 拖拽排序），写了会告警，值只作为「库里还没有这条菜单」时的首扫默认值。
3. **管理员会话同步过一次后端菜单** —— 宿主管员登录时把清单同步到 `/system/menu/metadata/sync`，之后路由与侧栏从后端生效菜单装配。

`pages.ts` 全部是一行 `import.meta.glob`，只有两种写法：

- 17 个页面包里 15 个统一写 `./src/views/**/*.{vue,tsx}`；
- 两处例外：`system-user` 只 glob `./src/views/system/**/index.vue`（`src/views/Profile/` 的个人中心由宿主 props 装配，不进页面表），`common/runtime-crud` 只 glob `./src/views/**/*.vue`（没有 tsx 页面）。

组件路径与后端菜单 `component` 字段一一对应。

## 通用组件硬约束

- **通用组件按能力命名**：名字描述“做什么”，不描述数据来源、业务域、页面或宿主。字典下拉是 `OptionSelect`，不是 `DictSelect`；字典标签是 `TagList` / `EnumTag`，不是 `DictTag`。
- **通用组件必须下沉本目录**：与数据源无关的基础件放 `common/*`，不得在 `ui/` 与本目录各留一份；只有一个真实调用方的组件留在所属 feature 的 `components/`。
- **特化接口用二次封装**：需要 `dictType` / `userId` / `deptId` 等业务语义时，不修改通用组件，在 `system` / `biz` / 功能包写薄包装；包装层只做参数翻译，透传全部 attrs 与 slots，禁止复制通用模板。
- **完整规范**：[vue-component-convention.md](vue-component-convention.md)。

## 页面锚点声明

2026-11-06 的菜单迁移仅在已有根元素增加编译期 `v-meta` 属性，不新增模板块、状态或交互职责。对本次仅增加锚点的既有大组件保留行数例外；后续触碰功能职责仍需按组件规范拆分。辅助表单和组件不声明 `page: true`。

## 源码形态：`.mjs` + `.d.mts` 还是 `.ts`

29 个包里只有 3 个 `private: false`（`element-picker`、`permission-meta`、`common/cli` 的 `code-studio` 启动器），其余全部**不产物化**，Vite 直接吃源码，因此：

| 文件 | 何时用 |
| --- | --- |
| `.mjs` + 同名 `.d.mts` | 纯逻辑（无 Vue、无 DOM），要被 `node --test` 直接执行。类型由 `.d.mts` 提供，改 `.mjs` 必须同步 `.d.mts` |
| `.ts` / `.vue` | 组件、hook、依赖注入、需要泛型或 SFC 的场景 |
| `scripts/*.mjs` | 一次性校验/截图脚本，TS 永远不 import 时不必配 `.d.mts` |

判定标准：**这个文件要不要被裸 Node 直接执行？** 要 → `.mjs`；只被 Vite / `vue-tsc` 处理 → `.ts`。`studio/tsconfig.json` 用 `allowJs: true` + `checkJs: false` 保证 `.mjs` 被收进类型图但不做 JSDoc 推断，类型一律以 `.d.mts` 为准。

### 为什么明明 `type: "module"` 还写 `.mjs`

29 个包的 `package.json` 全部声明了 `"type": "module"`，理论上裸 `.js` 就已经是 ESM。仍然一律写 `.mjs`，是为了**让扩展名自己说明模块制式**：

- 文件被复制/软链到别人的工程（`cli/templates/**` 生成的宿主、Electron 侧车）时，最近的 `package.json` 未必是 `type: module`，`.mjs` 在任何作用域下都是 ESM，不会因为落点变了而 `Cannot use import statement outside a module`。
- 反过来，`studio/package.json` **没有** `type` 字段（CJS 作用域），`studio/scripts/**` 里那 4 个脚本（`feature-package-check/*`）全是 `.mjs` —— 这是必需的，写成 `.js` 会在 `import` 那行直接语法错误。
- `ui/package.json` 是 `type: module`，所以 `ui/src/` 下**一个 `.mjs` 都没有**，普通 `.ts`/`.js` 已经是 ESM，再加 `.mjs` 只是噪音。

### 什么时候用 `.cjs`

`.cjs` 只出现在**必须走 CommonJS** 的地方：本目录 12 个（全部在 `common/cli/templates/`），全仓另加 `ui/.eslintrc.cjs` 共 13 个，两处用途：

| 位置 | 为什么必须是 CJS |
| --- | --- |
| `common/cli/templates/desktop/*.cjs`（`main` / `preload` / `runtime` / `paths` / `migration` / `secrets` / `sidecars` / `build` / `release` / `launch`） | Electron 主进程与 `preload`：该模板 `package.json` 不含 `type`，且 `sandbox: true` 的 preload 不支持 ESM。这些文件是**生成给新应用**的，`build.cjs` 也只认 `require()` |
| `ui/.eslintrc.cjs`、`cli/templates/admin-shell/.eslintrc.cjs` | 两个 `package.json` 都是 `type: module`，而 ESLint 8 的配置文件必须是 CJS。写成 `.eslintrc.js` 会被当 ESM 解析，`module.exports` 直接抛错 |

一句话：**包内业务代码一律 ESM（`.mjs` / `.ts` / `.vue`），`.cjs` 只用于「宿主环境强制 CJS」的边界文件**；本目录 `src/` 下没有、也不应该有 `.cjs`。

## 验证

本机不构建、不安装、不跑测试；构建与验收在 182 TeamCity 执行。

```bash
# Studio 自身的测试与类型检查（仓库根 studio/）
cd studio
pnpm test              # openapi-workbench + permission-meta + cli + feature-package
pnpm typecheck         # openapi-workbench + permission-meta

# 单个包的纯函数测试
node --test packages/common/runtime-crud/src/controller.test.mjs
node --test packages/biz/scada-ui/src/graphics/*.test.mjs

# 宿主侧（页面包的真实入口）
cd ../ui
npm run typecheck && npm test && npm run build
```

宿主侧的浏览器验收（截图/交互断言）在各包的 `README.md` 里单独给出，例如 `ui/scripts/verify-web.mjs`（page-agent）、`verify-symbol-library.mjs`（图元库）。**纯协议测试不能替代真实浏览器证据。**
