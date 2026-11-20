# 通用规则：表达式、变量绑定与判定结果

## 设计约束

平台按“定义方程，再绑定输入”的方式建模。物模型属性、关系与常量参数是输入；
比较、逻辑、量词、聚合与时间窗口是运算；判定结果是输出。
不得把某个行业的阶段、计量口径、账户、设备类型或拓扑关系写进默认事实目录、查询分支或表单。
新增一种行业场景应当只改变模型和绑定配置，而不是新增一个行业 Provider。

`RuleFactProvider` 是现有目录 SPI，不是通用变量绑定功能的完成证据。
它只返回目录，没有负责执行关系查询，也不会自动将声明的字段代入运行时。

## 2026-11-08 源码核对结果

| 能力 | 后端 | 前端 | 真实边界 |
| --- | --- | --- | --- |
| 字段比较、与/或/非 | RuleModels / RuleCompiler / RuleEvaluator | RulePredicateEditor 递归表单 | 条件组合不是对象集合量词 |
| 规则草稿、版本、校验、模拟、证据 | RuleEngineController / Service / Store | RuleEngineForm / index | 不等于所有动作均执行 |
| 命中数量、总数、比例 | RuleEvaluator + RuleQueryService 的 items | RuleConditionEditor | 成员集合来自 scope.targets；仍是命中统计，不是通用集合量词 |
| 周期对比 | 当前与历史命中比例的差值/变化率 | 按实际语义标为命中比例对比 | baseline.aggregate 的 AVG/SUM 等尚未用于值聚合，不能宣传成任意数值统计 |
| 当前来源查询 | RuleQueryService 查询设备基础事实 + 规则引用的物模型遥测值 | 来源/字段目录选择 | 仍非通用变量绑定；未接入来源明确失败，禁止用设备查询兜底冒充 |
| 算术表达式 | iot-scada 的 ScadaFlowExpression | scada-ui 的 FlowEditor / FlowCanvas | 已有独立流程画布，不是规则 DSL 的可视化前端 |
| 受控设备动作 | ScadaActionService（经 RuleDeviceActionGateway） | SCADA 动作/流程配置 | 经时间窗/在线门禁 + 高风险人工确认后委托执行，返回"已受理"而非现场已完成；不再有只写 PLANNED 的伪动作 |
| 对象集合 EXISTS/ALL/NONE | 未实现 | 未实现 | 不把 AND/OR 条件组当作集合量词 |
| 通用变量绑定与关系选择 | 未完成 | 未完成 | 需要将元数据、权限与真实取数连接起来 |
| 基础结果与多约束合并、自动撤销 | 未实现 | 未实现 | 现有 episode 是触发周期，不是设备操作许可状态机 |
| 可配置业务状态机 | 未实现统一机制 | 未实现 | 运行状态、流程状态和判定结果必须区分 |

本次删除：规则内置的行业事实 Provider、专用拓扑查询与字段兼容分支、行业默认 DSL；
宿主专用阈值页、接口和对应生成元数据入口一并退役。已发布版本、执行历史与旧阈值业务表保留。
历史 SQL 不改写；新增迁移停用引用退役来源/字段的规则并结束其活动触发周期。

## 遥测事实与自动执行（2026-11-18 落地口径）

- 事实目录下发自 `GET /admin-api/iot/general-rule-engine/catalog`，含 `facts`、`sources`、`actions`、
  `targets` 与 `diagnostics`。内核提供设备与产品基础字段；`ThingModelTelemetryFactProvider`
  从 `iot_node → MODEL/COMPONENT → iot_model_document` 的 WoT 文档与 `iot_aggregate_latest`
  的已上报标识生成 `device.telemetry.<属性标识>`。
  该 provider 以 `@Single(binds = [RuleFactProvider::class])` 注册；`RuleFactCatalog` 的集合注入参数
  不能带默认值（Koin 编译配置 `skipDefaultValues=true` 会跳过它），否则 provider 会静默消失。
  模型定义与观测表分别兜底且打日志；`diagnostics` 暴露 `providerCount`、每个 provider 的
  `factCount`/`error` 与物模型的 `definedPropertyCount`/`observedIdentifierCount`/`lastError`，
  可区分「未注册」和「查不到数据」。每次取目录都会 `refresh()`，新增属性重新打开编辑器即可见。
- 作用对象：`targets` 是产品→设备两级树，节点 id 为 `iot_node.id` 的字符串形式，并给出每个对象
  挂载/上报的属性事实编码。规则 `scope.targets.productIds/deviceIds` 保存所选对象（都为空=全部，
  同时选择取并集）；产品聚合时把成员设备的属性并入产品节点。
  单事实条件下产品语义为「任一成员设备命中」，聚合语义为「成员设备命中比例」。
- 运行时 `RuleQueryService` 按 `scope.targets` 过滤设备，只查询 `queryPlan.telemetryFields` 引用到的标识，
  每个设备每个标识取最新一条非空采样；没有采样时事实缺失，比较为 false，不按零值兜底。
  AGGREGATE 会为每个成员设备填充 `context.items`（含该设备遥测事实）与基线 items，
  `MATCH_RATIO`/`MATCHED_COUNT`/`TOTAL_COUNT`/`DELTA_*` 才有真实输入；无成员时不触发。
  告警的 `device_id` 用 `iot_device.id`，产品节点编号带 `product:` 前缀，不会被误当成设备 id。
