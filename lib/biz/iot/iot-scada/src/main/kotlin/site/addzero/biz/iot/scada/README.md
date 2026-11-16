# 租户组态资产

## 画面运行态动作

`POST /iot/scada-asset/actions` 是画面事件的 JVM 执行边界，接受
`WRITE_DEVICE`、`SET_VARIABLE`、`RUN_FLOW`、`RUN_SCRIPT` 与 `HTTP_REQUEST`。调用者必须在当前租户上下文内并具有
`scada:engineering:access`（或全局）权限；设备写入还会校验设备装配属于当前租户，内部变量写入走资产修订事务。
`HTTP_REQUEST` 分两种：带 `apiKey` 时按已保存的接口资产（方法/URL/头/体）发送，否则固定发送 JSON POST。
两种都走 `OnlineOpenApiGateway`（`studio/lib/common/online-openapi`）实施网络策略；`iot-platform` 默认拒绝全部地址，
只允许本站 origin 与 `app.onlineOpenApi.allowedOrigins`（环境变量 `ONLINE_OPENAPI_ALLOWED_ORIGINS`）中逗号分隔的精确 HTTP(S) origin，
禁止重定向，请求和响应体上限均为 64 KiB。`OPEN_SCREEN`、`SHOW_MESSAGE`、`SHOW_DIALOG` 与 `DELAY` 是宿主 UI 行为，不经后端执行。`RUN_SCRIPT` 从当前租户已保存脚本资产读取源码，并复用受限解释器；脚本不接受客户端源码或任意代码。画面事件引用的流程、脚本和目标画面在保存时校验租户内存在，并参与依赖保护与删除阻止。

`POST /iot/scada-asset/flows/{code}/run` 与画面 `RUN_FLOW` 动作共用 `ScadaFlowService.run`。服务入口在读取流程与创建设备连接之前校验租户上下文和工程权限；直接调用流程接口不能绕过画面动作的授权边界。缺少工程权限时沿用平台授权异常响应，任何节点均不会执行。

`ScadaAssetStore` 保存画面、变量与函数，隔离身份只取 `visitTenantId`（缺失直接拒绝，不做跨租户推断），写权限由平台工程权限校验。每项资产有稳定 ID、不可修改的代码、可修改的名称和修订；画面内容保存与导航布局在同一事务提交，直接绑定的设备必须属于当前租户。并发修改返回 409，调用方必须保留草稿并让用户重新加载。删除采用归档，并拒绝删除仍被画面或计算引用的变量、函数；大屏 `SCREEN_REF` 使用画面代码，保存时画面必须存在，被大屏引用的画面不能在集合保存时删除。

重复提交内容与布局均未变化的资产是幂等操作：仍校验权限、修订和引用，但不增加租户资产修订、不生成变更记录，也不撤销后台运行租约。

画面、变量、函数、脚本与流程归档后可按类型在租户回收站分页查看（`GET /iot/scada-asset/archived`）；`POST /iot/scada-asset/restore-resource` 带原资产 ID 与预期修订恢复，不分配新身份。恢复前重新校验当前租户上下文、容量、标识占用、设备归属和依赖；成功后图节点与租户资产重新生效，资产与租户修订递增，审计以 `UPDATE` 记录。恢复画面还会补回导航视图和菜单项，保留当前启动画面；恢复流程还会复核设备节点与脚本依赖。旧引用或设备已失效时拒绝恢复，不部分写入。工作台的变量或函数页可打开租户回收站，切换到画面后恢复，随后跳转至该画面；脚本和流程编辑器各自可归档当前资产并从回收站恢复。

`iotScadaAsset` 的字段和关联由 PostgreSQL 元数据生成；本目录手写部分只处理聚合事务、授权、输入约束与 HTTP 传输。`iot_scada_state` 的修订用于组态配置并发保护，不承载第二套隔离身份。

浏览器和桌面共用 `desktop/project-assets.cjs`。历史桌面 `drawing.json` 在首次读取时迁入数据库，原文件保留；已有数据库状态后不会回退读取或写入原文件。资产导入只走聚合端点：由服务端分配目标身份并重建画面引用，不允许直接沿用其他租户的变量 ID。

