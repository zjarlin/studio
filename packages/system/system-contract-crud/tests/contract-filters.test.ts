/**
 * `contract-filters.ts` 的**判据层**用例：逐属性 `filterKindOf` + `contractFiltersOf`
 * 的全部可观测行为（不连库的那一半）。
 *
 * ## 为什么这一份必须逐属性断言，而不是抽查几种 kind
 *
 * `filterKindOf()` 的输入只有三样：契约的 `type` / `format` / `arrayItemType`、
 * 库侧**有没有这一列**、以及「它是不是某个关联的 id 视图」。三样里有两样在契约
 * 里长得完全一样：
 *
 * | 长得一样的一对 | 真实判据 | 猜错的症状 |
 * | --- | --- | --- |
 * | `iotDriverBinding.configuration` / `iotThingBinding.configuration` | `jsonAny` / `jsonEquals` | 前者该收 `1`、后者该 400；猜反一处就有一处静默错 |
 * | `iotDeviceEvent.deviceId` / `iotDeviceData.deviceId` | `longStrict` / `long` | `"null"` 该 400 的变成跳过（筛选没生效，无声） |
 * | `iotAlertConfig.receiveTypes` / `sceneRuleIds` | 都有 `jsonb` 列 | 前者过滤、后者按无列 `List<long>` 跳过；见下面「两处容易按表结构猜反的属性」 |
 * | `mailLog.params` / `mailTemplate.params` | `LinkedHashMap` / `List<String>` | 同名属性、判据相反 |
 *
 * 所以期望表是**逐模型逐属性**列出来的（18 个模型、292 个契约属性），而不是
 * 「挑几个代表」。表里每一行都是一条实测口径：猜错的症状是「这一位静默不过滤」，
 * 在前端表现为「筛选没生效」—— 没有报错、没有日志、没有 500。
 *
 * ## 期望值的来源
 *
 * 主来源是 JVM 侧那轮形状矩阵台账（`/tmp/entitykinds.json`、`/tmp/probe13.py`）：
 * 13 个模型 × 每个属性 × 11 种形状（`1` / `"1"` / `"zzzz"` / `true` / `null` / `[]` /
 * `[1]` / `{}` / `{"a":1}` / `"null"` / `""`），212 个属性 × 11 + 18 次空体基线
 * = 2350 次 `list-by-condition`。
 *
 * 剩下 **69 个属性（5 个模型）在 JVM 上测不出来**，它们的判据只能按
 * 「有列 + 契约 `type`」的规则推，不当成实测结论用：
 *
 * | 模型 | JVM 的回应 | 原因 |
 * | --- | --- | --- |
 * | `iotRule` / `iotThingModel` / `iotThingBinding` | 500 | 读侧 `JacksonScalarProvider` 解不出标量（`IotRuleExpression` 缺 `type` 判别位 / `IotThingProtocolSpec` 的 `modbus` 构造不出） |
 * | `iotSceneRule` | 500 | 同上（`triggers` 的标量读回：`List<IotSceneRuleTrigger>` 收不了对象） |
 * | `storedFile` | 404 | 这条基址**没有** `list-by-condition`（`TABLE_SCOPE` 只留 `page` + `delete`） |
 *
 * 这 69 行在下面用「按规则推」标出来（不是每一行都标，只标判据类型无法由
 * 「有列 + `type`」唯一确定的那些）；它们若与 JVM 的真实意图不符，症状同样是
 * 「筛选没生效」而不是报错，所以修之前要先把那 5 个模型的读侧 500 解决掉。
 *
 * ## 两处容易按表结构猜反的属性
 *
 * `iotAlertConfig.sceneRuleIds` 库里有 `scene_rule_ids jsonb` 列，但 JVM 实体没有
 * 映射这一列，而是把它当无列的 `List<long>` 关联 id 视图。因此 `list-by-condition`
 * 只校验数组形状、不生成 WHERE，与 `pushRecipientIds` 逐格同形：
 *
 * ```
 * {"sceneRuleIds":[]}   → 200，回全量 25 行（不过滤）
 * {"sceneRuleIds":[1]}  → 200，回全量 25 行（不过滤）
 * {"sceneRuleIds":null} → 400 `请求体格式错误`
 * ```
 *
 * 判据由 `FILTER_KIND_OVERRIDES` 显式指名，不能按「库里有列」推成 `jsonArray`。
 *
 * 关联属性（`updater` / `creator` / `device` / `processor` / `account` / `template` /
 * `thingModel` / `protocol`）都接受对象或显式 `null`，两者都不生成 WHERE。JVM 在
 * 34 个位置上实测 `{"…":null}` 回 200 与全量；标量、数组才是 400。
 *
 * ## 为什么不连库
 *
 * 这一层是**纯函数**：请求体 → `TableFilter[]`。连库只会把「判据错了」和
 * 「SQL 写错了」两种故障混在一起，而后者已有 `contract-read` 那一族用例守着。
 * 但期望表本身依赖「库侧有没有这一列」，所以 `catalog` 仍然要由真库那份
 * 装配夹具给（`openContractPostgres` + `loadContractCrudCatalog`），不能手搓。
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { parseJsonPreservingIntegers } from '@zjarlin/platform-wire/backend'
import { MIGRATION_BUNDLES } from '../../../../../backend-ts/generated/migrations.bundle.ts'
import {
  conditionsOf,
  contractFiltersOf,
  filtersOf,
  filterKindOf,
  loadContractCrudCatalog,
} from '../backend/index.ts'
import type { ContractCrudCatalog, ContractCrudSpec, ContractProperty } from '../backend/index.ts'
import { filterKindsOf, type ContractFilterKind } from '../backend/model/contract-filters.ts'
import { openContractPostgres, type ContractDatabase } from './support/postgres.ts'
import { specOf } from './support/harness.ts'

/**
 * `beforeAll` 的超时：**建空库 + 跑 422 条迁移**。
 *
 * 空载约 17 秒，但这一层是**纯函数**用例，`beforeAll` 唯一的重活就是迁移；
 * 宿主机满载时（多个任务并行跑同包用例，实测 24 核负载 14）它会拖到 3 分钟以上，
 * 卡在 `180_000` 上只会得到一句 `a beforeEach/afterEach hook timed out`——
 * 看上去像用例坏了，其实只是排队。给到 10 分钟，让「慢」与「挂」区分得开。
 */
const HOOK_TIMEOUT_MS = 600_000

let database: ContractDatabase
let catalog: ContractCrudCatalog

beforeAll(async () => {
  // 只查表结构，但仍然走「建库 + 全链迁移」：判据的一半输入是
  // `spec.columnTypes`，它与真 DDL 同源，手搓一份等于换一套期望值。
  database = await openContractPostgres(MIGRATION_BUNDLES.postgres)
  catalog = (await loadContractCrudCatalog(database.db)).catalog
}, HOOK_TIMEOUT_MS)

// `dispose()` 要 `drop database … with (force)`：在并行跑本包四个文件（每个各建一个
// 库、各跑 400+ 条迁移）时，这一步实测能到 20~60 秒，而 bun 的钩子默认 5 秒超时 ——
// 症状是整份文件全绿、只有一条 `(unnamed) a beforeEach/afterEach hook timed out`。
// 所以**每个** `afterAll` 都必须显式给超时，不是只给「慢的那个」。
afterAll(async () => {
  await database?.dispose()
}, 600_000)

/** 取一个模型的规格（缺了就是装配事故，`specOf` 自己抛）。 */
function spec(modelCode: string): ContractCrudSpec {
  return specOf(catalog, modelCode)
}

/** 一个请求体 → 一组判据（这一层是纯函数，不碰库）。 */
function filters(modelCode: string, body: Readonly<Record<string, unknown>>) {
  return contractFiltersOf(spec(modelCode), body)
}

/** 一个查询串 → 一组判据：走 `?param=` 的 `filtersOf`，与请求体是两套强转。 */
function queryFilters(modelCode: string, query: string) {
  return filtersOf(spec(modelCode), conditionsOf(new URLSearchParams(query)), null)
}

/**
 * 断言 400，并**同时**钉住文案、`kind` 与 `status`。
 *
 * 只写 `toThrow()` 是不够的：它是包含匹配，且这两个字段是路由层直接读来给 HTTP
 * 码与错误信封的（不在这里翻一次）。文案又是前端分支的依据，所以再钉一次相等。
 */
function expect400(run: () => unknown, message: string): void {
  expect(() => run()).toThrow(message)
  let thrown: unknown = null
  try {
    run()
  } catch (error) {
    thrown = error
  }
  expect(thrown).not.toBeNull()
  expect((thrown as Error).message).toBe(message)
  expect((thrown as { kind?: string }).kind).toBe('validation')
  expect((thrown as { status?: number }).status).toBe(400)
}

/**
 * 「模型.属性 → 判据种类」的期望表。
 *
 * 键写成 `模型码.属性名`（而不是按模型嵌套）：逐属性 diff 时一眼能看出是哪一格错，
 * 而 `iotDeviceData.deviceId` 与 `iotDeviceEvent.deviceId` 这种同名列放在两层嵌套里
 * 反而容易看串行。
 */
