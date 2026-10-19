# 通用规则引擎技术设计

> 状态：技术方案。领域注册、周期对比与动作 repeat 已完成首期内核改造；取数实现按域推进，水电域待接入。更新时间：2026-10-07。

## 目标

规则引擎面向产品经理提供可视化配置，同时允许规则读取设备、产品、组织、工单、方案、告警和时序采样等多个业务域的数据。系统必须保证规则可解释、可回放、可审计、可灰度，不能让大模型直接生成并执行 SQL、Kotlin、JavaScript 或脚本。

首期解决四类问题：

1. 单事实阈值，例如设备电流超过方案限值、账户余额低于 N 元。
2. 关联事实，例如设备所属产品、组织、项目（房屋）和当前方案同时满足条件。
3. 聚合事实，例如某低压受总下至少 P% 设备连续 H 小时低于各自基础电流。
4. 周期对比，例如房屋当月每日用电均值环比上月高出 X%，或同比去年同月高出 X%。
5. 决策结果，例如提醒、告警、创建工单、发送通知或调用受控设备动作。

复杂事件流、毫秒级撮合和任意 SQL 报表不作为首期目标。

## 总体原则

- 产品经理配置业务语义，不配置表名、列名、Join、SQL 或类名。
- DSL 是唯一可持久化规则源；画布、表单、AI 对话都只负责生成 DSL 草稿。
- 事实获取与条件计算分离。跨表问题由事实目录和查询计划解决，不在表达式中拼接查询。
- AI 只生成、解释和修订草稿；Schema 校验、字段权限、成本估算、模拟回放和人工发布是强制门禁。
- 已发布版本不可原地修改。每次发布生成新版本，并保存编译产物、依赖字段、测试样例和发布人。
- 运行结果必须记录命中的事实快照、条件路径和动作结果，支持回答“为什么触发”和“为什么没有触发”。

## 推荐技术栈

| 层次 | 技术选择 | 用途 |
| --- | --- | --- |
| 产品配置 | Vue 3、Element Plus、AntV G6 | 表单、条件树、决策表和关联路径选择 |
| DSL 契约 | JSON AST、JSON Schema 2020-12 | 持久化、版本校验、前后端共享契约 |
| 表达式 | CEL | 标量、集合和布尔表达式；沙箱化、可分析、非图灵完备 |
| 决策表 | DMN/FEEL 子集 | 产品经理可读的命中策略、优先级和结果表 |
| 业务数据 | Jimmer 元数据、KSqlClient | 关联路径解析、类型校验和事务型事实查询 |
| 时序数据 | TimescaleDB | 时间窗口、连续采样、聚合与历史回放 |
| 运行调度 | Kotlin 协程、宿主生命周期、事务后事件 | IoT 宿主复用现有运行调度；天津 Spring 宿主可用 Spring 调度 |
| 通知动作 | PostgreSQL 动作任务与回执、事务 Outbox、WebSocket | 同一告警的重复展示、接收人计数、重连补发及幂等回执；首期可按宿主数据库适配 |
| 流式扩展 | Apache Flink CEP | 仅在出现高吞吐、长窗口和乱序事件需求后引入 |
| AI 辅助 | 支持 JSON Schema 约束输出的模型 | 自然语言转 DSL、规则解释、样例生成和冲突提示 |

CEL 只负责已经加载到内存的事实计算，不负责访问数据库。DMN/FEEL 适合决策表，但同样不能承担跨域取数。二者前面必须有本项目自己的事实查询层。

以上为拟选技术，不表示本仓库已经安装对应执行器。天津现有 Jimmer/TimescaleDB 查询可作为事实提供者；IoT 新装配模型应通过已有资产关系与遥测查询接口提供事实，不照搬天津旧实体或外键。通用内核依赖类型化事实契约，各宿主负责取数实现。

## 分层模型

### 事实目录

事实目录是产品经理和数据库之间的语义层。每个事实字段至少声明：

