# 项目组态资产

## 画面运行态动作

`POST /iot/scada-asset/actions?projectId=...` 是画面事件的 JVM 执行边界，接受
`WRITE_DEVICE`、`SET_VARIABLE`、`RUN_FLOW`、`RUN_SCRIPT` 与 `HTTP_REQUEST`。调用者必须是当前项目成员并具有
`scada:engineering:access`（或全局）权限；设备写入还会校验设备装配属于当前项目，内部变量写入走资产修订事务。
`HTTP_REQUEST` 分两种：带 `apiKey` 时按已保存的接口资产（方法/URL/头/体）发送，否则固定发送 JSON POST。
两种都走 `OnlineOpenApiGateway`（`studio/lib/common/online-openapi`）实施网络策略；`iot-platform` 默认拒绝全部地址，
只允许本站 origin 与 `app.onlineOpenApi.allowedOrigins`（环境变量 `ONLINE_OPENAPI_ALLOWED_ORIGINS`）中逗号分隔的精确 HTTP(S) origin，
禁止重定向，请求和响应体上限均为 64 KiB。`OPEN_SCREEN`、`SHOW_MESSAGE`、`SHOW_DIALOG` 与 `DELAY` 是宿主 UI 行为，不经后端执行。`RUN_SCRIPT` 从当前项目已保存脚本资产读取源码，并复用受限解释器；脚本不接受客户端源码或任意代码。画面事件引用的流程、脚本和目标画面在保存时校验项目内存在，并参与依赖保护与删除阻止。

`POST /iot/scada-asset/flows/{code}/run?projectId=...` 与画面 `RUN_FLOW` 动作共用 `ScadaFlowService.run`。服务入口在读取流程与创建设备连接之前校验项目成员、租户上下文和工程权限；直接调用流程接口不能绕过画面动作的授权边界。缺少工程权限时沿用平台授权异常响应，任何节点均不会执行。

`ScadaAssetStore` 保存画面、变量与函数，项目身份和成员权限由 `ProjectAccess` 提供。每项资产有稳定 ID、不可修改的代码、可修改的名称和修订；画面内容保存与导航布局在同一事务提交，直接绑定的设备必须属于当前项目。并发修改返回 409，调用方必须保留草稿并让用户重新加载。删除采用归档，并拒绝删除仍被画面或计算引用的变量、函数；大屏 `SCREEN_REF` 使用画面代码，保存时画面必须存在，被大屏引用的画面不能在集合保存时删除。

重复提交内容与布局均未变化的资产是幂等操作：仍校验权限、修订和引用，但不增加项目修订、不生成变更记录，也不撤销后台运行租约。

画面、变量、函数、脚本与流程归档后可按类型在项目回收站分页查看（`GET /iot/scada-asset/archived`）；`POST /iot/scada-asset/restore-resource` 带原资产 ID 与预期修订恢复，不分配新身份。恢复前重新校验当前项目权限、容量、标识占用、设备归属和依赖；成功后图节点与项目关系重新生效，资产与项目修订递增，审计以 `UPDATE` 记录。恢复画面还会补回导航视图和菜单项，保留当前启动画面；恢复流程还会复核设备节点与脚本依赖。旧引用或设备已失效时拒绝恢复，不部分写入。工作台的变量或函数页可打开项目回收站，切换到画面后恢复，随后跳转至该画面；脚本和流程编辑器各自可归档当前资产并从回收站恢复。

`iotScadaAsset` 的字段和关联由 PostgreSQL 元数据生成；本目录手写部分只处理聚合事务、授权、输入约束与 HTTP 传输。`iot_scada_state` 的修订用于组态配置并发保护，不是第二套项目身份。

浏览器和桌面共用 `desktop/project-assets.cjs`。历史项目 `drawing.json` 在首次读取时迁入数据库，原文件保留；已有数据库状态后不会回退读取或写入原文件。项目资产引入通过下述聚合端点分配目标身份并重建画面引用，不能直接沿用其他项目的变量 ID。

