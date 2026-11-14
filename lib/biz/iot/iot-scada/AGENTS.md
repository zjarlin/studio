# iot-scada 使用指南

## 职责和入口

本模块只负责 scada，实现位于 `src/main/kotlin/site/addzero/biz/iot/scada`。包内 README 与 Controller/Service 是真实 API 入口。宿主在 module.yaml 声明 `//studio/lib/biz/iot/iot-scada` 即可消费；沿用宿主的 Koin 和 Controller 注册机制，不另建 JVM 入口。

## 依赖与配置

实体、DTO、Service 接口来自 `../iot-contracts`（手写源码）；功能依赖见本模块 module.yaml。协议能力复用相邻 device-runtime、protocol-reader，禁止反向依赖父聚合模块。契约源码为手写 Kotlin（`../iot-contracts` 的 `src/main/kotlin`），Studio 代码生成器已移除，不再有 `codeStudioSync` 或脚手架登记。

数据库、租户上下文和调度生命周期由宿主提供，默认配置仍在 backend 的 YAML。异常沿用领域和传输层处理；UNKNOWN 设备执行结果不得自动重试。数据库测试只能使用隔离测试库。

## 验证

在 iot-platform 根目录执行 `./studio/kotlin test -m iot-scada`；独立 Studio 仓库使用 `./kotlin test -m iot-scada`。跨域集成验证另执行 `./studio/kotlin test -m iot-tests`。测试辅助库 iot-test-support 只作 test-dependency。

图元 HTML、SVG、模板、Vue 原始源码、路径及取值脚本不设字符或行数上限，保存仍受单条资产 4 MiB 总字节边界约束。完整内联 `<script>` 可存储，仅由前端隔离 iframe 执行；外链脚本、事件属性与嵌套执行容器仍拒绝。`html.vueSource` 保留 Vue SFC 原文，`html.source` 为宿主编译产物。`html.script` 是独立的取值脚本字段，不等于源码内联 JavaScript。

## 图元多文件源码包

`content.html.sourcePackage` 可选；出现时必须为 `{version:1, entry, dependencies, files:[{path,content}], npmDependencies?}`，包与文件拒绝未知键和无效类型。入口必须指向包内 `.vue` 文件；宿主运行时 `dependencies` 仅允许不重复的 `vue`、`echarts`，且必须包含 `vue`。额外 npm 包通过 `npmDependencies` 声明包根名到精确语义版本的映射（最多 32 项），允许作用域包，不允许范围、URL 或覆盖 Vue/ECharts 单例。路径最多 240 个 ASCII 字符，由非空的字母/数字/下划线/点/短横线段组成，禁止绝对路径、`.`/`..`、反斜杠、重复路径。支持扩展名以 `ScadaSymbolSourcePackage.kt` 与前端契约为准；声明文件也保留在源码包中。

源码包最多 128 文件，每文件 UTF-8 不超过 128 KiB，总源码不超过 768 KiB；这是源码包专用边界，既有 `html.source`、`html.vueSource` 的规则不变，整条资产仍受 4 MiB 总边界保护。`html.source` 仍必须提供编译 HTML，源码包与编译产物同时落库，原文不得丢弃或改写。服务端不执行或编译源码；运行时继续由前端既有 sandbox 渲染编译产物，不能因声明依赖放宽外链脚本校验。

校验入口为 `ScadaSymbolSourcePackage.kt`，与 `packages/common/canvas-kernel/src/template/source-package.mjs` 契约保持一致；真实持久化测试在 `ScadaAssetStoreTest.kt`，覆盖连接重开、全局图元角色授权、业务租户隔离、乐观锁、非法保存回滚与 UTF-8 字节边界。`ScadaSymbolNpmTest.kt` 验证依赖声明；`SCADA_SOURCE_ARTIFACTS=/absolute/import-bundle.json` 可启用 `ScadaSourceArtifactImportTest`，让真实编译产物经过 Controller、隔离 SQLite、重开与跨租户读取验证。该测试不代表所有资产已完成浏览器交互验收。 数百 MiB 整包使用显式 `TestApplication` 和五分钟 `withTimeout`，在 `finally` 中停止宿主；不要恢复为默认一分钟的 `testApplication` 包装器，也不要用通用协程 JVM 属性猜测覆盖其超时。

## 复合图元与实例快照

`ScadaCompositionValidation.kt` 校验结构化 `composition = {version:1, scene, definitions}`，画面节点可用 `symbolSnapshot` 固定完整定义。组合与其它渲染源互斥，局部节点只引用本层 definitions，不再内嵌 symbolSnapshot。当前仅支持静态组合；运行绑定、事件、状态接口与 FBD 控制节点必须拒绝，不能静默忽略。

保存复用 `ScadaAssetStore` 的事务。custom_ 依赖必须带 `assetVersion: {id, revision}`，id 先转正 Long，再在全局图元目录核验当前或历史版本的完整内容；不能仅相信客户端身份，也不能使用没有 content_snapshot 的历史行。根图元保存不得携带自身 assetVersion。循环沿祖先 code 路径检测；重复分支按实际实例计数，深度上限 8、展开对象上限 500、完整快照上限 4 MiB。