- 稳定编码，例如 `device.currentAmpere`、`device.product.name`、`plan.baseCurrentAmpere`。
- 中文名称、说明、数据类型、单位和可选值。
- 数据来源类型：实体属性、关联属性、时序窗口、聚合指标或外部服务。
- 可用操作符、是否允许聚合、允许的时间窗口和空值语义。
- 租户、组织、数据权限和脱敏策略。
- 查询成本等级及允许的触发频率。

Jimmer 实体元数据可以自动贡献基础事实和关联路径，但不能把全部实体字段直接暴露给产品经理。业务模块需要显式发布允许用于规则的事实，避免数据库结构成为公开协议。

#### 领域扩展

通用内核不内置任何行业的字段清单。每个业务域通过 `RuleFactProvider` 显式注册事实来源、事实字段、取数实现和动作目录，内核只负责合并、校验和求值：

```kotlin
interface RuleFactProvider {
    val domain: String
    fun sources(): List<RuleFactSourceDefinition> = emptyList()
    fun facts(): List<RuleFactDefinition> = emptyList()
    fun actions(): List<RuleActionDefinition> = emptyList()
}
```

内核已按此落地 `RuleFactCatalog(providers)`，启动时合并并校验编码唯一；电力域迁到 `PowerRuleFactProvider`，水电域为 `MeteringRuleFactProvider`。

- 内核提供与领域无关的通用事实（对象名称、编码、组织、项目归属）和通用动作（告警、弹窗、工单、通知）。
- 业务域提供领域事实，例如电力域提供 `device.currentAmpere`、`power.lowVoltageNode.*`，水电域提供 `meter.electricityUsage`、`meter.waterUsage`、`account.balance`、`room.name`。
- 事实编码必须全局唯一，注册冲突在启动或发布校验时直接报错，不允许后注册者静默覆盖。
- 取数同样按域实现：通用引擎只定义事实快照结构 `RuleEvaluationContext`，各域负责把自己的取数结果装配进去，禁止在 DSL 或求值器里写死表名和行业字段。（当前 `RuleQueryService` 仍是电力域取数，水电域取数待补。）
- 前端目录接口按域聚合返回，配置页只展示当前租户已启用的域，产品经理看到的仍是中文业务对象和关联路径。
- 域内新增字段只影响该域；跨域规则（例如“用电异常时创建物业工单”）通过动作目录和通用对象引用组合，不把两个域的表结构耦合进同一条件。

现有 `RuleFactCatalog` 把电力域事实写在 `companion object`，属于首期硬编码。改造为按域注册后，电力域自身也要迁出为独立 provider，内核不再保留 `device.currentAmpere` 这类行业字段。

### DSL

DSL 使用有版本的 JSON AST，不持久化 CEL 文本作为主模型。示例：

```json
{
  "dslVersion": "1.0",
  "ruleCode": "low_voltage_idle",
  "name": "低压受总疑似未生产提醒",
  "scope": {
    "rootFact": "power.lowVoltageNode",
    "filter": { "field": "topology.enabled", "operator": "EQ", "value": true }
  },
  "when": {
    "type": "aggregate",
    "source": "lowVoltage.productionDevices",
    "window": { "type": "CONTINUOUS", "duration": "PT2H" },
    "predicate": {
      "type": "condition",
      "left": "device.currentAmpere",
      "operator": "LT",
      "right": "device.currentPlanBaseCurrentAmpere"
    },
    "having": {
      "metric": "matchedCount / totalCount",
      "operator": "GE",
      "value": 0.5
    }
  },
  "then": [
    {
      "id": "idle_alarm",
      "action": "CREATE_ALARM",
      "params": {
        "level": "NORMAL",
        "messageTemplate": "${lowVoltage.name}下有${totalCount}个设备，现${matchedCount}个设备连续${windowHours}小时疑似未生产"
      }
    },
    {
      "id": "idle_popup",
      "action": "SHOW_POPUP",
      "dependsOn": "idle_alarm",
      "params": { "alarmRef": "idle_alarm.result" },
      "repeat": {
        "total": 3,
        "next": "AFTER_CLOSE",
        "delay": "PT5M",
        "counterScope": "RECIPIENT",
        "stopOn": ["RECOVERED", "PROCESSED", "RULE_DISABLED"],
        "onExhausted": "WAIT_FOR_NEW_EPISODE"
      }
    }
  ]
}
```