const EXPECTED_FILTER_KINDS: Readonly<Record<string, ContractFilterKind>> = {
  // ── iotAlertConfig（18 个契约属性）
  'iotAlertConfig.id': 'long',
  'iotAlertConfig.createTime': 'datetime',
  'iotAlertConfig.updateTime': 'datetime',
  'iotAlertConfig.updater': 'association', // bigint 列上的 @ManyToOne：有列、但不过滤（只校验能读成对象）
  'iotAlertConfig.creator': 'association', // 同上
  'iotAlertConfig.tenantId': 'long', // 普通 Long（不是 id 视图）
  'iotAlertConfig.deleted': 'int',
  'iotAlertConfig.status': 'int',
  'iotAlertConfig.name': 'text',
  'iotAlertConfig.description': 'text',
  'iotAlertConfig.level': 'int',
  'iotAlertConfig.receiveTypes': 'jsonArray', // jsonb 上的 List<Integer>：`[]` 命中 0 行、整体 null 跳过
  'iotAlertConfig.smsTemplateCode': 'text',
  'iotAlertConfig.mailTemplateCode': 'text',
  'iotAlertConfig.notifyTemplateCode': 'text',
  'iotAlertConfig.sceneRuleIds': 'longlist', // 库里虽有 jsonb 列，JVM 实体未映射它：按无列 List<long> 处理
  'iotAlertConfig.pushRecipients': 'associationlist', // 无列的关联列表：`[]`/null 跳过、元素必须是对象
  'iotAlertConfig.pushRecipientIds': 'longlist', // 无列的 List<long>（原始类型）：只校验形状，整体 null 是 400
  // ── iotDeviceCommandLog（16 个契约属性）
  'iotDeviceCommandLog.id': 'long',
  'iotDeviceCommandLog.createTime': 'datetime',
  'iotDeviceCommandLog.updateTime': 'datetime',
  'iotDeviceCommandLog.updater': 'association',
  'iotDeviceCommandLog.creator': 'association',
  'iotDeviceCommandLog.deleted': 'int',
  'iotDeviceCommandLog.errorMessage': 'text',
  'iotDeviceCommandLog.protocolType': 'text',
  'iotDeviceCommandLog.requestParams': 'text',
  'iotDeviceCommandLog.responseResult': 'text',
  'iotDeviceCommandLog.success': 'boolean',
  'iotDeviceCommandLog.tenantId': 'long',
  'iotDeviceCommandLog.device': 'association',
  'iotDeviceCommandLog.deviceId': 'longStrict', // @IdView long（原始类型）：`"null"`/`""` 是 400
  'iotDeviceCommandLog.thingModel': 'association',
  'iotDeviceCommandLog.thingModelId': 'longStrict', // 同上
  // ── iotDeviceData（8 个契约属性）
  'iotDeviceData.id': 'long',
  'iotDeviceData.createTime': 'datetime',
  'iotDeviceData.updateTime': 'datetime',
  'iotDeviceData.deviceId': 'long', // ★ 同名属性的反例：这里没有 referenceProperty，所以是普通 Long（`"null"`/`""` 跳过）
  'iotDeviceData.attributeKey': 'text',
  'iotDeviceData.attributeValue': 'text',
  'iotDeviceData.description': 'text',
  'iotDeviceData.uploadTime': 'datetime',
  // ── iotDeviceEvent（13 个契约属性）
  'iotDeviceEvent.id': 'long',
  'iotDeviceEvent.createTime': 'datetime',
  'iotDeviceEvent.updateTime': 'datetime',
  'iotDeviceEvent.updater': 'association',
  'iotDeviceEvent.creator': 'association',
  'iotDeviceEvent.deleted': 'int',
  'iotDeviceEvent.description': 'text',
  'iotDeviceEvent.eventContent': 'text',
  'iotDeviceEvent.eventTime': 'datetime',
  'iotDeviceEvent.eventType': 'text',
  'iotDeviceEvent.tenantId': 'long',
  'iotDeviceEvent.device': 'association', // 无列的关联：不过滤
  'iotDeviceEvent.deviceId': 'longStrict', // 同上
  // ── iotDriverBinding（12 个契约属性）
  'iotDriverBinding.id': 'long',
  'iotDriverBinding.createTime': 'datetime',
  'iotDriverBinding.updateTime': 'datetime',
  'iotDriverBinding.updater': 'association',
  'iotDriverBinding.creator': 'association',
  'iotDriverBinding.tenantId': 'long',
  'iotDriverBinding.deleted': 'int',
  'iotDriverBinding.status': 'int',
  'iotDriverBinding.ownerNodeId': 'long',
  'iotDriverBinding.capabilityKey': 'text',
  'iotDriverBinding.capabilityVersion': 'text',
  'iotDriverBinding.configuration': 'jsonAny', // ★ 唯一的 jsonAny：库列是裸 Object，任意 JSON 都收
  // ── iotFaultAlarm（29 个契约属性）
  'iotFaultAlarm.id': 'long',
  'iotFaultAlarm.createTime': 'datetime',
  'iotFaultAlarm.updateTime': 'datetime',
  'iotFaultAlarm.updater': 'association',
  'iotFaultAlarm.creator': 'association',
  'iotFaultAlarm.tenantId': 'long',
  'iotFaultAlarm.deleted': 'int',
  'iotFaultAlarm.alarmContent': 'text',
  'iotFaultAlarm.alarmLevel': 'text',
  'iotFaultAlarm.alarmStatus': 'text',
  'iotFaultAlarm.alarmTime': 'datetime',
  'iotFaultAlarm.alarmType': 'text',
  'iotFaultAlarm.faultType': 'text',
  'iotFaultAlarm.metricCode': 'text',
  'iotFaultAlarm.metricName': 'text',
  'iotFaultAlarm.metricValue': 'text',
  'iotFaultAlarm.processDescription': 'text',
  'iotFaultAlarm.processStatus': 'text',
  'iotFaultAlarm.processTime': 'datetime',
  'iotFaultAlarm.recoverTime': 'datetime',
  'iotFaultAlarm.remark': 'text',
  'iotFaultAlarm.ruleCode': 'text',
  'iotFaultAlarm.ruleName': 'text',
  'iotFaultAlarm.thresholdValue': 'text',
  'iotFaultAlarm.triggerSource': 'text',
  'iotFaultAlarm.device': 'association',
  'iotFaultAlarm.deviceId': 'longStrict', // 同上（id 视图）
  'iotFaultAlarm.processor': 'association',
  'iotFaultAlarm.processorId': 'longStrict', // 同上：目标模型是 systemUser，名字猜不出来
  // ── iotProtocol（17 个契约属性）
  'iotProtocol.id': 'long',
  'iotProtocol.createTime': 'datetime',
  'iotProtocol.updateTime': 'datetime',
  'iotProtocol.updater': 'association',
  'iotProtocol.creator': 'association',
  'iotProtocol.deleted': 'int',
  'iotProtocol.config': 'text',
  'iotProtocol.name': 'text',
  'iotProtocol.protocolKey': 'text',
  'iotProtocol.protocolType': 'int',
  'iotProtocol.builtin': 'boolean',
  'iotProtocol.protocolCategory': 'text',
  'iotProtocol.boundedContext': 'text',
  'iotProtocol.communicationModel': 'text',
  'iotProtocol.pointTerm': 'text',
  'iotProtocol.addressTerm': 'text',
  'iotProtocol.description': 'text',
  // ── iotProtocolField（19 个契约属性）
  'iotProtocolField.id': 'long',
  'iotProtocolField.createTime': 'datetime',
  'iotProtocolField.updateTime': 'datetime',
  'iotProtocolField.updater': 'association',
  'iotProtocolField.creator': 'association',
  'iotProtocolField.deleted': 'int',
  'iotProtocolField.protocolId': 'long', // 普通 Long：`"null"`/`""` 是「没提交」
  'iotProtocolField.fieldGroup': 'text',
  'iotProtocolField.fieldKey': 'text',
  'iotProtocolField.label': 'text',
  'iotProtocolField.term': 'text',
  'iotProtocolField.dataType': 'text',
  'iotProtocolField.required': 'boolean',
  'iotProtocolField.defaultValue': 'text',
  'iotProtocolField.valueRange': 'text',
  'iotProtocolField.howToFill': 'text',
  'iotProtocolField.pitfall': 'text',
  'iotProtocolField.sortNo': 'int',
  'iotProtocolField.protocol': 'association',
  // ── iotPushRecipient（11 个契约属性）
  'iotPushRecipient.id': 'long',
  'iotPushRecipient.createTime': 'datetime',
  'iotPushRecipient.updateTime': 'datetime',
  'iotPushRecipient.updater': 'association',
  'iotPushRecipient.creator': 'association',
  'iotPushRecipient.tenantId': 'long',
  'iotPushRecipient.deleted': 'int',
  'iotPushRecipient.status': 'int',
  'iotPushRecipient.name': 'text',
  'iotPushRecipient.email': 'text',
  'iotPushRecipient.mobile': 'text',
  // ── powerFaultPrediction（31 个契约属性）
  'powerFaultPrediction.id': 'long',
  'powerFaultPrediction.createTime': 'datetime',
  'powerFaultPrediction.updateTime': 'datetime',
  'powerFaultPrediction.updater': 'association',
  'powerFaultPrediction.creator': 'association',
  'powerFaultPrediction.deleted': 'int',
  'powerFaultPrediction.algorithmModel': 'text',
  'powerFaultPrediction.algorithmVersion': 'text',
  'powerFaultPrediction.confidence': 'double',
  'powerFaultPrediction.expectedFaultTime': 'datetime',
  'powerFaultPrediction.featureSummary': 'text',
  'powerFaultPrediction.predictedFaultType': 'text',
  'powerFaultPrediction.predictionCode': 'text',
  'powerFaultPrediction.predictionContent': 'text',
  'powerFaultPrediction.predictionLevel': 'text',
  'powerFaultPrediction.predictionStatus': 'text',
  'powerFaultPrediction.predictionTime': 'datetime',
  'powerFaultPrediction.predictionType': 'text',
  'powerFaultPrediction.predictionWindow': 'text',
  'powerFaultPrediction.processDescription': 'text',
  'powerFaultPrediction.processStatus': 'text',
  'powerFaultPrediction.processTime': 'datetime',
  'powerFaultPrediction.rawResultJson': 'text',
  'powerFaultPrediction.remark': 'text',
  'powerFaultPrediction.riskScore': 'double',
  'powerFaultPrediction.suggestion': 'text',
  'powerFaultPrediction.tenantId': 'long',
  'powerFaultPrediction.device': 'association',
  'powerFaultPrediction.deviceId': 'longStrict',
  'powerFaultPrediction.processor': 'association',
  'powerFaultPrediction.processorId': 'longStrict',
  // ── iotRule（12 个契约属性）
  // ⚠️ 下面整段「按规则推」：JVM 的 `list-by-condition` 在这些表上恒 500
  // （读侧 `JacksonScalarProvider` 解不出 `IotRuleExpression`，缺 `type` 判别位），
  // 所以这一段的 kind 没有实测背书。
  'iotRule.id': 'long',
  'iotRule.createTime': 'datetime',
  'iotRule.updateTime': 'datetime',
  'iotRule.updater': 'association',
  'iotRule.creator': 'association',
  'iotRule.deleted': 'int',
  'iotRule.remark': 'text',
  'iotRule.ruleName': 'text',
  'iotRule.status': 'int',
  'iotRule.tenantId': 'long',
  'iotRule.triggerWhen': 'jsonEquals',
  'iotRule.disableWhen': 'jsonEquals',
  // ── iotSceneRule（13 个契约属性）
  // ⚠️ 整段「按规则推」：JVM 恒 500（`triggers` 的标量读回失败）。下面两条
  // `jsonArrayList` 按「有列 + arrayItemType=object」推，实测不可得。
  'iotSceneRule.id': 'long',
  'iotSceneRule.createTime': 'datetime',
  'iotSceneRule.updateTime': 'datetime',
  'iotSceneRule.updater': 'association',
  'iotSceneRule.creator': 'association',
  'iotSceneRule.tenantId': 'long',
  'iotSceneRule.deleted': 'int',
  'iotSceneRule.status': 'int',
  'iotSceneRule.name': 'text',
  'iotSceneRule.description': 'text',
  'iotSceneRule.lastTriggerTime': 'datetime',
  'iotSceneRule.triggers': 'jsonArrayList', // List<对象> 落在 jsonb 列上：只收数组、整体比较
  'iotSceneRule.actions': 'jsonArrayList', // 同上
  // ── iotThingBinding（15 个契约属性）
  // ⚠️ 整段「按规则推」：JVM 恒 500（`IotThingProtocolSpec` 的 `modbus` 构造不出）。
  // 唯独 `configuration` 那一行有源码注释的实测背书（`{"configuration":1}` 是 400），
  // 与 `iotDriverBinding.configuration` 的 jsonAny 成对，见下面那条注释。
  'iotThingBinding.id': 'long',
  'iotThingBinding.createTime': 'datetime',
  'iotThingBinding.updateTime': 'datetime',
  'iotThingBinding.updater': 'association',
  'iotThingBinding.creator': 'association',
  'iotThingBinding.tenantId': 'long',
  'iotThingBinding.deleted': 'int',
  'iotThingBinding.status': 'int',
  'iotThingBinding.ownerNodeId': 'long',
  'iotThingBinding.connectionBindingId': 'long',
  'iotThingBinding.capabilityKey': 'text',
  'iotThingBinding.capabilityVersion': 'text',
  // ★ 与 `iotDriverBinding.configuration` 同名同类型，但它是 `LinkedHashMap`（只收对象）：
  // 这一对是整份 `CONFIGURATION_ANY_JSON` 例外表的理由，改一边必须同时改另一边。
  'iotThingBinding.configuration': 'jsonEquals',
  'iotThingBinding.thingModel': 'association',
  'iotThingBinding.thingModelId': 'longStrict', // 同上
  // ── iotThingModel（17 个契约属性）
  // ⚠️ 整段「按规则推」：JVM 恒 500（同上），4 个 `*Spec` 的 jsonEquals 没有实测背书。

  'iotThingModel.id': 'long',
  'iotThingModel.createTime': 'datetime',
  'iotThingModel.updateTime': 'datetime',
  'iotThingModel.updater': 'association',
  'iotThingModel.creator': 'association',
  'iotThingModel.deleted': 'int',
  'iotThingModel.accessMode': 'text',
  'iotThingModel.dataType': 'text',
  'iotThingModel.description': 'text',
  'iotThingModel.identifier': 'text',
  'iotThingModel.name': 'text',
  'iotThingModel.type': 'text',
  'iotThingModel.unit': 'text',
  'iotThingModel.protocolSpec': 'jsonEquals',
  'iotThingModel.eventSpec': 'jsonEquals',
  'iotThingModel.serviceSpec': 'jsonEquals',
  'iotThingModel.propertySpec': 'jsonEquals',
  // ── mailAccount（12 个契约属性）
  'mailAccount.id': 'long',
  'mailAccount.createTime': 'datetime',
  'mailAccount.updateTime': 'datetime',
  'mailAccount.updater': 'association',
  'mailAccount.creator': 'association',
  'mailAccount.host': 'text',
  'mailAccount.mail': 'text',
  'mailAccount.password': 'text',
  'mailAccount.port': 'int',
  'mailAccount.sslEnable': 'boolean',
  'mailAccount.starttlsEnable': 'boolean',
  'mailAccount.username': 'text',
  // ── mailLog（22 个契约属性）
  'mailLog.id': 'long',
  'mailLog.createTime': 'datetime',
  'mailLog.updateTime': 'datetime',
  'mailLog.updater': 'association',
  'mailLog.creator': 'association',
  'mailLog.content': 'text',
  'mailLog.fromMail': 'text',
  'mailLog.sendException': 'text',
  'mailLog.sendMessageId': 'text',
  'mailLog.sendStatus': 'int',
  'mailLog.sendTime': 'datetime',
  'mailLog.title': 'text',
  'mailLog.userId': 'long',
  'mailLog.userType': 'int',
  'mailLog.toMails': 'jsonArray', // jsonb 上的 List<String>：有序等值
  'mailLog.ccMails': 'jsonArray',
  'mailLog.bccMails': 'jsonArray',
  'mailLog.params': 'jsonEquals', // LinkedHashMap：`{"params":1}` 在 JVM 上是 400（与 driverBinding.configuration 相反）
  'mailLog.account': 'association',
  'mailLog.accountId': 'longStrict', // 同上
  'mailLog.template': 'association',
  'mailLog.templateId': 'longStrict', // 同上
  // ── mailTemplate（15 个契约属性）
  'mailTemplate.id': 'long',
  'mailTemplate.createTime': 'datetime',
  'mailTemplate.updateTime': 'datetime',
  'mailTemplate.updater': 'association',
  'mailTemplate.creator': 'association',
  'mailTemplate.code': 'text',
  'mailTemplate.content': 'text',
  'mailTemplate.name': 'text',
  'mailTemplate.nickname': 'text',
  'mailTemplate.remark': 'text',
  'mailTemplate.status': 'int',
  'mailTemplate.title': 'text',
  'mailTemplate.params': 'jsonArray', // 与 mailLog.params 同名，但这里是 List<String>（jsonb 列）
  'mailTemplate.account': 'association',
  'mailTemplate.accountId': 'longStrict', // 同上
  // ── storedFile（12 个契约属性）
  // ⚠️ 整段「按规则推」：这条基址在 JVM 上**没有** `list-by-condition`（404），
  // 所以 `url: skip` 是按「契约有、库里无列」推出来的，不是实测回来的。
  'storedFile.id': 'long',
  'storedFile.createTime': 'datetime',
  'storedFile.updateTime': 'datetime',
  'storedFile.updater': 'association',
  'storedFile.creator': 'association',
  'storedFile.name': 'text',
  'storedFile.path': 'text',
  'storedFile.size': 'int',
  'storedFile.type': 'text',
  'storedFile.publicAccess': 'boolean',
  'storedFile.contentSha256': 'text',
  'storedFile.url': 'skip', // ★ 唯一的 skip：无列、连形状都不校验
}