前端契约与完整未完成范围见 [复合图元规格](../../../../docs/features/everything-is-symbol/README.md)。验证复用本模块命令，相关用例在 `ScadaCompositionValidationTest.kt` 与 `ScadaAssetStoreTest.kt`；浏览器切片不能代替存储或 PostgreSQL 验收。

## 图纸发布页面

`ScadaPageStore` 提供 `publish` / `read` / `history` / `rollback`，传输复用 `IotScadaAssetController` 的 `/iot/scada-asset/pages`。发布输入携带 `expectedStateRevision`（草稿）和 `expectedRevision`（页面，首次为 `"0"`）；回滚追加版本，不修改历史和草稿。消费宿主必须加载模块资源中的 PostgreSQL / SQLite 发布表迁移。

页面授权键为 `scada:page:<code>:view`，工程权限可管理发布；设备/接口/业务动作沿用原权限，页面读取权限不能绕过它们。生命周期及未验收边界见 [活动规格](../../../../docs/features/published-drawing-pages/README.md)。验证继续使用本模块测试命令，新增 `ScadaPageStoreTest`、真实 Controller 端点用例及 PostgreSQL 契约用例。

## 全局图元目录

SYMBOL 是所有租户共享的定义资产；SCREEN、VARIABLE、FUNCTION、API 等业务资产仍按 tenant_id 隔离。复用 ScadaAssetStore 与原资产/历史表，不另建资产系统。旧图元保留原 tenant_id 作来源审计，新图元以 0 标记全局来源；固定 id、revision、历史与快照内容不得改写。

`scada:symbol:access` 是可分配给角色的菜单能力，服务端读取和写入都验证此能力；兼容 `scada:engineering:access` 与 `*:*`。独立 `/iot/scada-asset/symbols` 的 GET/PUT 返回 ScadaAsset 数组，不要求 visitTenantId。`/symbols/delete`、`/symbols/restore` 为 POST，沿用 ScadaResourceDelete/Restore；`/symbols/archived?pageNo=1&pageSize=20`、`/symbols/changes`、`/symbols/changes/{changeId}?assetId=...` 为 GET。`/symbols/bundle` 支持 GET/POST，`/symbols/bundle/preview` 支持 POST，仅接受 SYMBOL 且不接受业务布局。原工程入口继续复用同一全局图元定义。

V20261114_010000 在 PostgreSQL 与 SQLite 上为有效图元建立全局 code 唯一索引。执行前必须运行迁移文件内的确定性冲突预检，报告每条 id、tenant_id、code；重复时迁移失败并保留所有数据，不能宣称迁移完成或任意覆盖。代码读取不得按 code 静默去重。图元删除检查所有租户的引用，但错误只报告引用数量，不泄漏其它租户资产名称。图元写、业务聚合写先获得全局图元锁，再取得租户锁。

## 宿主接口资产

API 仍是租户资产。`GET /iot/scada-asset/apis/{code}` 只返回当前租户匹配 API 的 content，复用普通读取身份规则；不存在、已归档或属于其它租户都返回不存在，不能借此查询整份源码图库。`transport: 'host'` 的相对路径、params/data 模板由 `online-openapi` 公共契约校验；浏览器通过已注入的 CanvasRequest 发请求，在调用时读取当前身份与租户。作者 iframe 只能通过 `scada.invokeApi(code, variables)` 使用已保存声明，不能提交 baseURL、token 或替换客户端配置。

JVM 的 OnlineOpenApiCaller 拒绝 host 传输；原 external/缺省 HTTP 资产仍用既有后端网关。宿主目标端点继续复核业务权限，接口声明可读不等于操作被授权。前端身份版本变化必须销毁旧沙箱私有状态并拒绝在途请求；普通读数更新不重建组件。对应存储用例为 `HostApiAssetStoreTest.kt`，协议用例在 `spi-online-openapi/HostApiContentTest.kt`。完整进度与未验收项只记录在 code-in-database 活动规格。

文件下载声明使用 `transport: 'host', method: 'GET', responseType: 'blob'`。`responseType` 缺省为 JSON，显式值仅接受 `json` 或 `blob`；外部接口不接受该字段，blob 不能搭配其它 HTTP 方法。服务端只持久化、校验声明，文件请求仍由浏览器的当前租户客户端执行。不要把 Blob 序列化为 JSON 或通过放宽作者 iframe 权限实现下载；浏览器下载桥及迁移覆盖仍须独立验收。

文件上传声明使用 `transport: 'host', method: 'POST', requestType: 'multipart'`，可保存 params 模板，不允许 data 模板或 blob 响应。`requestType` 缺省为 JSON，显式值仅接受 json/multipart，外部接口不接受该字段。作者通过 `scada.uploadApi(code, formData, variables)` 传有序表单字段，宿主保留文件和多值字段并在当前身份下执行；不要把 FormData JSON 化或把任意动态 URL 当成已授权接口。协议及声明重开/租户隔离测试在 HostApiContentTest/HostApiAssetStoreTest，实际文件传输仍由浏览器验证。
