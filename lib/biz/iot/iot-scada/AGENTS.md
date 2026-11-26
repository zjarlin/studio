# iot-scada 使用指南

## 职责和入口

本模块只负责 scada，实现位于 `src/main/kotlin/site/addzero/biz/iot/scada`。包内 README 与 Controller/Service 是真实 API 入口。宿主在 module.yaml 声明 `//studio/lib/biz/iot/iot-scada` 即可消费；沿用宿主的 Koin 和 Controller 注册机制，不另建 JVM 入口。

## 依赖与配置

实体、DTO、Service 接口来自 `../iot-contracts`（手写源码）；功能依赖见本模块 module.yaml。协议能力复用相邻 device-runtime、protocol-reader，禁止反向依赖父聚合模块。契约源码为手写 Kotlin（`../iot-contracts` 的 `src/main/kotlin`），Studio 代码生成器已移除，不再有 `codeStudioSync` 或脚手架登记。

数据库、租户上下文和调度生命周期由宿主提供，默认配置仍在 backend 的 YAML。异常沿用领域和传输层处理；UNKNOWN 设备执行结果不得自动重试。数据库测试只能使用隔离测试库。

## 接口取值变量

变量 `source = 'API'` 用 `content.api`（接口资产 code）、`content.path`（`$` 或 `a.b[0]` 形式的取值路径）与 `content.maxAgeMillis` 声明。`ScadaApiVariableSampler` 是唯一预取入口：`ScadaVariableRuntime` 按租户运行周期取全量，`ScadaAssetPreview` 按依赖变量或试算目标缩小范围；结果键是变量 code，值是 `{value, sampledAt, error}`，与 `evaluateAssets` 的 `apis` 参数同名。它是 JVM 快照，不是第二套求值器——质量、过期与坏值判定仍由共享解释器完成。

`transport: 'host'` 的接口与带 `logic` 的接口只能在浏览器执行，JVM 侧必须返回 `BAD` 并写明原因，不能退回内部常量或静默跳过。外部接口经 `OnlineOpenApiCaller` 调用，2xx + JSON + 路径命中才算成功；路径缺失、非 JSON、超时与网络错误都只影响该变量。

变量点表已扩到 26 列：末尾新增「接口」「取值路径」，来源列接受 `API` 与中文同义写法；导出接口变量时值列留空、有效秒数照写。换算系数/偏移对数值型设备点位与接口变量开放，校验文案为「只有数值型设备点位或接口变量可以配置换算系数与偏移」。

## 验证

在 iot-platform 根目录执行 `./studio/kotlin test -m iot-scada`；独立 Studio 仓库使用 `./kotlin test -m iot-scada`。跨域集成验证另执行 `./studio/kotlin test -m iot-tests`。测试辅助库 iot-test-support 只作 test-dependency。

图元 HTML、SVG、模板、Vue 原始源码、路径及取值脚本不设字符或行数上限，保存仍受单条资产 4 MiB 总字节边界约束。完整内联 `<script>` 可存储，仅由前端隔离 iframe 执行；外链脚本、事件属性与嵌套执行容器仍拒绝。`html.vueSource` 保留 Vue SFC 原文，`html.source` 为宿主编译产物。`html.script` 是独立的取值脚本字段，不等于源码内联 JavaScript。

## 图元多文件源码包

`content.html.sourcePackage` 可选；出现时必须为 `{version:1, entry, dependencies, files:[{path,content}], npmDependencies?}`，包与文件拒绝未知键和无效类型。入口必须指向包内 `.vue` 文件；宿主运行时 `dependencies` 仅允许不重复的 `vue`、`echarts`，且必须包含 `vue`。额外 npm 包通过 `npmDependencies` 声明包根名到精确语义版本的映射（最多 32 项），允许作用域包，不允许范围、URL 或覆盖 Vue/ECharts 单例。路径最多 240 个 ASCII 字符，由非空的字母/数字/下划线/点/短横线段组成，禁止绝对路径、`.`/`..`、反斜杠、重复路径。支持扩展名以 `ScadaSymbolSourcePackage.kt` 与前端契约为准；声明文件也保留在源码包中。