变量支持内部保存值、现有设备采样、计算表达式。函数保存在同一项目，可被多个计算变量调用。共享受限解释器位于 `studio/lib/biz/scada/src/main/resources/scada-runtime`，UI 仅重导出，浏览器网关与桌面工作线程复用它校验保存内容。项目显式启用后由 Kotlin 后台 `ScadaVariableRuntime` 按周期调用同一解释器，关闭页面后继续计算，宿主重启恢复配置；读取最新值不会触发计算。运行时不使用浏览器 JWT，不写入真实设备。

在仓库根执行 `./kotlin test -m iot`。PostgreSQL 集成测试需要 `IOT_TEST_JDBC_URL`、`IOT_TEST_DB_USER`、`IOT_TEST_DB_PASSWORD`，并创建独立 schema；禁止指向生产。业务迁移先在原库备份恢复的克隆库通过 Flyway 验证。前端、业务桥和 Mac 桌面冒烟均使用唯一应用壳。

`GET/PUT /iot/scada-asset/runtime` 查询或配置项目后台运行，写入携带 `expectedRevision`。默认关闭；周期 1 秒至 1 小时。每次取得 15 秒数据库租约，计算在事务外运行，提交必须同时匹配项目/租户/配置修订/租约且项目未删除。配置修改或停用撤销在途租约，多实例不会重复提交。最新值按当前配置修订读取；停用、等待和过期时不返回旧值冒充正常。计算异常以 BAD 保存，错误会传播给依赖变量。

`GET /iot/scada-asset/history` 接受 projectId、assetId、from/to 毫秒、pageNo/pageSize，范围最多 31 天、每页最多 100 条。历史按稳定变量 ID 保留配置修订、采样时间、记录时间、值、质量、错误，改名不丢历史；删除变量仍可通过其 ID 读取归档历史。启用历史时每轮写入；按项目设置保留 1 至 365 天（默认 30），停用不清理。翻页需固定 to。所有读取复用项目成员与租户授权，启停复用工程权限。

宿主通过 AppStarter 运行调度；同一 JVM 适配 PostgreSQL 和单连接 SQLite。没有创建第二套运行壳或用户工程。Node 22+ 由宿主 `SCADA_NODE_EXECUTABLE` 配置，脚本随共享库 JAR 发布。测试覆盖没有页面请求的连续采样、函数计算、质量和历史、配置冲突、停用、过期租约和 PostgreSQL 多连接争抢。

`GET /iot/scada-asset/bundle` 导出组态工程包（画面、变量、函数与大屏一次导出，含导航布局），引用写成位号/函数**标识**而不是内部身份，因此包与项目、租户、主键无关，可离线保存、交付或迁移。`POST /iot/scada-asset/bundle?overwrite=` 导入：按标识把引用还原成目标项目的身份，整包校验通过才写入（任一资产不合法或引用缺失即整包拒绝、不落库）；已存在同标识资产默认跳过、不覆盖现网配置，显式 `overwrite=true` 才更新，同标识不同类型直接拒绝。导入的画面会补进导航布局，重复导入幂等。`ScadaBundleTest` 覆盖导出后同项目重导跳过、跨项目按标识重建绑定、缺位号/类型不一致/非法包/缺权限的整包拒绝与显式覆盖。

所有写入路径（单项保存、画面集合、变量/函数点表、工程包导入、项目引入）在提交前执行一次**引用完整性守卫**：悬空引用与循环依赖整批拒绝，不写库、不增加项目修订。判定走共享解释器的 `analyze` 动作（与运行期同一份实现），解释器不可用时退化为纯 Kotlin 的确定性循环检测（忽略字符串字面量与注释）；守卫只拦本次写入引入的违规，项目里既有的无关脏数据不阻断当前操作。