变量支持内部保存值、现有设备采样、接口取值与计算表达式。接口变量（`source: 'API'`）用 `api` 指向接口资产、`path` 取响应字段（`$` 为整个响应体，支持 `a.b` 与 `[0]` 下标）、`maxAgeMillis` 判新鲜度；`ScadaApiVariableSampler` 在后台运行与草稿试算里按需预取，求值器只消费 `{value, sampledAt, error}` 快照，质量与过期判据和设备点位同一套。宿主接口与带调用逻辑的接口只能在浏览器执行，JVM 侧明确返回 BAD 而不是退回常量。函数保存在同一租户，可被多个计算变量调用。共享受限解释器位于 `studio/lib/biz/scada/src/main/resources/scada-runtime`，UI 仅重导出，浏览器网关与桌面工作线程复用它校验保存内容。租户显式启用后由 Kotlin 后台 `ScadaVariableRuntime` 按周期调用同一解释器，关闭页面后继续计算，宿主重启恢复配置；读取最新值不会触发计算。运行时不使用浏览器 JWT，不写入真实设备。

在仓库根执行 `./kotlin test -m iot`。PostgreSQL 集成测试需要 `IOT_TEST_JDBC_URL`、`IOT_TEST_DB_USER`、`IOT_TEST_DB_PASSWORD`，并创建独立 schema；禁止指向生产。业务迁移先在原库备份恢复的克隆库通过 Flyway 验证。前端、业务桥和 Mac 桌面冒烟均使用唯一应用壳。

`GET/PUT /iot/scada-asset/runtime` 查询或配置租户后台运行，写入携带 `expectedRevision`。默认关闭；周期 1 秒至 1 小时。每次取得 15 秒数据库租约，计算在事务外运行，提交必须同时匹配租户/配置修订/租约且配置未删除。配置修改或停用撤销在途租约，多实例不会重复提交。最新值按当前配置修订读取；停用、等待和过期时不返回旧值冒充正常。计算异常以 BAD 保存，错误会传播给依赖变量。

`GET /iot/scada-asset/history` 接受 assetId、from/to 毫秒、pageNo/pageSize，范围最多 31 天、每页最多 100 条。历史按稳定变量 ID 保留配置修订、采样时间、记录时间、值、质量、错误，改名不丢历史；删除变量仍可通过其 ID 读取归档历史。启用历史时每轮写入；按租户设置保留 1 至 365 天（默认 30），停用不清理。翻页需固定 to。所有读取复用租户隔离，启停复用工程权限。

宿主通过 AppStarter 运行调度；同一 JVM 适配 PostgreSQL 和单连接 SQLite。没有创建第二套运行壳。Node 22+ 由宿主 `SCADA_NODE_EXECUTABLE` 配置，脚本随共享库 JAR 发布。测试覆盖没有页面请求的连续采样、函数计算、质量和历史、配置冲突、停用、过期租约和 PostgreSQL 多连接争抢。

`GET /iot/scada-asset/bundle` 导出组态工程包（画面、变量、函数与大屏一次导出，含导航布局），引用写成位号/函数**标识**而不是内部身份，因此包与租户、主键无关，可离线保存、交付或迁移。`POST /iot/scada-asset/bundle?overwrite=` 导入：按标识把引用还原成当前租户的身份，整包校验通过才写入（任一资产不合法或引用缺失即整包拒绝、不落库）；已存在同标识资产默认跳过、不覆盖现网配置，显式 `overwrite=true` 才更新，同标识不同类型直接拒绝。导入的画面会补进导航布局，重复导入幂等。`ScadaBundleTest` 覆盖导出后同租户重导跳过、跨租户按标识重建绑定、缺位号/类型不一致/非法包/缺权限的整包拒绝与显式覆盖。

所有写入路径（单项保存、画面集合、变量/函数点表、工程包导入）在提交前执行一次**引用完整性守卫**：悬空引用与循环依赖整批拒绝，不写库、不增加租户资产修订。判定走共享解释器的 `analyze` 动作（与运行期同一份实现），解释器不可用时退化为纯 Kotlin 的确定性循环检测（忽略字符串字面量与注释）；守卫只拦本次写入引入的违规，租户里既有的无关脏数据不阻断当前操作。

`POST /iot/scada-asset/bundle/preview?overwrite=` 给出**导入前差异计划**：逐项回报动作（`CREATE`/`UPDATE`/`SKIP`/`CONFLICT`）与原因，并给出 `creates/updates/skipped/conflicts` 汇总与 `canImport`。计划只读——不写库、不增加租户资产修订，`canImport` 为 false 时提交也会被拒绝，因此界面与后端不会出现「预览通过而提交失败」的分歧。冲突逐项收集而不是抛第一个异常（内容非法、设备越权、引用完整性不通过都以冲突形式回报），界面才能一次看清全部问题；全部跳过是合法结果（重复导入是幂等的无操作）。`ScadaBundleTest` 覆盖空目标全新建、重复导入全跳过且与提交结果一致、显式覆盖改为更新、类型不一致与引用缺失报冲突且不提交。