- 自动执行由 `RuleScheduledJob` 每 30 秒驱动，依赖 `app.scheduledJobs.enabled`
  （`common.yaml` 默认 true，可用 `SCHEDULED_JOBS_ENABLED=false` 关闭）；多实例用数据库锁去重。
  未开启时只有手动点「运行证据」才会求值，已发布规则不会自动产生告警。
- 调度线程没有 HTTP 上下文，`current.visitTenantId` 恒为 null；而规则版本、设备、告警都按
  `database.tenantId` 过滤。因此 `RuleScheduledJob` 先取 `activeTenantIds()`，逐租户用
  `withCallContext(null, tenantId)` 建立上下文后再 `activeVersions()` 求值。漏掉这一步时，
  带 `tenant_id` 的规则（如租户 1 的管理员创建）永远不会被调度执行，设备也查不到，表现为
  「规则已发布、设备存在但不触发告警」。

### 验收步骤（需部署后在执行环境核对）

1. 确认应用启动配置里 `app.scheduledJobs.enabled=true`，日志没有「周期任务执行失败」。
2. 规则编辑器「作用产品/作用设备」应列出节点；选中对象后「事实字段」下拉只剩该对象挂载的属性。
   若字段缺失，先看 `/catalog` 的 `diagnostics.providers[].details`（`definedPropertyCount`、
   `observedIdentifierCount`、`lastError`）判断是模型未挂节点、无遥测数据还是读取失败。
3. 发布规则后隔 30 秒调用
   `GET /admin-api/iot/general-rule-engine/executions?id=<规则id>&limit=20`：
   应出现 `triggerMode=SCHEDULE` 的记录；`evidence.facts` 里能看到 `device.telemetry.<标识>`。
4. 命中（`matched=true`）后查 `iot_fault_alarm`：`alarm_type=RULE_ENGINE`、
   `rule_code` 等于规则编码、`alarm_status=ACTIVE`。`SHOW_POPUP` / `SEND_NOTIFICATION` 已弃用：
   历史规则仍可编译发布，运行时执行结果记 `SKIPPED`（不再写 `iot_rule_notification`），
   不影响 `CREATE_ALARM` 落库；收件人、渠道与模板统一由告警通知策略承载。

## 方程模型（待实现契约，不是当前 API）

设目标对象为 t，绑定环境为 B(t)，关联对象集合为 S(t)：

- 基础结果：b(t) = evaluate(E_base, B(t))。
- 第 i 条约束：c_i(t) = evaluate(P_i, B(t), S_i(t))。
- 有效贡献：C(t) = { result_i | c_i(t) = TRUE }。
- 最终结果：r(t) = reduce(policy, b(t), C(t))。

每个贡献记录规则来源与作用对象。条件失效只撤销该来源的贡献，再重新合并；
不能直接写入“允许”，否则会覆盖其他仍然有效的约束。
合并策略由判定项定义，可为最严格、最小、最大、交集或优先级选择，不能内置行业结果排序。

## 输入绑定

表达式引用稳定符号；绑定负责把符号映射到目标对象属性、关联对象属性和常量。
字面量与引用必须有明确节点类型，不能根据字符串是否包含点号猜测。

对象集合由受授权的选择器定义，支持关系路径与过滤；不能使用原始 SQL 或任意表名作为配置。
查询必须按租户隔离，并保留原始采样质量、源时间与新鲜度。
变量类型、单位和数据有效性在编译阶段检查；计算时的未知值不能转换成零或假。

## 表达式与量词

- 标量：常量、引用、算术、比较、集合成员判断。
- 逻辑：AND、OR、NOT。
- 集合：EXISTS(S, x, P(x))、ALL(S, x, P(x))、NONE(S, x, P(x))。
- 聚合：COUNT、SUM、AVG、MIN、MAX；明确每项输入、过滤条件与空集合语义。
- 时间：窗口聚合、持续满足、过去事件；明确时区、窗口边界、缺测和乱序处理。

量词变量有词法作用域，嵌套量词不能串用其他对象的属性。
已知完整空集合的 EXISTS=false、ALL=true、NONE=true；未知或被截断的集合不能当作空集合。
需要“至少一个且全部满足”时显式组合 COUNT(S)>0 与 ALL(S, x, P(x))。

## 状态与执行

设备上报状态是输入事实；平台流程状态通过有守卫条件的转换推进；操作许可是派生判定。
条件、绑定、对象关系和数据质量变化均触发受影响目标重新计算，并支持重启重建。
锁存、人工复位和顺序约束才引入持久化状态机。
判定变化与设备命令是不同步骤，不能因为得到禁止就自动停机。

## 后续验收

1. 同一个表达式模板绑定两组不同类型/单位的物模型数据，运行时无行业分支。
2. 从目录选择输入，保存/加载表达式树后结构和值不丢失；图形表示与文本表示共享同一 AST。
3. 覆盖集合量词、空集合、未知、过期、变量遮蔽、关系变化和权限隔离。
4. 两条约束同时生效时，撤销其中一条不会误恢复基础结果。
5. 比较规则模拟与真实执行输入/结果，验证重启恢复与并发目标仲裁。
6. 在 182 执行后端测试、宿主前端构建及桌面冒烟；单元测试不代表已部署或现场验收。