/** 15 种判据（与 {@link ContractFilterKind} 的联合成员一一对应）。 */
const ALL_KINDS: readonly ContractFilterKind[] = [
  'int', 'long', 'longStrict', 'datetime', 'boolean', 'text', 'skip',
  'double', 'jsonEquals', 'jsonAny', 'jsonArrayList', 'association', 'jsonArray',
  'longlist', 'associationlist',
]

describe('逐属性判据（filterKindOf）', () => {
  test('期望表覆盖 18 个模型 × 每一个契约属性：不多一个、也不少一个', () => {
    expect(catalog.size).toBe(18)
    const seen = new Set<string>()
    for (const modelCode of catalog.keys()) {
      const contract = spec(modelCode)
      const keys = contract.properties.map((property) => `${modelCode}.${property.name}`)
      // 数量先对一遍：属性表本身变了（契约升级）时，这条会先红，
      // 而不是让下面那条 `toEqual` 甩出一份 292 行的 diff。
      expect(keys.length).toBe(
        Object.keys(EXPECTED_FILTER_KINDS).filter((key) => key.startsWith(`${modelCode}.`)).length,
      )
      for (const key of keys) seen.add(key)
    }
    // 反向：期望表里不能有「库里不存在的属性」（改名 / 删列后残留的行）。
    expect([...seen].sort()).toEqual(Object.keys(EXPECTED_FILTER_KINDS).sort())
    // 292 是「当前契约快照」的实测行数；它变了说明契约动了，值得看一眼。
    expect(seen.size).toBe(292)
  })

  test('每一格的 kind 与期望表一致', () => {
    const mismatched: string[] = []
    for (const modelCode of catalog.keys()) {
      const contract = spec(modelCode)
      for (const property of contract.properties) {
        const expected = EXPECTED_FILTER_KINDS[`${modelCode}.${property.name}`]
        const actual = filterKindOf(contract, property)
        if (actual !== expected) {
          mismatched.push(`${modelCode}.${property.name}: 期望 ${expected} / 实际 ${actual}`)
        }
      }
    }
    expect(mismatched).toEqual([])
  })

  test('15 种 kind 每种至少有一个实例（漏一种就等于漏一条分支）', () => {
    expect(ALL_KINDS.length).toBe(15)
    const covered = new Set(Object.values(EXPECTED_FILTER_KINDS))
    // 反过来报「表里出现了 ALL_KINDS 之外的种类」：新增一支却忘了补这张表时，
    // `filterKindOf` 的返回类型会先编译失败，这里是第二道闸。
    expect([...covered].filter((kind) => !ALL_KINDS.includes(kind))).toEqual([])
    expect([...ALL_KINDS].filter((kind) => !covered.has(kind))).toEqual([])
  })

  test('`filterKindsOf` 与逐属性 `filterKindOf` 一致（两条出口不许漂移）', () => {
    for (const modelCode of catalog.keys()) {
      const contract = spec(modelCode)
      const kinds = filterKindsOf(contract)
      expect(kinds.size).toBe(contract.properties.length)
      for (const property of contract.properties) {
        expect(kinds.get(property.name)).toBe(filterKindOf(contract, property))
      }
    }
  })

  test('同名属性在两个模型上判据相反 —— 按名字猜一定会错', () => {
    // `configuration` 这一对是整份文件头强调的例外：同为 `type: object`、同在
    // `jsonb` 列上，一个收任意 JSON、一个只收对象。
    expect(EXPECTED_FILTER_KINDS['iotDriverBinding.configuration']).toBe('jsonAny')
    expect(EXPECTED_FILTER_KINDS['iotThingBinding.configuration']).toBe('jsonEquals')
    // `deviceId` 这一对：有没有 `referencePropertyName`（id 视图）决定 `"null"` 是 400 还是跳过。
    expect(EXPECTED_FILTER_KINDS['iotDeviceEvent.deviceId']).toBe('longStrict')
    expect(EXPECTED_FILTER_KINDS['iotDeviceData.deviceId']).toBe('long')
    // `params` 这一对：`LinkedHashMap` 与 `List<String>`。
    expect(EXPECTED_FILTER_KINDS['mailLog.params']).toBe('jsonEquals')
    expect(EXPECTED_FILTER_KINDS['mailTemplate.params']).toBe('jsonArray')
  })

  test('11 个 `@IdView long` 全部 longStrict，普通 Long 一律 long', () => {
    const strict = Object.entries(EXPECTED_FILTER_KINDS)
      .filter(([, kind]) => kind === 'longStrict')
      .map(([key]) => key)
      .sort()
    // 逐条点名而不是只断数量：少一个「该 400 的」就少一条 400。
    expect(strict).toEqual([
      'iotDeviceCommandLog.deviceId',
      'iotDeviceCommandLog.thingModelId',
      'iotDeviceEvent.deviceId',
      'iotFaultAlarm.deviceId',
      'iotFaultAlarm.processorId',
      'iotThingBinding.thingModelId',
      'mailLog.accountId',
      'mailLog.templateId',
      'mailTemplate.accountId',
      'powerFaultPrediction.deviceId',
      'powerFaultPrediction.processorId',
    ])
    // 三个成对的反例：名字里有 id、但不是 id 视图。
    expect(EXPECTED_FILTER_KINDS['iotProtocolField.protocolId']).toBe('long')
    expect(EXPECTED_FILTER_KINDS['iotAlertConfig.tenantId']).toBe('long')
    expect(EXPECTED_FILTER_KINDS['mailLog.userId']).toBe('long')
  })

  test('唯一的 `skip` 是 `storedFile.url`（契约有、库里没有这一列）', () => {
    const skipped = Object.entries(EXPECTED_FILTER_KINDS)
      .filter(([, kind]) => kind === 'skip')
      .map(([key]) => key)
    expect(skipped).toEqual(['storedFile.url'])
  })

  test('契约出现新 `type` 时抛，而不是静默按「不过滤」处理', () => {
    // 猜错的症状是「这一位静默不过滤」：前端只看到「筛选没生效」，
    // 没有报错也没有日志。所以这一支必须**响亮**失败。
    const bogus: ContractProperty = {
      name: 'weird', type: 'file', format: null, required: false, identifier: false,
      createWritable: true, updateWritable: true, dictionaryCode: null,
      referenceTarget: null, referenceProperty: null, arrayItemType: null,
      label: null, orderNo: 0, formVisible: false, formControl: null, maxLength: null, enumValues: [],
    }
    expect(() => filterKindOf(spec('iotAlertConfig'), bogus)).toThrow(
      'iotAlertConfig.weird 的契约类型 "file" 没有对应的 list-by-condition 判据',
    )
  })
})