运行时把 AST 编译为三部分：

1. `FactQueryPlan`：需要哪些实体、关联、时序窗口和聚合。
2. `CompiledPredicate`：在已加载事实上的 CEL 或内部条件树。
3. `ActionPlan`：允许执行的动作、依赖、参数模板、重复策略和停止条件。

上述动作字段是待实现 DSL 的设计，不表示已有执行器支持这些值。示例中 `having.value = 0.5` 对应设备占比 50%，`window.duration = PT2H` 对应连续 2 小时，`repeat.total = 3` 对应总计弹窗 3 次，三者独立。产品经理分别编辑“触发条件”和“提醒动作”，无需理解底层表结构。

现有 `IotRuleExpression`、`IotRuleCondition` 和 `IotRuleGroup` 可作为条件树基础，但需要补充 DSL 版本、事实引用、窗口、聚合、动作、测试样例和发布版本模型，不能继续把数据库字段字符串直接塞入条件。

## 跨多表规则

跨表不是表达式引擎问题，而是事实查询规划问题。处理流程如下：

1. 产品经理选择业务对象和中文关联路径，例如“低压受总 → 末端生产设备 → 当前执行方案”。
2. 事实目录把路径解析为稳定事实编码，不把表名和外键暴露给前端。
3. 编译器根据规则依赖收集最小字段集合，生成 Jimmer fetcher、关联查询或批量查询计划。
4. 同一批规则先按根对象和窗口合并取数，避免每条规则、每台设备重复查询。
5. 时序窗口统一批量读取 TimescaleDB；禁止在规则循环内逐设备查询历史。
6. 查询结果转换为只读事实快照，再交给 CEL/条件树计算。

查询计划必须输出预计扫描对象数、时间窗口、关联深度和时序点数。超过成本预算的规则不能直接发布，应改为预计算指标、事件驱动缓存或离线任务。

连续时长必须逐设备累计后再统计达标比例，不能把不同设备轮流低电流误算为同一设备连续低电流。示例按去重后的全部末端生产设备作分母；无有效基础值的设备保留在分母但不进入分子，空集合不触发。缺相、坏质量、超过60秒采样间隔及电流达到阈值均中断连续证据，不能按零填补，也不能用窗口平均值替代。N 小时是条件持续时间，检查周期和重复提醒间隔应为独立配置。首期按当前有效方案基础值复核整个窗口，若改为按历史方案分段计算，必须作为新的规则语义版本发布。

## AI 生成 DSL

AI 交互采用“自然语言 → 澄清 → DSL 草稿 → 模拟 → 人工发布”，不能一步生成并启用规则。

### 输入上下文

模型只接收以下白名单内容：

- 事实目录及中文解释。
- DSL JSON Schema。
- 可用动作目录。
- 当前用户有权查看的字典项和少量脱敏样例。
- 同业务域已发布规则的摘要，用于冲突检测。

不向模型提供数据库账号、任意 SQL 权限、内部表结构全集或生产明细原文。

### 输出门禁

AI 输出必须经过：

1. JSON Schema 结构校验。
2. 事实编码、类型、单位和操作符校验。
3. 关联路径与数据权限校验。
4. 查询成本估算。
5. 动作权限和幂等键校验。
6. 历史数据模拟与边界样例测试。
7. 产品经理确认与有权限人员发布。

AI 可以生成中文解释、缺失条件问题和测试样例，但最终执行器只接受通过编译的 DSL，不执行模型生成的解释文本。

## 周期对比规则

环比、同比、日均超基线这类需求不是“把当前值和另一个普通事实比较”，而是“把统计窗口内的聚合值与另一个基准窗口的聚合值比较”。必须在 DSL 里显式表达，不能靠产品经理手填一个会过期的绝对值。