`POST /iot/scada-asset/bundle/preview?overwrite=` 给出**导入前差异计划**：逐项回报动作（`CREATE`/`UPDATE`/`SKIP`/`CONFLICT`）与原因，并给出 `creates/updates/skipped/conflicts` 汇总与 `canImport`。计划只读——不写库、不增加项目修订，`canImport` 为 false 时提交也会被拒绝，因此界面与后端不会出现「预览通过而提交失败」的分歧。冲突逐项收集而不是抛第一个异常（内容非法、设备越权、引用完整性不通过都以冲突形式回报），界面才能一次看清全部问题；全部跳过是合法结果（重复导入是幂等的无操作）。`ScadaBundleTest` 覆盖空目标项目全新建、同项目重复导入全跳过且与提交结果一致、显式覆盖改为更新、类型不一致与引用缺失报冲突且不提交。

脚本可以被**流程的 SCRIPT 节点调用**（`config.scriptCode` + 可选 `config.output`）：节点把当前流程变量、项目资产和设备最新采样交给共享解释器的 `script` 动作执行，`__result` 作为结果回写为流程输出。流程保存前校验脚本资产存在；被流程引用的脚本不可删除。脚本读取的外部标识仍按**项目资产**校验：引用的位号必须真实存在；解释器会计算所需的内部、计算或设备位号及函数依赖，流程显式传入的同名值优先。设备读数质量不佳时执行失败，不补零。

脚本也是一种项目资产（`kind=SCRIPT`）：内容为 `source`（整段脚本）与可选 `description`，可保存、可版本化、可随工程包导出导入。脚本可由流程 SCRIPT 节点或画面 `RUN_SCRIPT` 动作调用；画面动作先按当前项目权限读取脚本资产，并通过既有 `ScadaFlowService` 执行入口复用共享受限解释器。脚本的**语法与引用**由共享解释器判定——`scriptReferences` 按同一份语法取非局部的位号/函数引用（赋值目标、`dim`、`for` 变量、标签、内置常量都算局部，字符串不算），因此脚本里的悬空引用与语法错误在保存前就被拒绝，不会等到运行期。

`GET /iot/scada-asset/changes?projectId=&assetId=&pageNo=&pageSize=` 返回**资产变更历史**：每次写入追加一条记录（谁、何时、哪个资产、动作 CREATE/UPDATE/DELETE、第几版）。历史只追加、与资产写入同事务：内容与名称都没变化时不写库也不产生记录，删除（归档）同样留痕；`assetId` 为空查整个项目，分页每页最多 100 条，按时间倒序并按项目与租户隔离。

新变更记录额外保存完整内容快照；列表只返回 `restorable` 标记，不返回原文。`GET /iot/scada-asset/changes/{changeId}?projectId=&assetId=` 按项目、租户和资产身份读取指定版本。变量与函数页面恢复旧版时使用当前资产修订调用正常保存路径，重新校验设备归属、引用和权限，并生成新修订与审计记录；旧迁移产生的无快照记录明确不可恢复，不能从摘要臆造内容。

`GET /iot/fault-alarm/report/target?projectId=&metricCode=` 把 SCADA 位号报警**反查到引用它的画面图元**（`AlarmTargetLocator`）：返回画面标识、画面名称、图元标识与图元标签，按画面与图元排序保证结果稳定；一个位号被多个画面多个图元引用时全部返回，未绑定任何图元的位号返回空列表而不是报错。定位是**只读**的：不写库、不增加项目修订。

点表请求可带 `deleteMissing`（变量与函数共用）：默认关闭，点表中缺失的现有资产保持不动；显式打开后，缺失且**没有被画面、函数、大屏或同一次导入中保留的行引用**的资产进入计划的 `DELETE` 行并在提交时归档。仍被引用的资产不会进入删除计划，而是给出「仍被引用，未列入删除」的原因，计划因此 `canSave=false` —— 点表不会静默级联删除；提交时删除与新增/修改在同一事务内完成，未变化的行仍不写库。