源码包最多 128 文件，每文件 UTF-8 不超过 128 KiB，总源码不超过 768 KiB；这是源码包专用边界，既有 `html.source`、`html.vueSource` 的规则不变，整条资产仍受 4 MiB 总边界保护。`html.source` 仍必须提供编译 HTML，源码包与编译产物同时落库，原文不得丢弃或改写。服务端不执行或编译源码；运行时继续由前端既有 sandbox 渲染编译产物，不能因声明依赖放宽外链脚本校验。

校验入口为 `ScadaSymbolSourcePackage.kt`，与 `packages/common/components/canvas-kernel/src/template/source-package.mjs` 契约保持一致；真实持久化测试在 `ScadaAssetStoreTest.kt`，覆盖连接重开、全局图元角色授权、业务租户隔离、乐观锁、非法保存回滚与 UTF-8 字节边界。`ScadaSymbolNpmTest.kt` 验证依赖声明；`SCADA_SOURCE_ARTIFACTS=/absolute/import-bundle.json` 可启用 `ScadaSourceArtifactImportTest`，让真实编译产物经过 Controller、隔离 SQLite、重开与跨租户读取验证。该测试不代表所有资产已完成浏览器交互验收。 数百 MiB 整包使用显式 `TestApplication` 和五分钟 `withTimeout`，在 `finally` 中停止宿主；不要恢复为默认一分钟的 `testApplication` 包装器，也不要用通用协程 JVM 属性猜测覆盖其超时。

## 复合图元与实例快照

`ScadaCompositionValidation.kt` 校验结构化 `composition = {version:1, scene, definitions}`，画面节点可用 `symbolSnapshot` 固定完整定义。组合与其它渲染源互斥，局部节点只引用本层 definitions，不再内嵌 symbolSnapshot。当前仅支持静态组合；运行绑定、事件、状态接口与 FBD 控制节点必须拒绝，不能静默忽略。

保存复用 `ScadaAssetStore` 的事务。custom_ 依赖必须带 `assetVersion: {id, revision}`，id 先转正 Long，再在全局图元目录核验当前或历史版本的完整内容；不能仅相信客户端身份，也不能使用没有 content_snapshot 的历史行。根图元保存不得携带自身 assetVersion。循环沿祖先 code 路径检测；重复分支按实际实例计数，深度上限 8、展开对象上限 500、完整快照上限 4 MiB。

前端契约与完整未完成范围见 [复合图元规格](../../../../docs/features/everything-is-symbol/README.md)。验证复用本模块命令，相关用例在 `ScadaCompositionValidationTest.kt` 与 `ScadaAssetStoreTest.kt`；浏览器切片不能代替存储或 PostgreSQL 验收。

## 图纸发布页面

`ScadaPageStore` 提供 `publish` / `read` / `history` / `rollback`，传输复用 `IotScadaAssetController` 的 `/iot/scada-asset/pages`。首页正式入口是 `studio/packages/biz/scada-runtime/src/views/scada/home/index.vue` 中的 `PublishedPage`，它请求 `GET /iot/scada-asset/pages/home_overview` 并运行发布快照，不直接读取 `/iot/scada-asset/symbols`。发布输入携带 `expectedStateRevision`（草稿）和 `expectedRevision`（页面，首次为 `"0"`）；回滚追加版本，不修改历史和草稿。消费宿主必须加载模块资源中的 PostgreSQL / SQLite 发布表迁移。

页面读取要求明确的 `visitTenantId`，授权键为 `scada:page:<code>:view`，并兼容 `scada:engineering:access` 与 `*:*`。首页 `home_overview` 优先读取当前租户发布版本，未发布时回退 `tenant_id=0` 的应用默认版本；其它页面严格按租户隔离。历史查询与发布、回滚管理入口都要求 `scada:engineering:access` 或 `*:*`；发布和回滚会追加版本。首页菜单权限是 `scada:page:home_overview:view`，菜单组件名为 `ApplicationHome`，路径为 `/home`；设备、接口和业务动作仍按各自权限校验，页面读取权限不能绕过它们。生命周期及未验收边界见 [活动规格](../../../../docs/features/published-drawing-pages/README.md)。验证继续使用本模块测试命令，新增 `ScadaPageStoreTest`、真实 Controller 端点用例及 PostgreSQL 契约用例。

## 全局图元目录