DSL 增加聚合基线节点：

```json
{
  "when": {
    "type": "AGGREGATE",
    "source": "room.meterDevices",
    "window": { "type": "TUMBLING", "duration": "P1D" },
    "predicate": { "type": "CONDITION", "left": "meter.electricityUsage", "operator": "GT", "right": 0 },
    "having": { "metric": "DELTA_RATIO", "operator": "GT", "value": 0.2 },
    "baseline": { "kind": "PREVIOUS_PERIOD", "aggregate": "AVG" }
  }
}
```

`having` 仍挂在 `when` 下表达阈值，`baseline` 是它的同级字段；`DELTA_ABS` / `DELTA_RATIO` 必须配 `baseline`，其余指标禁止配 `baseline`，由编译器强制校验。

- `baseline.kind`：`PREVIOUS_PERIOD`（环比）、`SAME_PERIOD_LAST_YEAR`（同比）、`FIXED_PERIOD`（固定历史区间）；不配 `baseline` 即无基线。
- `baseline.offset`：仅 `FIXED_PERIOD` 使用，作为相对当前窗口的位移；`PREVIOUS_PERIOD` 和 `SAME_PERIOD_LAST_YEAR` 的位移由引擎按窗口跨度推导，产品经理不需要自己算月份天数。
- `baseline.aggregate`：基线窗口内的聚合方式，支持 `AVG`、`SUM`、`MAX`、`MIN`、`LAST`。
- `having.metric` 扩展 `DELTA_ABS`（差值）和 `DELTA_RATIO`（相对变化率），与 `MATCH_RATIO` 并列。`DELTA_RATIO = (当前值 - 基线值) / 基线值`，基线为 0 或缺失时按不可比较处理，不触发也不报错。
- 缺少基线数据（新房、新装表、历史断档）时默认不触发，并把“基线缺失”写入证据，供产品经理区分“正常”和“无法判断”。

金额类阈值（余额低于 N 元）属于普通单事实条件，不需要基线节点；比例类阈值（超出日常值 X%）才需要基线。两者可以组合在同一条规则里：余额条件用 `CONDITION`，环比条件用带 `baseline` 的 `AGGREGATE`。

周期对比对数据完整性有额外要求：基线窗口和当前窗口的统计口径必须一致，采样缺失按缺失处理而不是按零补齐，跨月、跨年、闰年和时区边界在编译期按 `baseline.kind` 归一化。首次评估前必须能读到基线窗口的完整数据，否则只记录“基线不足”，不产生告警。

## 运行架构

### 触发模式

- `EVENT`：设备数据、工单状态或方案状态变化后触发。
- `SCHEDULE`：分钟级或小时级周期复判。
- `MANUAL`：配置页手动模拟或运维重放。
- `BACKFILL`：规则版本变更后对指定历史区间离线回放。

连续 N 小时规则优先使用“事件更新证据状态 + 周期兜底复判”，而不是每次从零扫描全部历史。首期允许沿用批量历史查询，数据量增长后再引入证据状态表或流处理。

### 幂等与状态

按 `tenant + ruleVersion + scopeObject` 维护活动状态；条件从未满足变为满足时创建一次触发周期（episode），直到恢复或规则停用才结束。周期使用持久化唯一标识，不使用不断移动的查询窗口起点作为身份。活动周期重复命中只更新证据和指标，不重置动作次数；结束后再次满足才创建新周期。

`CREATE_ALARM` 的幂等键为 `tenant + episodeId + actionId`，整个周期只有一条告警。`SHOW_POPUP` 的展示幂等键为 `tenant + episodeId + actionId + recipient + ordinal`，ordinal 从 1 递增，有次数上限时不超过 total。网络重发复用同一个序号，只有展示回执推进计数。技术标识只出现在协议和内部审计，不在用户提示中展示。

### 动作重复与失败重试

“没处理，隔 N 分钟再提醒”和“生产要求未满足就一直提醒”都属于动作的 repeat 策略。N 是间隔，M 才是次数上限；两者独立。不能通过复制告警、重复执行 CREATE_ALARM 或缩短条件检测周期实现。