`GET/POST/PUT /iot/scada-asset/function-table` 提供函数点表：`GET` 导出当前函数（列顺序固定：标识、名称、参数、返回类型、函数体、参数类型），`POST` 只读预览计划，`PUT` 携带 `expectedRevision` 整批提交。参数用逗号分隔的标识符，返回类型留空按 number 处理；参数类型列可选，写成 `参数:类型`（逗号分隔），声明后调用方必须传对应类型、不符合直接失败且不做隐式转换，留空表示不检查，旧函数定义与调用行为不变（校验、变量点表与共享解释器共用同一份契约）。函数体必须单行（多行函数体导出时明确拒绝而不是静默改写），逐行校验与单项保存共用 `validateResource`；提交在同一事务内重新解析并校验，任一行不通过都不落库，容量与变量共用「每项目 1000 个变量与函数」。变量表与函数表共用 `ScadaTableSupport.kt` 的切行、切列、转义与整体限制，只有字段语义各自实现。

变量可以在 `content.alarm` 里声明报警限：`lolo`/`lo`/`hi`/`hihi` 为低低限、低限、高限、高高限，`level` 取 WARN/ALARM/CRITICAL，`deadband` 为报警死区。只对数值变量有效；顺序必须满足低低限 ≤ 低限 ≤ 高限 ≤ 高高限，限值必须落在量程内。运行期在提交读数时判定报警状态（HIHI/HI/LO/LOLO/NORMAL）并随最新值持久化到 `iot_scada_variable_latest.alarm/alarm_limit/alarm_level`；已报警的位号要回到死区内才复位，避免在限值附近抖动，质量异常或非数值不产生报警。报警记录写入既有 `iot_fault_alarm` 表（与规则引擎同一张表、同一套查询）：产生时插入 ACTIVE，同一次持续报警内的等级变化就地更新同一条记录，恢复时补 recover_time 并置 RECOVERED，状态未变不写库；`trigger_source='SCADA_ALARM'`、`alarm_type='SCADA_VARIABLE'` 便于与规则引擎产生的告警区分，告警中心按既有字段查询。

变量可以在 `content.engineering` 里声明位号工程属性：`description`（说明，≤200 字）、`unit`（单位，≤24 字）、`decimals`（0 至 6 的小数位）、`rangeMin`/`rangeMax`（量程上下限，只对数值变量有效，上限不得小于下限，内部数值变量初值必须落在量程内）、`scale`/`offset`（设备采集换算，工程量 = 系数 × 原始值 + 偏移，只对数值型设备变量开放，系数不能为 0，系数 1 与偏移 0 和未配置等价）。未声明时不影响任何既有行为；画面绑定位号时由工作台把单位与小数位作为默认值带出，画面内仍可逐节点覆盖。换算在共享解释器的采集侧做一次，画面、大屏、趋势、归档、报警与试算消费的都是换算后的工程量；直接设备绑定（画面图元跳过变量直接绑点位）不参与换算。工程属性与归档组态一样随点表维护，点表末尾依次是单位、小数位、量程下限、量程上限、说明，空列不写入内容，显式写出的默认与省略等价。

变量可以在 `content.history` 里单独声明归档组态：`enabled` 关闭后该位号只更新最新值、不写历史库；`deadband` 只对数值变量有效，变化未超过死区且质量与错误未变时跳过归档；`intervalSeconds`（1 至 86400 整数秒）限制该位号的归档频率，周期内重复采样不写历史，两者同时配置时都生效；`retentionDays`（1 至 3650 天）把该位号的保留时长从项目默认改成自己的天数，项目默认清理会跳过这些位号，避免覆盖位号刚写的历史被默认策略删除。质量或错误变化一律立即归档。未声明时保持每次采样都归档并沿用项目保留的旧行为，周期与死区比较只取该位号最近一条历史（走 `(asset_id, recorded_at, id)` 索引），不影响最新值与其他位号的租约。校验与点表写入共用 `ScadaVariableHistory.kt` 的规则，点表末尾是归档组态（归档、死区、归档周期、保留天数）、工程属性（单位、小数位、量程下限、量程上限、说明）、报警限（低低限、低限、高限、高高限、报警等级）与设备换算（换算系数、换算偏移），与变量表单字段一一对应。