describe('请求体 → 判据（contractFiltersOf）', () => {
  test('契约里没有的键静默忽略（JVM 实测 200 + 全量）', () => {
    expect(filters('iotAlertConfig', { zzzUnknown: 1 })).toEqual([])
    // 未知键夹在已知键中间也不会「替」它报错：忽略完继续看后面的。
    expect400(() => filters('iotAlertConfig', { zzzUnknown: 1, status: 'abc' }), '请求参数 status 格式错误')
  })

  test('遍历顺序就是请求体键序：两个字段都非法时报靠前的那个', () => {
    // 契约里**没有** `sort` 这个属性（`sort` 是 `system-api` 手写模块的字段），
    // 所以这一条用 `iotProtocolField` 的 `sortNo` / `protocolId` 这一对
    // 「都是数字、都能 400」的属性来钉；`status` / `level` 那一对做第二组样本。
    expect400(
      () => filters('iotProtocolField', { sortNo: 'abc', protocolId: 'abc' }),
      '请求参数 sortNo 格式错误',
    )
    expect400(
      () => filters('iotProtocolField', { protocolId: 'abc', sortNo: 'abc' }),
      '请求参数 protocolId 格式错误',
    )
    expect400(
      () => filters('iotAlertConfig', { status: 'abc', level: 'abc' }),
      '请求参数 status 格式错误',
    )
    expect400(
      () => filters('iotAlertConfig', { level: 'abc', status: 'abc' }),
      '请求参数 level 格式错误',
    )
  })

  test('多个合法条件：一条一条按请求体顺序产出，不重排、不合并', () => {
    expect(filters('iotAlertConfig', { tenantId: 2002, status: 1, name: '泵' })).toEqual([
      { kind: 'equals', property: 'tenantId', value: '2002' },
      { kind: 'equals', property: 'status', value: '1' },
      { kind: 'containsRaw', property: 'name', value: '%泵%' },
    ])
  })

  describe('text：`containsRaw`，通配符**不转义**', () => {
    // 这一条与旧协议手写模块（岗位 / 部门）的 `?name=%` 同源：JVM 上
    // `{"name":"%"}` 回 48 行 = `name is not null` 的行数。若这里改用会转义的
    // `contains`，同一个输入在两个模块上会给出不同的行数 —— 没有报错。
    test('`%` / `_` 原样进模式串', () => {
      expect(filters('iotAlertConfig', { name: '%' })).toEqual([
        { kind: 'containsRaw', property: 'name', value: '%%%' },
      ])
      // `_` 是「任意一个字符」的通配符，同样原样进模式串（不转义成 `\_`）。
      expect(filters('iotAlertConfig', { name: '_' })).toEqual([
        { kind: 'containsRaw', property: 'name', value: '%_%' },
      ])
    })

    test('空串与全空白不过滤（Kotlin 的 `isBlank()` 分支）', () => {
      expect(filters('iotAlertConfig', { name: '' })).toEqual([])
      expect(filters('iotAlertConfig', { name: '   ' })).toEqual([])
      expect(filters('iotAlertConfig', { name: null })).toEqual([])
    })

    test('数字 / 布尔按 Jackson 的 `ALLOW_COERCION_OF_SCALARS` 读数，**不 trim**', () => {
      expect(filters('iotAlertConfig', { name: 1 })).toEqual([
        { kind: 'containsRaw', property: 'name', value: '%1%' },
      ])
      expect(filters('iotAlertConfig', { name: true })).toEqual([
        { kind: 'containsRaw', property: 'name', value: '%true%' },
      ])
      // `{"name":"部 "}` 在真库上回 0 行，trim 掉就会变成 9 行 —— 那是把
      // 「用户搜不到」变成「用户搜到了别的」。
      expect(filters('iotAlertConfig', { name: '部 ' })).toEqual([
        { kind: 'containsRaw', property: 'name', value: '%部 %' },
      ])
    })

    test('容器给了标量位置 → 400', () => {
      expect400(() => filters('iotAlertConfig', { name: { a: 1 } }), '请求参数 name 格式错误')
      expect400(() => filters('iotAlertConfig', { name: [1] }), '请求参数 name 格式错误')
    })
  })

  describe('int / long：`"null"` 与 `""` 是「没提交」，非数字 400', () => {
    test('`int`（int32）按 32 位判边界', () => {
      expect(filters('iotAlertConfig', { status: 'null' })).toEqual([])
      expect(filters('iotAlertConfig', { status: '' })).toEqual([])
      expect(filters('iotAlertConfig', { status: null })).toEqual([])
      // `ACCEPT_FLOAT_AS_INT`：JSON 数字截断，字符串里的 `"1.5"` 不截断。
      expect(filters('iotAlertConfig', { status: 1.5 })).toEqual([
        { kind: 'equals', property: 'status', value: '1' },
      ])
      // 越 int32 就是 400 —— 与下面 int64 的同一数值成对，改错位宽会先红这里。
      expect400(() => filters('iotAlertConfig', { status: 2147483648 }), '请求参数 status 格式错误')
      expect400(() => filters('iotAlertConfig', { status: 'abc' }), '请求参数 status 格式错误')
      expect400(() => filters('iotAlertConfig', { status: true }), '请求参数 status 格式错误')
      expect400(() => filters('iotAlertConfig', { status: [] }), '请求参数 status 格式错误')
      expect400(() => filters('iotAlertConfig', { status: {} }), '请求参数 status 格式错误')
    })

    test('`long`（int64）收得下 2^53 之外的值，且按十进制字符串给出（不丢精度）', () => {
      expect(filters('iotAlertConfig', { tenantId: 'null' })).toEqual([])
      expect(filters('iotAlertConfig', { tenantId: '' })).toEqual([])
      expect(filters('iotAlertConfig', { tenantId: 2147483648 })).toEqual([
        { kind: 'equals', property: 'tenantId', value: '2147483648' },
      ])
      // 19 位主键过 `Number` 会丢精度，所以判据的 `value` 是字符串。
      expect(filters('iotAlertConfig', { tenantId: '9007199254740993' })).toEqual([
        { kind: 'equals', property: 'tenantId', value: '9007199254740993' },
      ])
      expect400(
        () => filters('iotAlertConfig', { tenantId: '9223372036854775808' }),
        '请求参数 tenantId 格式错误',
      )
    })
  })

  describe('double：`Double` 的 Jackson 标量反序列化', () => {
    test('数字、十进制字符串与特殊值', () => {
      expect(filters('powerFaultPrediction', { confidence: 1.5 })).toEqual([
        { kind: 'equals', property: 'confidence', value: 1.5 },
      ])
      expect(filters('powerFaultPrediction', { riskScore: ' 2.5 ' })).toEqual([
        { kind: 'equals', property: 'riskScore', value: 2.5 },
      ])
      expect(filters('powerFaultPrediction', { confidence: '1e400' })).toEqual([
        { kind: 'equals', property: 'confidence', value: Number.POSITIVE_INFINITY },
      ])
      expect(filters('powerFaultPrediction', { confidence: '-Infinity' })).toEqual([
        { kind: 'equals', property: 'confidence', value: Number.NEGATIVE_INFINITY },
      ])
      const nan = filters('powerFaultPrediction', { confidence: 'NaN' })
      expect(nan).toHaveLength(1)
      const nanFilter = nan[0]
      expect(nanFilter?.kind).toBe('equals')
      if (nanFilter?.kind !== 'equals') throw new Error('NaN 判据形状错误')
      expect(Number.isNaN(nanFilter.value)).toBe(true)
    })

    test('空串、空白与 `"null"` 都按未提交处理', () => {
      expect(filters('powerFaultPrediction', { confidence: '' })).toEqual([])
      expect(filters('powerFaultPrediction', { confidence: '   ' })).toEqual([])
      expect(filters('powerFaultPrediction', { confidence: ' null ' })).toEqual([])
      expect(filters('powerFaultPrediction', { confidence: null })).toEqual([])
    })

    test('布尔、容器、十六进制浮点与非法文本都是 400', () => {
      expect400(
        () => filters('powerFaultPrediction', { confidence: true }),
        '请求参数 confidence 格式错误',
      )
      expect400(
        () => filters('powerFaultPrediction', { confidence: [] }),
        '请求参数 confidence 格式错误',
      )
      expect400(
        () => filters('powerFaultPrediction', { confidence: {} }),
        '请求参数 confidence 格式错误',
      )
      expect400(
        () => filters('powerFaultPrediction', { confidence: '0x1p3' }),
        '请求参数 confidence 格式错误',
      )
      expect400(
        () => filters('powerFaultPrediction', { confidence: '1d' }),
        '请求参数 confidence 格式错误',
      )
      expect400(
        () => filters('powerFaultPrediction', { confidence: 'abc' }),
        '请求参数 confidence 格式错误',
      )
    })
  })

  describe('longStrict：`@IdView long`（原始类型）对 `"null"` / `""` 报 400', () => {
    // 这是 `FAIL_ON_NULL_FOR_PRIMITIVES` 的直接后果，与 `long` 的差别只有这两格 ——
    // 所以两格都要单独断，只断 `1` 会漏掉整条分支。
    test('`"null"` / `""` 是 400，数字照收', () => {
      expect400(() => filters('iotDeviceEvent', { deviceId: 'null' }), '请求参数 deviceId 格式错误')
      expect400(() => filters('iotDeviceEvent', { deviceId: '' }), '请求参数 deviceId 格式错误')
      expect(filters('iotDeviceEvent', { deviceId: 1 })).toEqual([
        { kind: 'equals', property: 'deviceId', value: '1' },
      ])
      expect400(() => filters('iotDeviceEvent', { deviceId: 'abc' }), '请求参数 deviceId 格式错误')
    })

    test('同名但非 id 视图（`iotDeviceData.deviceId`）对同样的输入是「没提交」', () => {
      // 成对断言：判据来自 `referencePropertyName`，不是属性名里的 `Id`。
      expect(filters('iotDeviceData', { deviceId: 'null' })).toEqual([])
      expect(filters('iotDeviceData', { deviceId: '' })).toEqual([])
    })
  })

  describe('longlist：`List<long>` 无列 —— 只校验形状，从不产出判据', () => {
    test('整体 `null` 走另一句文案：`请求体格式错误`', () => {
      // Jackson 对「`null` 映射到原始类型泛型」抛的异常 `message` 是 `null`，
      // Kotlin 侧落到 `?: "请求体格式错误"` 的兜底句。与下面那条
      // `请求参数 <name> 格式错误` **不是**同一句 —— 混用会让前端分错支。
      expect400(() => filters('iotAlertConfig', { pushRecipientIds: null }), '请求体格式错误')
    })

    test('`[]` / `[1]` / `[null]` / `["null"]` 都是 200 且不过滤（JVM 回全量）', () => {
      expect(filters('iotAlertConfig', { pushRecipientIds: [] })).toEqual([])
      expect(filters('iotAlertConfig', { pushRecipientIds: [1] })).toEqual([])
      expect(filters('iotAlertConfig', { pushRecipientIds: [null] })).toEqual([])
      expect(filters('iotAlertConfig', { pushRecipientIds: ['null'] })).toEqual([])
      // `1.0` 是 JSON 数字 → 截断成 `1`；`"1.0"` 是字符串 → 不截断，400。
      expect(filters('iotAlertConfig', { pushRecipientIds: [1.0] })).toEqual([])
      expect400(
        () => filters('iotAlertConfig', { pushRecipientIds: ['1.0'] }),
        '请求参数 pushRecipientIds 格式错误',
      )
    })

    test('元素是布尔 / 非数组 → 400', () => {
      expect400(
        () => filters('iotAlertConfig', { pushRecipientIds: [true] }),
        '请求参数 pushRecipientIds 格式错误',
      )
      expect400(
        () => filters('iotAlertConfig', { pushRecipientIds: 1 }),
        '请求参数 pushRecipientIds 格式错误',
      )
      expect400(
        () => filters('iotAlertConfig', { pushRecipientIds: { a: 1 } }),
        '请求参数 pushRecipientIds 格式错误',
      )
    })
  })

  describe('association：`@ManyToOne` 不过滤，但形状错了仍然 400', () => {
    test('对象（含空对象）跳过', () => {
      // 「这一位静默不过滤」与「这一位静默被忽略」在代码里长得一样，
      // 而前者让「筛选没生效」变成无声的 —— 所以形状必须逐个校验。
      expect(filters('iotAlertConfig', { updater: {} })).toEqual([])
      expect(filters('iotAlertConfig', { updater: { id: 999999999 } })).toEqual([])
      expect(filters('iotFaultAlarm', { processor: { id: 1 } })).toEqual([])
      expect(filters('mailLog', { template: {} })).toEqual([])
    })

    test('标量 / 数组 / 字符串 → 400', () => {
      expect400(() => filters('iotAlertConfig', { updater: 1 }), '请求参数 updater 格式错误')
      expect400(() => filters('iotAlertConfig', { updater: [] }), '请求参数 updater 格式错误')
      expect400(() => filters('iotAlertConfig', { updater: 'x' }), '请求参数 updater 格式错误')
      expect400(() => filters('iotAlertConfig', { updater: '' }), '请求参数 updater 格式错误')
      expect400(() => filters('iotAlertConfig', { updater: true }), '请求参数 updater 格式错误')
    })

    test('`null` 不过滤', () => {
      // JVM 台账：`{"updater":null}` 回 200 + 全量 25 行（`updater` / `creator` /
      // `device` / `processor` / `account` / `template` / `thingModel` / `protocol`
      // 共 34 个位置一律如此）。这组成对样本同时钉住「`null` 放行、`true` 拒绝」，
      // 防止把 `null` 与其余假值一起判成形状错误。
      expect(filters('iotAlertConfig', { updater: null })).toEqual([])
      expect(filters('iotAlertConfig', { creator: null })).toEqual([])
      expect(filters('iotDeviceEvent', { device: null })).toEqual([])
    })
  })

  describe('associationlist：`List<关联>` 无列 —— `[]` / `null` 跳过，元素必须是对象', () => {
    test('`[]` / `null` / `[null]` / `[{}]` 跳过', () => {
      // `[null]` 在 JVM 上回 200（Jackson 把元素读成 `null` 塞进列表），
      // 而 `[true]` 是 400 —— 两者只差元素类型，必须分开断。
      expect(filters('iotAlertConfig', { pushRecipients: [] })).toEqual([])
      expect(filters('iotAlertConfig', { pushRecipients: null })).toEqual([])
      expect(filters('iotAlertConfig', { pushRecipients: [null] })).toEqual([])
      expect(filters('iotAlertConfig', { pushRecipients: [{}] })).toEqual([])
    })

    test('`[true]` / `[1]` / `[[]]` / 非数组 → 400', () => {
      expect400(
        () => filters('iotAlertConfig', { pushRecipients: [true] }),
        '请求参数 pushRecipients 格式错误',
      )
      expect400(
        () => filters('iotAlertConfig', { pushRecipients: [1] }),
        '请求参数 pushRecipients 格式错误',
      )
      expect400(
        () => filters('iotAlertConfig', { pushRecipients: [[]] }),
        '请求参数 pushRecipients 格式错误',
      )
      expect400(
        () => filters('iotAlertConfig', { pushRecipients: 1 }),
        '请求参数 pushRecipients 格式错误',
      )
      expect400(
        () => filters('iotAlertConfig', { pushRecipients: {} }),
        '请求参数 pushRecipients 格式错误',
      )
    })
  })

  describe('jsonEquals：`LinkedHashMap` 只收对象', () => {
    test('`1` / `"x"` / `true` / `[]` 全是 400（对象位置给了标量）', () => {
      for (const value of [1, 'x', true, []]) {
        expect400(
          () => filters('mailLog', { params: value }),
          '请求参数 params 格式错误',
        )
      }
    })

    test('对象按 `JSON.stringify` 的文本整体等值；`null` 跳过', () => {
      expect(filters('mailLog', { params: { a: 1 } })).toEqual([
        { kind: 'jsonEquals', property: 'params', value: '{"a":1}' },
      ])
      expect(filters('mailLog', { params: {} })).toEqual([
        { kind: 'jsonEquals', property: 'params', value: '{}' },
      ])
      expect(filters('mailLog', { params: null })).toEqual([])
    })

    test('请求体解析树里的 19 位整数按原文进入对象等值', () => {
      const big = '2121000000000000029'
      const body = parseJsonPreservingIntegers(
        `{"params":{"messageId":${big}}}`,
      ) as Readonly<Record<string, unknown>>
      expect(filters('mailLog', body)).toEqual([
        { kind: 'jsonEquals', property: 'params', value: `{"messageId":${big}}` },
      ])
    })

    test('`iotThingBinding.configuration` 与 `mailLog.params` 同判据（成对样本）', () => {
      // 这两条一起断，是为了让「把 jsonAny 的例外放宽成『有列 + object』」这种
      // 改动立刻变红：那样 `iotThingBinding.configuration` 会开始收 `1`。
      expect400(
        () => filters('iotThingBinding', { configuration: 1 }),
        '请求参数 configuration 格式错误',
      )
      expect400(
        () => filters('iotThingBinding', { configuration: [] }),
        '请求参数 configuration 格式错误',
      )
      expect(filters('iotThingBinding', { configuration: { a: 1 } })).toEqual([
        { kind: 'jsonEquals', property: 'configuration', value: '{"a":1}' },
      ])
    })
  })

  describe('jsonAny：唯一的裸 `Object` 列（`iotDriverBinding.configuration`）', () => {
    test('请求体解析树里的 19 位整数按原文进入 JSONB 等值', () => {
      const big = '2121000000000000009'
      const body = parseJsonPreservingIntegers(
        `{"configuration":{"driverId":${big}}}`,
      ) as Readonly<Record<string, unknown>>
      // 值本身已经舍过，旁表仍保留原文。三种 JSONB 判据都必须使用保真序列化，
      // 否则条件会拿 `…000` 去与库里的 `…009` 比较，静默回 0 行。
      expect(JSON.stringify((body.configuration as Record<string, unknown>).driverId))
        .toBe('2121000000000000000')
      expect(filters('iotDriverBinding', body)).toEqual([
        { kind: 'jsonEquals', property: 'configuration', value: `{"driverId":${big}}` },
      ])
    })

    test('任意 JSON 都收，且**真的**按 `jsonb` 等值过滤', () => {
      // 比 `jsonEquals` 宽一格（不要求是对象）、比 `skip` 窄一格（它会过滤）。
      // 三条实测：`{"configuration":1}` / `"zz"` / `{"a":1}` 各命中自己那一行。
      expect(filters('iotDriverBinding', { configuration: 1 })).toEqual([
        { kind: 'jsonEquals', property: 'configuration', value: '1' },
      ])
      expect(filters('iotDriverBinding', { configuration: 'zz' })).toEqual([
        { kind: 'jsonEquals', property: 'configuration', value: '"zz"' },
      ])
      expect(filters('iotDriverBinding', { configuration: { a: 1 } })).toEqual([
        { kind: 'jsonEquals', property: 'configuration', value: '{"a":1}' },
      ])
      expect(filters('iotDriverBinding', { configuration: [1, 2] })).toEqual([
        { kind: 'jsonEquals', property: 'configuration', value: '[1,2]' },
      ])
      // 只有 `null` 走「没提交」（与所有 kind 一致）。
      expect(filters('iotDriverBinding', { configuration: null })).toEqual([])
    })
  })

  describe('jsonArrayList：`List<对象>` 落在 jsonb 列上 —— 只收数组、整体比较', () => {
    test('数组元素里的 19 位整数同样保留原文', () => {
      const big = '2121000000000000019'
      const body = parseJsonPreservingIntegers(
        `{"triggers":[{"sceneRuleId":${big}}]}`,
      ) as Readonly<Record<string, unknown>>
      expect(filters('iotSceneRule', body)).toEqual([
        { kind: 'jsonEquals', property: 'triggers', value: `[{"sceneRuleId":${big}}]` },
      ])
    })

    test('非数组 400，数组整体比较', () => {
      expect400(() => filters('iotSceneRule', { triggers: {} }), '请求参数 triggers 格式错误')
      expect400(() => filters('iotSceneRule', { actions: 1 }), '请求参数 actions 格式错误')
      expect(filters('iotSceneRule', { triggers: [] })).toEqual([
        { kind: 'jsonEquals', property: 'triggers', value: '[]' },
      ])
      // 元素形状与 JVM 一致地宽松（该模型在 JVM 上恒 500，台账记「按意图实现」）。
      expect(filters('iotSceneRule', { triggers: [{ a: 1 }] })).toEqual([
        { kind: 'jsonEquals', property: 'triggers', value: '[{"a":1}]' },
      ])
      expect(filters('iotSceneRule', { triggers: null })).toEqual([])
    })
  })

  describe('jsonArray：`List<Integer>` / `List<String>` —— 有序等值，元素各自强转', () => {
    test('整数元素：数字截断、字符串不截断、`null` 保留成 `null`', () => {
      expect(filters('iotAlertConfig', { receiveTypes: [1, 2] })).toEqual([
        { kind: 'jsonArray', property: 'receiveTypes', value: '[1,2]' },
      ])
      expect(filters('iotAlertConfig', { receiveTypes: [] })).toEqual([
        { kind: 'jsonArray', property: 'receiveTypes', value: '[]' },
      ])
      // 数字 `1.0` 归一成 `1`（`jsonb` 也这么归一），字符串 `"1.0"` 不截断 → 400。
      expect(filters('iotAlertConfig', { receiveTypes: [1.0] })).toEqual([
        { kind: 'jsonArray', property: 'receiveTypes', value: '[1]' },
      ])
      expect(filters('iotAlertConfig', { receiveTypes: ['1'] })).toEqual([
        { kind: 'jsonArray', property: 'receiveTypes', value: '[1]' },
      ])
      expect400(
        () => filters('iotAlertConfig', { receiveTypes: ['1.0'] }),
        '请求参数 receiveTypes 格式错误',
      )
      // 集合里多一个 `null` 就与任何真实行不等（实测回 0 行），所以保留成 `null`。
      expect(filters('iotAlertConfig', { receiveTypes: [null] })).toEqual([
        { kind: 'jsonArray', property: 'receiveTypes', value: '[null]' },
      ])
      expect(filters('iotAlertConfig', { receiveTypes: null })).toEqual([])
    })

    test('字符串元素：不 trim、数字/布尔按 token 原文转', () => {
      expect(filters('mailLog', { toMails: ['a@x'] })).toEqual([
        { kind: 'jsonArray', property: 'toMails', value: '["a@x"]' },
      ])
      expect(filters('mailLog', { toMails: ['a', 1, true] })).toEqual([
        { kind: 'jsonArray', property: 'toMails', value: '["a","1","true"]' },
      ])
      expect(filters('mailTemplate', { params: ['a', 1, true] })).toEqual([
        { kind: 'jsonArray', property: 'params', value: '["a","1","true"]' },
      ])
    })

    test('标量 → 400（数组位置给了标量）', () => {
      expect400(
        () => filters('iotAlertConfig', { receiveTypes: 'x' }),
        '请求参数 receiveTypes 格式错误',
      )
      expect400(() => filters('mailTemplate', { params: 1 }), '请求参数 params 格式错误')
    })

    test('同名 `params` 在 `mailTemplate` 是 jsonArray、在 `mailLog` 是 jsonEquals', () => {
      // 同一个 `[]`：一个产出判据、一个 400 —— 这条成对断言把「按属性名猜」钉死。
      expect(filters('mailTemplate', { params: [] })).toEqual([
        { kind: 'jsonArray', property: 'params', value: '[]' },
      ])
      expect400(() => filters('mailLog', { params: [] }), '请求参数 params 格式错误')
    })

    test('`sceneRuleIds` 按无列 List<long> 处理：数组不过滤，整体 null 是 400', () => {
      // JVM 台账（`iotAlertConfig`，25 行基线）：
      //   `{"sceneRuleIds":[]}` / `[1]`  → 200，回全量 25 行（不过滤）
      //   `{"sceneRuleIds":null}`        → 400 `请求体格式错误`
      // 与 `pushRecipientIds`（同样 `ArrayList<long>`、同样无列）逐格同形。
      expect(filters('iotAlertConfig', { sceneRuleIds: [] })).toEqual([])
      expect(filters('iotAlertConfig', { sceneRuleIds: [1] })).toEqual([])
      expect400(
        () => filters('iotAlertConfig', { sceneRuleIds: null }),
        '请求体格式错误',
      )
    })
  })

  describe('datetime：`LocalDateTime` 没有「跳过」这条路', () => {
    test('`""` / `true` / 数字全是 400（实测 `{"createTime":""}` 是 400）', () => {
      // 这一条与 `int` / `long` 的 `"null"` 语义**相反**：那些是「没提交」，
      // 这里 400。同一份请求体里有这两种属性时最容易写反。
      expect400(() => filters('iotAlertConfig', { createTime: '' }), '请求参数 createTime 格式错误')
      expect400(() => filters('iotAlertConfig', { createTime: true }), '请求参数 createTime 格式错误')
      expect400(() => filters('iotAlertConfig', { createTime: 1 }), '请求参数 createTime 格式错误')
      expect400(() => filters('iotAlertConfig', { createTime: 'null' }), '请求参数 createTime 格式错误')
      expect(filters('iotAlertConfig', { createTime: null })).toEqual([])
    })

    test('ISO 与平台格式都收，统一归一成 `yyyy-MM-dd HH:mm:ss`', () => {
      expect(filters('iotAlertConfig', { createTime: '2021-01-05T17:03:47' })).toEqual([
        { kind: 'equals', property: 'createTime', value: '2021-01-05 17:03:47' },
      ])
      expect(filters('iotAlertConfig', { createTime: '2021-01-05 17:03:47' })).toEqual([
        { kind: 'equals', property: 'createTime', value: '2021-01-05 17:03:47' },
      ])
      // ISO 省秒按 0；平台格式省秒是 400（两条分支的差别之一）。
      expect(filters('iotAlertConfig', { createTime: '2021-01-05T17:03' })).toEqual([
        { kind: 'equals', property: 'createTime', value: '2021-01-05 17:03:00' },
      ])
      expect400(
        () => filters('iotAlertConfig', { createTime: '2021-01-05 17:03' }),
        '请求参数 createTime 格式错误',
      )
    })

    test('钳位只发生在「平台格式」那一支：`T` 分隔的越界日期是 400', () => {
      // 写成 `[ T]` 一起进 SMART 正则，会让 `2023-02-29T10:00:00` 被钳成
      // `2023-02-28 10:00:00` 并命中一行 —— 而 182 实测它是 400。
      expect(filters('iotAlertConfig', { createTime: '2023-02-29 10:00:00' })).toEqual([
        { kind: 'equals', property: 'createTime', value: '2023-02-28 10:00:00' },
      ])
      expect400(
        () => filters('iotAlertConfig', { createTime: '2023-02-29T10:00:00' }),
        '请求参数 createTime 格式错误',
      )
      // `24:00:00` 进到次日 0 点（SMART），而 `25:00:00` 是 400。
      expect(filters('iotAlertConfig', { createTime: '2023-02-28 24:00:00' })).toEqual([
        { kind: 'equals', property: 'createTime', value: '2023-03-01 00:00:00' },
      ])
    })
  })

  describe('boolean：字符串只认 `true` / `false`，数字只认整数', () => {
    test('三个字面量与整数', () => {
      expect(filters('mailAccount', { sslEnable: 'true' })).toEqual([
        { kind: 'equals', property: 'sslEnable', value: true },
      ])
      expect(filters('mailAccount', { sslEnable: 'FALSE' })).toEqual([
        { kind: 'equals', property: 'sslEnable', value: false },
      ])
      expect(filters('mailAccount', { sslEnable: 0 })).toEqual([
        { kind: 'equals', property: 'sslEnable', value: false },
      ])
      // JVM 实测 `{"leafFlag":2}` 回全部叶子 →「非 0 即真」。
      expect(filters('mailAccount', { sslEnable: 2 })).toEqual([
        { kind: 'equals', property: 'sslEnable', value: true },
      ])
    })

    test('`"null"` / `""` 是「没提交」，`"tRue"` / `1.5` / 数组是 400', () => {
      expect(filters('mailAccount', { sslEnable: 'null' })).toEqual([])
      expect(filters('mailAccount', { sslEnable: '' })).toEqual([])
      expect400(() => filters('mailAccount', { sslEnable: 'tRue' }), '请求参数 sslEnable 格式错误')
      // 字符串里的 `"1"` **不**当布尔（与数字 `1` 相反）—— Jackson 只认 true/false 字面量。
      expect400(() => filters('mailAccount', { sslEnable: '1' }), '请求参数 sslEnable 格式错误')
      expect400(() => filters('mailAccount', { sslEnable: 1.5 }), '请求参数 sslEnable 格式错误')
      expect400(() => filters('mailAccount', { sslEnable: [] }), '请求参数 sslEnable 格式错误')
    })
  })

  describe('skip：`storedFile.url` 连形状都不校验', () => {
    test('任何值都不产出判据、也不 400', () => {
      // 契约里有 `url`、库里没有这一列：它既不可过滤也不参与校验。
      // 这与 `association` 的「不过滤但校验形状」是**两种**不同的静默。
      for (const value of [1, {}, null, [1, 2], 'x', true, '']) {
        expect(filters('storedFile', { url: value })).toEqual([])
      }
    })
  })

  test('两条 400 文案通道不会被混用', () => {
    // 形状错 → `请求参数 <name> 格式错误`；`List<long>` 整体 null → `请求体格式错误`。
    // 前端按文案分支，所以两条必须各自可区分（这句文案与写侧那条
    // 「请求体缺失、格式错误或 Content-Type 不受支持」也不是同一句）。
    let shapeMessage = ''
    let bodyMessage = ''
    try {
      filters('iotAlertConfig', { pushRecipientIds: [true] })
    } catch (error) {
      shapeMessage = (error as Error).message
    }
    try {
      filters('iotAlertConfig', { pushRecipientIds: null })
    } catch (error) {
      bodyMessage = (error as Error).message
    }
    expect(shapeMessage).toBe('请求参数 pushRecipientIds 格式错误')
    expect(bodyMessage).toBe('请求体格式错误')
    expect(shapeMessage).not.toBe(bodyMessage)
  })
})