脚本可以被**流程的 SCRIPT 节点调用**（`config.scriptCode` + 可选 `config.output`）：节点把当前流程变量、租户资产和设备最新采样交给共享解释器的 `script` 动作执行，`__result` 作为结果回写为流程输出。流程保存前校验脚本资产存在；被流程引用的脚本不可删除。脚本读取的外部标识仍按**租户资产**校验：引用的位号必须真实存在；解释器会计算所需的内部、计算或设备位号及函数依赖，流程显式传入的同名值优先。设备读数质量不佳时执行失败，不补零。

脚本也是一种租户资产（`kind=SCRIPT`）：内容为 `source`（整段脚本）与可选 `description`，可保存、可版本化、可随工程包导出导入。脚本可由流程 SCRIPT 节点或画面 `RUN_SCRIPT` 动作调用；画面动作先按当前租户权限读取脚本资产，并通过既有 `ScadaFlowService` 执行入口复用共享受限解释器。脚本的**语法与引用**由共享解释器判定——`scriptReferences` 按同一份语法取非局部的位号/函数引用（赋值目标、`dim`、`for` 变量、标签、内置常量都算局部，字符串不算），因此脚本里的悬空引用与语法错误在保存前就被拒绝，不会等到运行期。

`GET /iot/scada-asset/changes?assetId=&pageNo=&pageSize=` 返回**资产变更历史**：每次写入追加一条记录（谁、何时、哪个资产、动作 CREATE/UPDATE/DELETE、第几版）。历史只追加、与资产写入同事务：内容与名称都没变化时不写库也不产生记录，删除（归档）同样留痕；`assetId` 为空查整个租户，分页每页最多 100 条，按时间倒序并按 `tenant_id` 隔离。

新变更记录额外保存完整内容快照；列表只返回 `restorable` 标记，不返回原文。`GET /iot/scada-asset/changes/{changeId}?assetId=` 按租户和资产身份读取指定版本。变量与函数页面恢复旧版时使用当前资产修订调用正常保存路径，重新校验设备归属、引用和权限，并生成新修订与审计记录；旧迁移产生的无快照记录明确不可恢复，不能从摘要臆造内容。

`GET /iot/fault-alarm/report/target?metricCode=` 把 SCADA 位号告警**反查到引用它的画面图元**（`AlarmTargetLocator`）：返回画面标识、画面名称、图元标识与图元标签，按画面与图元排序保证结果稳定；一个位号被多个画面多个图元引用时全部返回，未绑定任何图元的位号返回空列表而不是报错。定位是**只读**的：不写库、不增加租户资产修订。

点表请求可带 `deleteMissing`（变量与函数共用）：默认关闭，点表中缺失的现有资产保持不动；显式打开后，缺失且**没有被画面、函数、大屏或同一次导入中保留的行引用**的资产进入计划的 `DELETE` 行并在提交时归档。仍被引用的资产不会进入删除计划，而是给出「仍被引用，未列入删除」的原因，计划因此 `canSave=false` —— 点表不会静默级联删除；提交时删除与新增/修改在同一事务内完成，未变化的行仍不写库。

`GET/POST/PUT /iot/scada-asset/function-table` 提供函数点表：`GET` 导出当前函数（列顺序固定：标识、名称、参数、返回类型、函数体、参数类型），`POST` 只读预览计划，`PUT` 携带 `expectedRevision` 整批提交。参数用逗号分隔的标识符，返回类型留空按 number 处理；参数类型列可选，写成 `参数:类型`（逗号分隔），声明后调用方必须传对应类型、不符合直接失败且不做隐式转换，留空表示不检查，旧函数定义与调用行为不变（校验、变量点表与共享解释器共用同一份契约）。函数体必须单行（多行函数体导出时明确拒绝而不是静默改写），逐行校验与单项保存共用 `validateResource`；提交在同一事务内重新解析并校验，任一行不通过都不落库，容量与变量共用「每租户 1000 个变量与函数」。变量表与函数表共用 `ScadaTableSupport.kt` 的切行、切列、转义与整体限制，只有字段语义各自实现。