`GET/POST/PUT /iot/scada-asset/variable-table` 维护项目变量点表：`GET` 导出当前变量（列顺序固定，导出文本可直接再次导入），`POST` 只读预览计划，`PUT` 携带 `expectedRevision` 整批提交。文本接受制表符与逗号，单元格支持双引号包裹与转义，类型与来源接受中英文别名，`#` 与 `//` 开头是注释，首行同名表头会被跳过。解析、校验与导出是 `ScadaVariableTable.kt` 的纯函数，与单项保存共用 `validateResource`；提交在同一事务内重新解析并校验，任一行不通过都不落库、不增加项目修订，容量与设备归属规则和单项保存一致。含换行的文本值无法表示为一行，导出时明确拒绝而不是静默改写。`ScadaVariableTableTest` 与 `ScadaVariableTableStoreTest` 覆盖别名、引号、注释、行号问题、重复与重名、设备归属、租户隔离、修订冲突、容量上限和导入导出一致性。

`POST /iot/scada-asset/preview?projectId=…` 接受 `{ resource: ScadaResourceSave, arguments: [] }`，返回 `projectRevision/evaluatedAt/result`；result 含值、质量、采样时间、错误与依赖变量读数。试算需要项目成员、租户和工程权限，已存资产按 `expectedRevision` 检查，依赖取本次读取的项目保存版本。试算不要求开启后台运行、不初始化组态状态、不写资产、租约、最新值或历史，不写设备。`ScadaAssetPreview` 复用 TelemetryQueries 的数据库采样和有界 Node 解释器，最多并发两次。权限/身份错误沿用 403/404/409，语法、参数数量或运行错误显示为 BAD，不补零。`ScadaAssetPreviewTest` 与真实 Controller 测试覆盖停用、新建草稿、资产冲突、租户隔离、真实遥测质量和持久状态不变。


`POST /iot/scada-asset/import-preview` 与 `/import` 共用 `ScadaImportInput`：sourceProjectId、modules（views/variables/functions/scripts/flows/dashboards）、reuseIds、bindings（sourceDeviceId/sourceKey/deviceId/key）。选择流程时递归带入脚本及其变量、函数依赖；选择大屏时带入被引用画面和变量，并在目标项目重建组件绑定及图表数据源的变量身份。画面引用保持稳定代码。流程设备读写节点的 `deviceId/propertyKey` 与大屏直接设备绑定必须显式映射到目标项目。提交另需 sourceRevision 与 expectedRevision。双方项目均校验成员与租户，目标写入校验工程权限；预览只读，返回依赖清单、复用项、设备映射、冲突、双方修订及 canImport。共享解释器只分析引用，不执行脚本。

`ScadaAssetImport` 在事务外计算计划，`ScadaAssetStore` 按一致顺序锁定双方项目并复查修订，整批创建、画面变量身份映射、导航与目标修订一次提交。任何冲突均不部分导入；来源只读，不复制后台运行配置、租约或历史。复用必须显式选择同标识且兼容类型的资产。所有外部设备绑定需映射到当前目标项目，提交前再次检查归属。现有目标配置改变会使在途后台结果失效，原启停设置不变。`ScadaAssetImportTest` 覆盖 SQLite、真 Node、依赖计算、身份和预览无写入、双方修订、并发及授权；PostgreSQL 测试在隔离测试库 schema 中验证多连接提交。