/**
 * `queryFields` 的 `?param=` 通道与请求体 `list-by-condition` 是两套强转。
 *
 * 契约 `powerFaultPrediction.confidence` / `riskScore` 是 `number/double`：查询串
 * 走 Kotlin `Double.toDouble()`（Java `Double.parseDouble`），因此十六进制浮点、
 * `d` / `f` 后缀、`NaN` 与 `±Infinity` 都是合法输入；请求体那一组用例在上面，
 * 它们对同样输入中的十六进制与后缀明确要求 400。两组必须同时存在，防止把两条
 * 通道合并成一套「看起来更宽松」的判据。
 */
describe('查询串 → 判据（filtersOf）', () => {
  test('契约 `number/double` 走数值等值，不落成字符串等值', () => {
    expect(queryFilters('powerFaultPrediction', 'confidence=0.5')).toEqual([
      { kind: 'equals', property: 'confidence', value: 0.5 },
    ])
    expect(queryFilters('powerFaultPrediction', 'riskScore=2.5')).toEqual([
      { kind: 'equals', property: 'riskScore', value: 2.5 },
    ])
    expect(queryFilters('powerFaultPrediction', 'confidence=1e400')).toEqual([
      { kind: 'equals', property: 'confidence', value: Number.POSITIVE_INFINITY },
    ])
    expect(queryFilters('powerFaultPrediction', 'confidence=-Infinity')).toEqual([
      { kind: 'equals', property: 'confidence', value: Number.NEGATIVE_INFINITY },
    ])
    const nan = queryFilters('powerFaultPrediction', 'confidence=NaN')
    expect(nan).toHaveLength(1)
    const nanFilter = nan[0]
    expect(nanFilter?.kind).toBe('equals')
    if (nanFilter?.kind !== 'equals') throw new Error('NaN 判据形状错误')
    expect(Number.isNaN(nanFilter.value)).toBe(true)
  })

  test('Java `toDouble()` 认可的十六进制与后缀在查询串上是合法的', () => {
    expect(queryFilters('powerFaultPrediction', 'confidence=0x1p3')).toEqual([
      { kind: 'equals', property: 'confidence', value: 8 },
    ])
    expect(queryFilters('powerFaultPrediction', 'confidence=1d')).toEqual([
      { kind: 'equals', property: 'confidence', value: 1 },
    ])
  })

  test('空值与重复键：空段丢弃，重复键取第一个', () => {
    expect(queryFilters('powerFaultPrediction', 'confidence=')).toEqual([])
    expect(queryFilters('powerFaultPrediction', 'confidence=1&confidence=2')).toEqual([
      { kind: 'equals', property: 'confidence', value: 1 },
    ])
  })

  test('非法数值是 400，不是静默按字符串过滤', () => {
    expect(() => queryFilters('powerFaultPrediction', 'confidence=abc'))
      .toThrow('请求参数 confidence 格式错误')
  })

  describe('TIME_RANGE：最多两段，单值与重复键', () => {
    const START = '2021-01-05 17:03:47'
    const END = '2021-01-06T08:09:10'

    test('只有一个值时作下界；只给 `[1]` 也会被压紧成第一个值', () => {
      expect(queryFilters('iotAlertConfig', 'createTime=2021-01-05T17:03:47')).toEqual([
        { kind: 'gte', property: 'createTime', value: START },
      ])
      expect(queryFilters('iotAlertConfig', 'createTime[1]=2021-01-06T08:09:10')).toEqual([
        { kind: 'gte', property: 'createTime', value: '2021-01-06 08:09:10' },
      ])
    })

    test('两端齐备时按闭区间产出 `gte` 与 `lte`', () => {
      expect(queryFilters(
        'iotAlertConfig',
        `createTime=${encodeURIComponent(START)}&createTime=${encodeURIComponent(END)}`,
      )).toEqual([
        { kind: 'gte', property: 'createTime', value: START },
        { kind: 'lte', property: 'createTime', value: '2021-01-06 08:09:10' },
      ])
      expect(queryFilters(
        'iotSceneRule',
        'createTime%5B%5D=2021-01-05T17:03:47&createTime%5B%5D=2021-01-06T08:09:10',
      )).toEqual([
        { kind: 'gte', property: 'createTime', value: START },
        { kind: 'lte', property: 'createTime', value: '2021-01-06 08:09:10' },
      ])
    })

    test('逗号切分、空段丢弃、最多取两段，多出的段不参与判据', () => {
      expect(queryFilters(
        'iotPushRecipient',
        'createTime=2021-01-05T17:03:47,,2021-01-06T08:09:10,2021-01-07T00:00:00',
      )).toEqual([
        { kind: 'gte', property: 'createTime', value: START },
        { kind: 'lte', property: 'createTime', value: '2021-01-06 08:09:10' },
      ])
      expect(queryFilters('iotAlertConfig', 'createTime=,,')).toEqual([])
    })

    test('非法端点 400 并点名参数；重复键不能绕过格式校验', () => {
      expect(() => queryFilters('iotAlertConfig', 'createTime=zzz'))
        .toThrow('请求参数 createTime 格式错误')
      expect(() => queryFilters(
        'iotAlertConfig',
        'createTime=2021-01-05T17:03:47&createTime=zzz',
      )).toThrow('请求参数 createTime 格式错误')
    })
  })
})