变量可以在 `content.alarm` 里声明告警限：`lolo`/`lo`/`hi`/`hihi` 为低低限、低限、高限、高高限，`level` 取 WARN/ALARM/CRITICAL，`deadband` 为告警死区。只对数值变量有效；顺序必须满足低低限 ≤ 低限 ≤ 高限 ≤ 高高限，限值必须落在量程内。运行期在提交读数时判定告警状态（HIHI/HI/LO/LOLO/NORMAL）并随最新值持久化到 `iot_scada_variable_latest.alarm/alarm_limit/alarm_level`；已告警的位号要回到死区内才复位，避免在限值附近抖动，质量异常或非数值不产生告警。告警记录写入既有 `iot_fault_alarm` 表（与规则引擎同一张表、同一套查询）：产生时插入 ACTIVE，同一次持续告警内的等级变化就地更新同一条记录，恢复时补 recover_time 并置 RECOVERED，状态未变不写库；`trigger_source='SCADA_ALARM'`、`alarm_type='SCADA_VARIABLE'` 便于与规则引擎产生的告警区分，告警中心按既有字段查询。

变量可以在 `content.engineering` 里声明位号工程属性：`description`（说明，≤200 字）、`unit`（单位，≤24 字）、`decimals`（0 至 6 的小数位）、`rangeMin`/`rangeMax`（量程上下限，只对数值变量有效，上限不得小于下限，内部数值变量初值必须落在量程内）、`scale`/`offset`（采集换算，工程量 = 系数 × 原始值 + 偏移，只对数值型设备变量与接口变量开放，系数不能为 0，系数 1 与偏移 0 和未配置等价）。未声明时不影响任何既有行为；画面绑定位号时由工作台把单位与小数位作为默认值带出，画面内仍可逐节点覆盖。换算在共享解释器的采集侧做一次，画面、大屏、趋势、归档、告警与试算消费的都是换算后的工程量；直接设备绑定（画面图元跳过变量直接绑点位）不参与换算。工程属性与归档组态一样随点表维护，点表末尾依次是单位、小数位、量程下限、量程上限、说明，空列不写入内容，显式写出的默认与省略等价。

变量可以在 `content.history` 里单独声明归档组态：`enabled` 关闭后该位号只更新最新值、不写历史库；`deadband` 只对数值变量有效，变化未超过死区且质量与错误未变时跳过归档；`intervalSeconds`（1 至 86400 整数秒）限制该位号的归档频率，周期内重复采样不写历史，两者同时配置时都生效；`retentionDays`（1 至 3650 天）把该位号的保留时长从租户默认改成自己的天数，租户默认清理会跳过这些位号，避免覆盖位号刚写的历史被默认策略删除。质量或错误变化一律立即归档。未声明时保持每次采样都归档并沿用租户保留的旧行为，周期与死区比较只取该位号最近一条历史（走 `(asset_id, recorded_at, id)` 索引），不影响最新值与其他位号的租约。校验与点表写入共用 `ScadaVariableHistory.kt` 的规则，点表末尾是归档组态（归档、死区、归档周期、保留天数）、工程属性（单位、小数位、量程下限、量程上限、说明）、告警限（低低限、低限、高限、高高限、告警等级）、换算（换算系数、换算偏移）与接口取值（接口、取值路径），与变量表单字段一一对应；来源列可选内部、设备、计算、接口（`INTERNAL`/`DEVICE`/`EXPRESSION`/`API` 及同义中文写法）。

`GET/POST/PUT /iot/scada-asset/variable-table` 维护租户变量点表：`GET` 导出当前变量（列顺序固定，导出文本可直接再次导入），`POST` 只读预览计划，`PUT` 携带 `expectedRevision` 整批提交。文本接受制表符与逗号，单元格支持双引号包裹与转义，类型与来源接受中英文别名，`#` 与 `//` 开头是注释，首行同名表头会被跳过。解析、校验与导出是 `ScadaVariableTable.kt` 的纯函数，与单项保存共用 `validateResource`；提交在同一事务内重新解析并校验，任一行不通过都不落库、不增加租户资产修订，容量与设备归属规则和单项保存一致。含换行的文本值无法表示为一行，导出时明确拒绝而不是静默改写。`ScadaVariableTableTest` 与 `ScadaVariableTableStoreTest` 覆盖别名、引号、注释、行号问题、重复与重名、设备归属、租户隔离、修订冲突、容量上限和导入导出一致性。