SYMBOL 是所有租户共享的定义资产；SCREEN、VARIABLE、FUNCTION、API 等业务资产仍按 tenant_id 隔离。复用 ScadaAssetStore 与原资产/历史表，不另建资产系统。旧图元保留原 tenant_id 作来源审计，新图元以 0 标记全局来源；固定 id、revision、历史与快照内容不得改写。

**图元定义是数据，不是代码。** 578 条工业图元的几何分四批随迁移（批 1 `V20261117_010000__seed_industrial_symbols.sql` 254 条、批 2 `V20261118_010000__seed_industrial_symbols_batch2.sql` 108 条、批 3 `V20261118_020000__seed_industrial_symbols_batch3.sql` 108 条、批 4 `V20261119_010000__seed_industrial_symbols_batch4.sql` 108 条）种进 `iot_scada_asset`（`kind='SYMBOL'`、`tenant_id=0`）；前端、画布内核与 3D 桥接都不再内置任何图元几何，只按 `code` 引用。种子由 `studio/scripts/scada-symbols/build-seed-migrations.mjs` 按 `seed-format.mjs` 的 `SEED_BATCHES` 遍历生成，每批 PG 与 SQLite 两份必须同时产出——**不要手写或手改这些迁移**，改夹具后重跑生成器，`--check` 用来判定产物是否过期。批 2 / 批 3 / 批 4 的形状源是 `fixtures/src/batch<N>/<group>.json` 里的 SVG，经 `compile-symbol-sources.mjs --batch N` 编译、`merge-symbol-batch.mjs --batch N` 合并（按 `batch<N>-plan.json` 顺序，顺序即资产 id），**合并产物同样不得手改**。

种子身份与幂等口径：资产 id 为 `681511170000000001 + 2i`、历史 id 为 `+1`（`i` 是夹具顺序，改顺序等于改身份）；同 `code` 已有有效图元时跳过，既不覆盖内容也不补写历史；资产内容与 CREATE 历史快照共用同一份 JSON 原文，`digest` 是该原文 UTF-8 字节的 SHA-256 前 16 位。资产 id 与历史 id 成对分配，重复执行不新增行、不撞主键。

图元读写口径：**读对所有登录用户开放**（`state()` / `ensureDefaultApis()` / `exportBundle()` 不再按权限裁剪 SYMBOL），因为图纸按 `code` 引用它们，查看者读不到就等于画面画不出来。**写仍要权限**：`scada:symbol:access`、`scada:engineering:access` 或 `*:*`。全局目录上限 1000 条（内置 578 + 项目图元余量 422）。

内置图元**只读**：`code` 不带 `custom_` 前缀的那些由迁移交付，可查看、引用、复制，但 `saveResource` / `deleteResource` / `restoreResource` 一律走 `requireWritableSymbolCode()` 拦下（「内置图库图元只读，请复制为项目图元后再修改」）。`SYMBOL` 的 `code` 允许短横线（`[A-Za-z_][A-Za-z0-9_-]{0,79}`），与其它资产的 `[A-Za-z_][A-Za-z0-9_]{0,79}` 不同。画面引用校验只对 `custom_*` 硬失败：插件图元（`fbd-*` / `button-*` / `page-*`）由前端插件注册表提供，库里本来没有行。

发布快照与工程包是两条不同的口径：

- **发布快照携带内置图元**。`pageAssets()` 按图纸引用把 SYMBOL 打进 payload；早期版本的内置图元写在前端代码里，已发布页因此不含它们，`ScadaPageStore` 读取时用 `enrichRelease()` 按引用从库里补，**不改写已存 payload**（发布是不可变追溯链，改写历史等于让「回滚到第 N 版」失效）。回滚产生的是新版本，补齐后的图元随新快照一起落库。补齐后超过 16 MiB 直接报错，不静默截断。
- **工程包不携带也不接受内置图元**。`exportBundle()` 过滤掉非 `custom_` 的 SYMBOL（否则每次导出白复制 520 KB 几何，导入另一台机器还会撞只读拦截）；`planBundle()` 对包内出现的内置图元返回 `canImport=false` 并逐条报冲突，`importBundle()` 直接抛 `ValidationException`——两条路径结论必须一致，不能预览说不能导入而提交却静默跳过。