describe('独立查询判据：比较、集合与文本前后缀', () => {
  /** 只保留一条比较字段，避免真实契约当前的查询清单掩盖合成声明。 */
  function queryFieldContract(
    modelCode: string,
    operator: string,
    field: Omit<ContractCrudSpec['queryFields'][number], 'operator'>,
  ): ContractCrudSpec {
    const base = spec(modelCode)
    return { ...base, queryFields: [{ ...field, operator }] }
  }

  test('严格比较用边界加 <>，闭区间只产出一条边界', () => {
    const confidence = {
      propertyName: 'confidence',
      parameterName: 'confidence',
      endParameterName: null,
      type: 'number',
      format: 'double',
    }
    expect(filtersOf(
      queryFieldContract('powerFaultPrediction', 'GT', confidence),
      conditionsOf(new URLSearchParams('confidence=0.75')),
      null,
    )).toEqual([
      { kind: 'gte', property: 'confidence', value: 0.75 },
      { kind: 'notEquals', property: 'confidence', value: 0.75 },
    ])
    expect(filtersOf(
      queryFieldContract('powerFaultPrediction', 'GE', confidence),
      conditionsOf(new URLSearchParams('confidence=0.75')),
      null,
    )).toEqual([
      { kind: 'gte', property: 'confidence', value: 0.75 },
    ])
    expect(filtersOf(
      queryFieldContract('powerFaultPrediction', 'LT', confidence),
      conditionsOf(new URLSearchParams('confidence=0.75')),
      null,
    )).toEqual([
      { kind: 'lte', property: 'confidence', value: 0.75 },
      { kind: 'notEquals', property: 'confidence', value: 0.75 },
    ])
    expect(filtersOf(
      queryFieldContract('powerFaultPrediction', 'LE', confidence),
      conditionsOf(new URLSearchParams('confidence=0.75')),
      null,
    )).toEqual([
      { kind: 'lte', property: 'confidence', value: 0.75 },
    ])
  })

  test('int64 保留 19 位十进制字符串，重复键取第一个', () => {
    const contract = queryFieldContract('iotAlertConfig', 'GT', {
      propertyName: 'id',
      parameterName: 'id',
      endParameterName: null,
      type: 'integer',
      format: 'int64',
    })
    expect(filtersOf(
      contract,
      conditionsOf(new URLSearchParams('id=9223372036854775805&id=0')),
      null,
    )).toEqual([
      { kind: 'gte', property: 'id', value: '9223372036854775805' },
      { kind: 'notEquals', property: 'id', value: '9223372036854775805' },
    ])
  })

  test('int32 按 JVM Int 强转，空值不产条件，非法值点名参数', () => {
    const contract = queryFieldContract('iotAlertConfig', 'GE', {
      propertyName: 'status',
      parameterName: 'status',
      endParameterName: null,
      type: 'integer',
      format: 'int32',
    })
    expect(filtersOf(contract, conditionsOf(new URLSearchParams('status=2')), null)).toEqual([
      { kind: 'gte', property: 'status', value: 2 },
    ])
    expect(filtersOf(contract, conditionsOf(new URLSearchParams('status=,,')), null)).toEqual([])
    expect(() => filtersOf(contract, conditionsOf(new URLSearchParams('status=1.5')), null))
      .toThrow('请求参数 status 格式错误')
  })

  test('非数值比较立即失败，不把字符串当数值下界', () => {
    const contract = queryFieldContract('iotAlertConfig', 'GT', {
      propertyName: 'name',
      parameterName: 'name',
      endParameterName: null,
      type: 'string',
      format: null,
    })
    expect(() => filtersOf(contract, conditionsOf(new URLSearchParams('name=A')), null))
      .toThrow(
        'system-contract-crud: queryFields 比较操作符 GT 只支持 int32 / int64 / number:double'
        + '（字段 name，type=string，format=null）。',
      )
  })

  test('NE 取首值并复用 EQ 的类型强转，产出 <>', () => {
    const contract = queryFieldContract('iotAlertConfig', 'NE', {
      propertyName: 'id',
      parameterName: 'id',
      endParameterName: null,
      type: 'integer',
      format: 'int64',
    })
    expect(filtersOf(
      contract,
      conditionsOf(new URLSearchParams('id=9223372036854775805&id=0')),
      null,
    )).toEqual([
      { kind: 'notEquals', property: 'id', value: '9223372036854775805' },
    ])
    expect(filtersOf(contract, conditionsOf(new URLSearchParams('id=,,')), null)).toEqual([])
    expect(() => filtersOf(contract, conditionsOf(new URLSearchParams('id=abc')), null))
      .toThrow('请求参数 id 格式错误')
  })

  test('IN 与 NOT_IN 按逗号切分并逐项强转，空集合不产条件', () => {
    const ids = queryFieldContract('iotAlertConfig', 'IN', {
      propertyName: 'id',
      parameterName: 'id',
      endParameterName: null,
      type: 'integer',
      format: 'int64',
    })
    expect(filtersOf(
      ids,
      conditionsOf(new URLSearchParams('id=9223372036854775805,0&id=9223372036854775807')),
      null,
    )).toEqual([{
      kind: 'oneOf',
      property: 'id',
      values: ['9223372036854775805', '0', '9223372036854775807'],
    }])
    expect(filtersOf(ids, conditionsOf(new URLSearchParams('id=,,')), null)).toEqual([])

    const booleans = queryFieldContract('iotDeviceCommandLog', 'IN', {
      propertyName: 'success',
      parameterName: 'success',
      endParameterName: null,
      type: 'boolean',
      format: null,
    })
    expect(filtersOf(booleans, conditionsOf(new URLSearchParams('success=true,false')), null))
      .toEqual([{ kind: 'oneOf', property: 'success', values: [true, false] }])

    const excluded = queryFieldContract('iotAlertConfig', 'NOT_IN', {
      propertyName: 'id',
      parameterName: 'id',
      endParameterName: null,
      type: 'integer',
      format: 'int64',
    })
    expect(filtersOf(
      excluded,
      conditionsOf(new URLSearchParams('id=9223372036854775805,0')),
      null,
    )).toEqual([
      { kind: 'notEquals', property: 'id', value: '9223372036854775805' },
      { kind: 'notEquals', property: 'id', value: '0' },
    ])
    expect(filtersOf(excluded, conditionsOf(new URLSearchParams('id=,,')), null)).toEqual([])
  })

  test('STARTS_WITH / ENDS_WITH 补单侧通配符，输入里的 % 保持通配语义', () => {
    const name = {
      propertyName: 'name',
      parameterName: 'name',
      endParameterName: null,
      type: 'string',
      format: null,
    }
    expect(filtersOf(
      queryFieldContract('iotAlertConfig', 'STARTS_WITH', name),
      conditionsOf(new URLSearchParams('name=Pump')),
      null,
    )).toEqual([{ kind: 'containsRaw', property: 'name', value: 'Pump%' }])
    expect(filtersOf(
      queryFieldContract('iotAlertConfig', 'ENDS_WITH', name),
      conditionsOf(new URLSearchParams('name=lic')),
      null,
    )).toEqual([{ kind: 'containsRaw', property: 'name', value: '%lic' }])
    expect(filtersOf(
      queryFieldContract('iotAlertConfig', 'STARTS_WITH', name),
      conditionsOf(new URLSearchParams('name=%')),
      null,
    )).toEqual([{ kind: 'containsRaw', property: 'name', value: '%%' }])
    expect(filtersOf(
      queryFieldContract('iotAlertConfig', 'ENDS_WITH', name),
      conditionsOf(new URLSearchParams('name=,,')),
      null,
    )).toEqual([])

    const integer = queryFieldContract('iotAlertConfig', 'STARTS_WITH', {
      propertyName: 'status',
      parameterName: 'status',
      endParameterName: null,
      type: 'integer',
      format: 'int32',
    })
    expect(() => filtersOf(integer, conditionsOf(new URLSearchParams('status=1')), null))
      .toThrow(
        'system-contract-crud: queryFields 操作符 STARTS_WITH 只支持无 format 的 string'
        + '（字段 status，type=integer，format=int32）。',
      )
  })

  test('IS_NOT_NULL 只要求参数非空，用 cast 后 LIKE 百分号表达', () => {
    const contract = queryFieldContract('iotFaultAlarm', 'IS_NOT_NULL', {
      propertyName: 'alarmTime',
      parameterName: 'alarmTime',
      endParameterName: null,
      type: 'string',
      format: null,
    })
    expect(filtersOf(
      contract,
      conditionsOf(new URLSearchParams('alarmTime=ignored')),
      null,
    )).toEqual([{ kind: 'containsRaw', property: 'alarmTime', value: '%' }])
    expect(filtersOf(contract, conditionsOf(new URLSearchParams('alarmTime=,,')), null))
      .toEqual([])
    expect(filtersOf(contract, conditionsOf(new URLSearchParams()), null)).toEqual([])
  })

  test('嵌套字段的集合与前后缀判据进入同一 related 子查询并保留可见性守卫', () => {
    const nested = (operator: string) => queryFieldContract('iotFaultAlarm', operator, {
      propertyName: 'device.name',
      parameterName: 'deviceName',
      endParameterName: null,
      type: 'string',
      format: null,
    })
    const conditionsOfRelation = (filters: ReturnType<typeof filtersOf>) => {
      const related = filters[0]
      if (related?.kind !== 'related') throw new Error('嵌套条件没有生成 related')
      return related.relation.conditions
    }

    expect(conditionsOfRelation(filtersOf(
      nested('STARTS_WITH'),
      conditionsOf(new URLSearchParams('deviceName=Pump')),
      '2002',
    ))).toEqual([
      { kind: 'containsRaw', property: 'name', value: 'Pump%' },
      { kind: 'notEquals', property: 'deleted', value: 1 },
      { kind: 'equals', property: 'tenantId', value: '2002' },
    ])
    expect(conditionsOfRelation(filtersOf(
      nested('IN'),
      conditionsOf(new URLSearchParams('deviceName=PumpA,PumpB')),
      '2002',
    ))).toEqual([
      { kind: 'oneOf', property: 'name', values: ['PumpA', 'PumpB'] },
      { kind: 'notEquals', property: 'deleted', value: 1 },
      { kind: 'equals', property: 'tenantId', value: '2002' },
    ])
    expect(conditionsOfRelation(filtersOf(
      nested('NOT_IN'),
      conditionsOf(new URLSearchParams('deviceName=PumpA')),
      null,
    ))).toEqual([
      { kind: 'notEquals', property: 'name', value: 'PumpA' },
      { kind: 'notEquals', property: 'deleted', value: 1 },
    ])
  })
})