`POST /iot/scada-asset/preview` 接受 `{ resource: ScadaResourceSave, arguments: [] }`，返回 `tenantRevision/evaluatedAt/result`；result 含值、质量、采样时间、错误与依赖变量读数。试算需要租户上下文和工程权限，已存资产按 `expectedRevision` 检查，依赖取本次读取的已保存版本。试算不要求开启后台运行、不初始化组态状态、不写资产、租约、最新值或历史，不写设备。`ScadaAssetPreview` 复用 TelemetryQueries 的数据库采样和有界 Node 解释器，最多并发两次。权限/身份错误沿用 403/404/409，语法、参数数量或运行错误显示为 BAD，不补零。`ScadaAssetPreviewTest` 与真实 Controller 测试覆盖停用、新建草稿、资产冲突、租户隔离、真实遥测质量和持久状态不变。



### 图纸发布页面与首页

首页正式入口为 `studio/packages/biz/scada-runtime/src/views/scada/home/index.vue`：菜单组件名是 `ApplicationHome`，路径为 `/home`，权限为 `scada:page:home_overview:view`。页面通过 `GET /iot/scada-asset/pages/home_overview` 读取已发布快照，不直接读取图元目录。读取要求明确的 `visitTenantId`；当前租户有 `home_overview` 发布版本时优先使用，否则回退 `tenant_id=0` 的应用默认版本。历史查询与发布、回滚管理入口都要求 `scada:engineering:access` 或 `*:*`；发布和回滚会追加版本。其它页面仍严格按租户隔离。

运行态跨图纸入口 `OPEN_SCREEN` 先调用 `GET /iot/scada-asset/pages/resolve?screen=…`，只返回 `{status,target}` 摘要，不携带发布快照的 `assets`。`RESOLVED` 仅在每页当前有效发布版本命中且当前用户可读时出现；不存在、未发布和未授权统一为 `UNAVAILABLE`，多个页面指向同一图纸为 `AMBIGUOUS`。宿主前端还必须找到已注册且 `meta.pageComponent` 相同的真实菜单路由才跳转，不能按固定 `/scada/published/<code>` 拼接。缺 `screen` 或超过 160 字符返回业务 400；解析失败不卸载运行器、不停止轮询。

### 全局图元

图元目录使用 `GET/PUT /iot/scada-asset/symbols`，返回 `ScadaAsset[]`，无须当前租户。读取、写入与管理权限统一为 `scada:symbol:access`、`scada:engineering:access` 或 `*:*`。图元统一以 `tenant_id=0` 跨租户共享，共享图库菜单是否出现由角色授权决定。历史、回收站、恢复及图元包使用 `/symbols/changes`、`/symbols/archived`、`/symbols/restore`、`/symbols/bundle`，具体请求见模块 AGENTS.md。变量、画面和执行接口仍沿用原租户与业务权限。

保存走同一条 `PUT`，返回的仍是**整份图元目录**：前端 `mergeGlobalSymbols` 是整体替换语义（`assets.filter(kind!=='SYMBOL') + 响应`），改成只回传本次图元会静默丢掉其它图元。因此保存路径自己必须省开销：复用事务内已读到的快照、不回表重读；快照校验只做一次；引用守卫对纯图元写入直接放行。`composition.definitions` 内联子图元快照，单个复合图元可达数 MB、整库十几 MB，所以 nginx 模板对 `API_PREFIX/` 开了 gzip（`gzip_proxied any`），未压缩时一次保存要多传 7 MB 以上。

迁移前运行 `V20261114_010000__global_symbols.sql` 中的冲突预检；同 code 旧图元完整保留并阻止唯一索引迁移，不自动重命名或覆盖。先解决冲突才能上线，不得跳过失败迁移。

### 默认页面接口资产

前端首次读取资产库前调用 `POST /iot/scada-asset/default-apis`。该受控初始化允许普通租户成员触发，但只补当前租户缺失的内置接口声明，不覆盖、不恢复、不复活同名资产；code 或 name 任一被占用（包括回收站记录）时跳过对应项。只有实际新增才推进租户修订，并继续受单租户最多 500 个接口资产的上限约束。四个内置接口资产为：

- `scada_page_read`：`GET /iot/scada-asset/pages/{{code}}`，读取发布页。
- `scada_page_history`：`GET /iot/scada-asset/pages/{{code}}/history`，读取发布历史摘要。
- `scada_page_publish`：`POST /iot/scada-asset/pages`，发布当前草稿快照。
- `scada_page_rollback`：`POST /iot/scada-asset/pages/{{code}}/rollback`，以追加版本的方式回滚。