| 配置 | 含义 |
| --- | --- |
| `repeat.total` | 可选总展示次数上限，包含首次；null 表示不限次数，1 表示仅提醒一次 |
| `repeat.next = AFTER_CLOSE` | 用户关闭本次后开始计算等待间隔；到期并通过状态复核才排队，有其他告警时放到队尾 |
| `repeat.delay` | 关闭后的等待间隔；与连续低电流时长、评估周期均无关 |
| `repeat.counterScope` | 按接收人、终端或页面计数，发布前必须明确 |
| `repeat.stopOn` | 恢复、已处理、停用等状态取消剩余次数，即使尚未达到 N |
| `repeat.onExhausted` | 达到总次数后等待新触发周期，继续命中不从头弹窗 |

产品经理选择两种停止语义：

| 模式 | 再提醒条件 | 停止条件 | 次数上限 |
| --- | --- | --- | --- |
| 未处理时定时提醒 | 等待 N 分钟后仍在告警中且未处理 | 已处理、生产提醒恢复、规则停用、对象删除 | 可不限次数，也可限制最多 M 次 |
| 持续到生产恢复 | 等待 N 分钟后生产提醒仍在告警中 | 生产提醒恢复、规则停用、对象删除 | 不限次数；已处理不等于生产恢复 |

两种模式都不把关闭弹窗视为“已处理”。弹窗保持打开时不叠加新弹窗、不累计展示次数；从关闭完成后等待完整 N 分钟，避免长时间未关闭后刚关闭就立即重弹。到期前收到停止事件立即取消定时器；到期时再读取后端状态兜底，查询失败延期重试，不能使用旧状态继续弹窗或消耗次数。

对应持续到生产恢复的动作配置：

```json
{
  "action": "SHOW_POPUP",
  "repeat": {
    "total": null,
    "next": "AFTER_CLOSE",
    "delay": "PT5M",
    "counterScope": "RECIPIENT",
    "stopOn": ["RECOVERED", "RULE_DISABLED", "OBJECT_DELETED"],
    "recheckBeforeDelivery": true
  }
}
```

有限模式将 total 设为 M，stopOn 增加 PROCESSED；未处理不限次数模式保持 total=null，仍包含 PROCESSED。规则引擎应把“业务处理状态”和“条件恢复状态”分别建模，不能用一个已读或已处理标记同时替代两者。

计划重复提醒是业务重复；某一次因网络失败重发是技术重试。两者分开计数。不承诺离线期间弹出，也不会在已满足停止条件后强制凑足次数。

持久化实现建议：

1. 业务事务同时创建告警和动作任务/Outbox。调度器只投递已提交的任务，记录接收人、策略版本、序号、下次可投递时间和终止原因。
2. 浏览器真正展开弹窗后发送 SHOWN 回执；关闭发送 CLOSED 回执。SHOWN 的唯一约束防止重复计数，CLOSED 只放行下一序号，不代表业务已处理。
3. 原子领取任务并限制同一接收人同时只有一个在途序号。恢复/处理与投递并发时在发送前复核状态，客户端也消费取消事件。
4. 重连读取未完成任务及当前活动状态，补发同一序号。多标签页/多终端的接收人计数由服务端回执归并；前端本地缓存只作为辅助去重。
5. 网络无法保证人眼“恰好看到一次”；目标是至少一次投递、幂等记录展示和有界重复。设备控制动作沿用独立幂等协议，禁止套用通知的 repeat 策略。

AI 应将“连续两小时、至少七成设备、每五分钟提醒，最多三次”分别映射为窗口、比例、动作间隔和次数上限；“直到处理”和“直到生产恢复”映射为不同 stopOn。不得把“每 N 分钟”误写为 total=N。还需澄清“再弹三次”是否应得到 total=4，以及按人还是按终端计数。Schema 限制百分比、间隔与次数范围，编译器拒绝设备写入动作的通知重复字段，模拟报告同时展示告警周期数与预计通知次数。