/**
 * 契约升级时，本包的投影必须**响亮失败**，而不是把新类型 / 新操作符
 * 静默当成 `text` 等值或按日期强转。这三条用契约对象的内存副本触发，
 * 不需要等真实快照先出现这些声明。
 */
describe('契约投影的未知声明立即失败', () => {
  /** 浅拷贝一个模型规格，只替换 `queryFields`，其余列信息保持真库夹具。 */
  function withQueryFields(
    modelCode: string,
    mutate: (fields: ContractCrudSpec['queryFields']) => ContractCrudSpec['queryFields'],
  ): ContractCrudSpec {
    const base = spec(modelCode)
    return { ...base, queryFields: mutate(base.queryFields) }
  }

  test('未知操作符不是静默等值', () => {
    const contract = withQueryFields('powerFaultPrediction', (fields) => fields.map((field) => (
      field.parameterName === 'confidence' ? { ...field, operator: 'IS_NULL' } : field
    )))
    expect(() => filtersOf(contract, conditionsOf(new URLSearchParams('confidence=0.5')), null))
      .toThrow('system-contract-crud: queryFields 操作符 "IS_NULL" 没有对应判据（字段 confidence）。')
  })

  test('`number` 的非 double format 不是静默字符串等值', () => {
    const contract = withQueryFields('powerFaultPrediction', (fields) => fields.map((field) => (
      field.parameterName === 'confidence' ? { ...field, format: 'float' } : field
    )))
    expect(() => filtersOf(contract, conditionsOf(new URLSearchParams('confidence=0.5')), null))
      .toThrow(
        'system-contract-crud: 查询字段 confidence 的契约类型 number'
        + '（format=float）没有对应的 queryFields 判据。',
      )
  })

  test('区间操作符只接受 date-time，数值区间不能按日期强转', () => {
    const contract = withQueryFields('iotFaultAlarm', (fields) => fields.map((field) => (
      field.parameterName === 'alarmTime' ? { ...field, format: null } : field
    )))
    expect(() => filtersOf(
      contract,
      conditionsOf(new URLSearchParams('alarmTime=1&alarmTimeEnd=2')),
      null,
    )).toThrow(
      'system-contract-crud: queryFields 区间操作符 BETWEEN 只支持 date-time'
      + '（字段 alarmTime，format=null）。',
    )
  })
})