全局图元的读取、写入与管理权限统一为 `scada:symbol:access`、`scada:engineering:access` 或 `*:*`；共享图库菜单通过角色授权显现。独立 `/iot/scada-asset/symbols` 的 GET/PUT 返回 ScadaAsset 数组，不要求 visitTenantId；`/symbols/delete`、`/symbols/restore` 为 POST，沿用 ScadaResourceDelete/Restore；`/symbols/archived?pageNo=1&pageSize=20`、`/symbols/changes`、`/symbols/changes/{changeId}?assetId=...` 为 GET。`/symbols/bundle` 支持 GET/POST，`/symbols/bundle/preview` 支持 POST，仅接受 SYMBOL 且不接受业务布局。原工程入口继续复用同一全局图元定义。首页运行态走发布页接口，不借这个目录绕过租户上下文或页面权限。

V20261114_010000 在 PostgreSQL 与 SQLite 上为有效图元建立全局 code 唯一索引。执行前必须运行迁移文件内的确定性冲突预检，报告每条 id、tenant_id、code；重复时迁移失败并保留所有数据，不能宣称迁移完成或任意覆盖。代码读取不得按 code 静默去重。图元删除检查所有租户的引用，但错误只报告引用数量，不泄漏其它租户资产名称。图元写、业务聚合写先获得全局图元锁，再取得租户锁。

## 宿主接口资产

API 仍是租户资产。`GET /iot/scada-asset/apis/{code}` 只返回当前租户匹配 API 的 content，复用普通读取身份规则；不存在、已归档或属于其它租户都返回不存在，不能借此查询整份源码图库。`transport: 'host'` 的相对路径、params/data 模板由 `online-openapi` 公共契约校验；浏览器通过已注入的 CanvasRequest 发请求，在调用时读取当前身份与租户。作者 iframe 只能通过 `scada.invokeApi(code, variables)` 使用已保存声明，不能提交 baseURL、token 或替换客户端配置。

前端首次读取资产库前调用 `POST /iot/scada-asset/default-apis`。该受控初始化允许普通租户成员触发，但只补当前租户缺失的内置接口声明，不覆盖、不恢复、不复活同名资产；code 与 name 的占用检查包含回收站记录。只有实际新增时才推进租户资产修订，新增后仍受单租户最多 500 个接口资产的上限约束。四个内置接口资产为：

- `scada_page_read`：`GET /iot/scada-asset/pages/{{code}}`，读取发布页。
- `scada_page_history`：`GET /iot/scada-asset/pages/{{code}}/history`，读取发布历史摘要。
- `scada_page_publish`：`POST /iot/scada-asset/pages`，发布当前草稿快照。
- `scada_page_rollback`：`POST /iot/scada-asset/pages/{{code}}/rollback`，以追加版本的方式回滚。

JVM 的 OnlineOpenApiCaller 拒绝 host 传输；原 external/缺省 HTTP 资产仍用既有后端网关。宿主目标端点继续复核业务权限，接口声明可读不等于操作被授权。前端身份版本变化必须销毁旧沙箱私有状态并拒绝在途请求；普通读数更新不重建组件。对应存储用例为 `HostApiAssetStoreTest.kt`，协议用例在 `spi-online-openapi/HostApiContentTest.kt`。完整进度与未验收项只记录在 code-in-database 活动规格。

文件下载声明使用 `transport: 'host', method: 'GET', responseType: 'blob'`。`responseType` 缺省为 JSON，显式值仅接受 `json` 或 `blob`；外部接口不接受该字段，blob 不能搭配其它 HTTP 方法。服务端只持久化、校验声明，文件请求仍由浏览器的当前租户客户端执行。不要把 Blob 序列化为 JSON 或通过放宽作者 iframe 权限实现下载；浏览器下载桥及迁移覆盖仍须独立验收。

文件上传声明使用 `transport: 'host', method: 'POST', requestType: 'multipart'`，可保存 params 模板，不允许 data 模板或 blob 响应。`requestType` 缺省为 JSON，显式值仅接受 json/multipart，外部接口不接受该字段。作者通过 `scada.uploadApi(code, formData, variables)` 传有序表单字段，宿主保留文件和多值字段并在当前身份下执行；不要把 FormData JSON 化或把任意动态 URL 当成已授权接口。协议及声明重开/租户隔离测试在 HostApiContentTest/HostApiAssetStoreTest，实际文件传输仍由浏览器验证。