### 水电预警项目当前交付边界

iot-platform 的“规则管理 / 预警规则设置”目前是水电场景的硬编码表单，不是通用规则页：作用域固定为“关联项目 + 关联设备”，阈值固定为“环比上月均值 / 同比去年该月均值”两组，每组各有用电、用水、余额三个数值。后端 `iot_threshold_config` 把这些值存成 `cacle` 内嵌结构（`mom`、`momElectric`、`momWater`、`momBalance`、`yoy`、`yoyElectric`、`yoyWater`、`yoyBalance`），并保留 `alertRuleName`、`warningLabel`、`deviceId`。

用通用引擎表达同一需求时的映射：

| 现有硬编码 | 通用 DSL |
| --- | --- |
| 关联项目 / 关联设备 | `scope.rootFact = room`（房屋/项目下的计量设备集合） |
| 环比用电超出 X% | 当前月用电聚合 + `baseline.kind = PREVIOUS_PERIOD` + `DELTA_RATIO GT X/100` |
| 环比用水超出 X% | 同上，事实换成 `meter.monthlyWaterUsage` |
| 余额低于 N 元 | 单事实条件 `account.balance LT N` |
| 同比去年该月超出 X% | `baseline.kind = SAME_PERIOD_LAST_YEAR` + `DELTA_RATIO` |
| 触发后提醒 | `CREATE_ALARM` + `SHOW_POPUP`，repeat 策略复用本文档 |

通用引擎侧已补齐两件事：

1. 领域注册：`RuleFactProvider` 扩展点已落地，水电域 `MeteringRuleFactProvider` 发布房屋、计量设备、用电量、用水量、账户余额等事实。
2. 周期对比 DSL：`baseline` 节点与 `DELTA_ABS` / `DELTA_RATIO` 指标已进入 DSL、编译器和求值器，前端表单可配置环比、同比和固定区间。

仍未补齐的是水电域取数和统计口径：`RuleQueryService` 目前只按电力域读遥测，水电用量、余额和房屋级均值还没有对应实现，因此这个页面暂时不能真正切换到通用规则。

迁移期可以保留现有 `iot_threshold_config` 表单和接口，先并行运行：老表单继续写 `cacle`，新页面写通用 DSL，两者都通过告警服务产出 `iot_fault_alarm`。确认通用规则能稳定复现“环比/同比 × 用电/用水/余额”全部六种组合后，再把老表单改为通用规则入口，最后下线 `cacle` 结构。不要在两个入口同时维护同一份阈值。

水电数据来源需要产品确认：`iot_device_data` 只存设备属性遥测，房屋级“上月每日用电均值”“去年同月均值”属于统计口径，必须明确是实时聚合还是预计算指标表；口径不一致会让环比/同比结果不可解释。当前后端未发现房屋级水电用量统计表，`/iot/device-data-statistics/*` 只存在于旧前端调用，没有对应实现，实施前需要先落地事实取数。

### 天津项目当前交付边界

天津现有专用提醒支持连续时长 1–24 小时、设备占比 1–100%（默认 50%，设备数向上取整）、再次提醒间隔 1–1440 分钟（默认 5）。未处理模式默认最多 3 次，可关闭次数限制，有限上限为 1–20；持续到生产恢复模式不受次数或处理标记影响。检测仍每 30 秒运行，空设备集合不触发，缺少有效基础电流的设备仍计入分母。

玻璃厂前端在新告警到达时读取策略并固定本次模式、间隔和预算，按页面实例计数，关闭后等待间隔再复核状态。处理提交后后端推送更新，条件恢复后推送恢复；两种模式按不同停止条件处理更新。重复创建事件和内容更新不重置次数或间隔。页面卸载清理定时器，恢复与异步复核竞态不会复活提醒。初始策略读取失败时保留首次弹窗并记录错误；重复前状态读取失败则延后一个间隔复查。

当前“生产恢复”沿用专用低电流规则的恢复语义，不代表产量达成证明；采样缺失导致连续证据中断时也停止该次提醒，不能将缺测解释为零电流或已完成生产。如需按产量/工单完成量判断恢复，应另发布对应业务事实与恢复条件。

当前不提供刷新续计、离线补发或跨终端累计保证。以上服务端任务、回执、Outbox 和 DSL 执行器均为后续方案，本次只实现现有专用提醒的配置与弹窗行为，不将其宣称为通用规则引擎。

### 可解释性

每次评估至少保存：

- 规则版本和触发时间。
- 根业务对象中文名称。
- 输入事实摘要和数据时间范围。
- 每个条件的实际值、期望值与结果。
- 聚合分子、分母和命中对象中文名称。
- 动作执行结果、失败原因和恢复原因。

用户提示只展示业务对象中文名称，不展示数据库 ID。ID 只保留在内部审计字段和日志中。

## 发布流程

1. 草稿：允许 AI 和人工反复编辑。
2. 校验：完成 Schema、类型、权限和成本检查。
3. 模拟：选择历史时间段，输出命中次数、对象和原因。
4. 评审：产品、业务和技术共同确认。
5. 灰度：限定租户、组织或对象范围，只记录不执行高风险动作。
6. 发布：生成不可变版本和编译产物。
7. 监控：统计评估耗时、扫描量、命中率、动作成功率和误报反馈。
8. 回滚：停用当前版本并恢复上一已发布版本，不修改历史版本。

## 分阶段实施

### 第一阶段：受控条件树

- 扩展现有 JSON 条件树，补齐事实目录、版本、动作和模拟接口。
- 把事实目录改为按域注册（`RuleFactProvider`），内核只保留通用事实和通用动作。
- 支持实体标量、单层或显式白名单关联、基础聚合和固定时间窗口。
- 支持 `baseline` 周期对比与 `DELTA_ABS` / `DELTA_RATIO`，覆盖环比和同比。
- 使用 Jimmer 与 TimescaleDB 批量取数，内部解释器执行条件树。
- AI 仅生成 JSON DSL 草稿和测试样例。

### 第二阶段：表达式与决策表

- 条件节点按需编译为 CEL，提供类型环境和函数白名单。
- 增加 DMN/FEEL 风格决策表编辑器，DSL 仍统一转换为内部 AST。
- 增加规则冲突、覆盖、永真、永假和不可达动作检查。

### 第三阶段：证据状态与流处理

- 为连续时长、变化次数和滑动窗口建立证据状态。
- 为基线窗口建立可复用的预计算指标，避免每条规则重复扫描上月和去年数据。
- 当吞吐和乱序需求超过数据库批处理能力时，再评估 Flink CEP。
- 高风险设备控制保持在受控动作服务中，流引擎只产生命令意图。

## 不采用的方案

- 不让产品经理直接写 SQL、SpEL、JavaScript、Groovy 或 Kotlin。
- 不让大模型直接访问生产库并生成可执行查询。
- 不把跨表 Join 写进 CEL/FEEL 表达式。
- 不用 Drools 规则文件作为唯一业务源；如引入 DMN 运行时，也只作为编译或执行后端。
- 不在首期为了“通用”立即引入 Flink、Kafka 和复杂规则集群。
- 不以反射扫描全部实体自动开放规则字段。
- 不把行业字段写进通用内核；新业务域必须通过 `RuleFactProvider` 注册。
- 不让产品经理手工填写“上月均值”“去年同月均值”这类会过期的绝对基线值。

## 官方资料

- [Common Expression Language](https://cel.dev/)
- [JSON Schema 2020-12](https://json-schema.org/draft/2020-12)
- [Apache KIE DMN](https://kie.apache.org/docs/10.0.x/drools/drools/DMN/index.html)
- [Camunda FEEL](https://docs.camunda.io/docs/components/modeler/feel/what-is-feel/)
- [Apache Flink CEP](https://nightlies.apache.org/flink/flink-docs-stable/docs/libs/cep/)
- [TimescaleDB 连续聚合](https://docs.timescale.com/use-timescale/latest/continuous-aggregates/)
