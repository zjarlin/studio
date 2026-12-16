/**
 * **读侧**对着真 PostgreSQL 的断言：分页四分支、键序、类型收口、id 视图、
 * 计算列、`_dictText`、关联投影与关联可见性、排序来源。
 *
 * ## 这一份守什么
 *
 * `contract-read.ts` / `contract-rows.ts` / `contract-associations.ts` 三个文件里
 * 的每一条判据都是**实测**出来的（JVM `:48095` 逐模型插行再读回），而实测结论
 * 有一个共同特征：**错了不抛错**。
 *
 * | 判据 | 写错的症状 |
 * | --- | --- |
 * | 分页四分支的**顺序** | `?pageSize=-2&pageNo=0` 从 200 空页变成 400 |
 * | 键序（`KEY_ORDER`） | 前端按键渲染的表格多一列空白或少一列值 |
 * | 类型收口（`int32` 折回 number） | `port` 从 `465` 变成 `"465"`，页面显示成输入框 |
 * | id 视图 / 普通标量的 `null` | `'x' in row` 从 `false` 变 `true` —— 前端分支走进另一条 |
 * | 关联投影的可见性 | 别的租户的接收人被一起返回（**越权读**） |
 *
 * 所以每一条都必须在真库上钉住，光是「源码里写了」不算。这也是本文件不 mock
 * 任何东西的原因：`total` 是字符串、`uploadTime DESC` 的排序、`jsonb` 已被驱动
 * 解析 —— 三件事都只在真 PG 上成立。
 *
 * ## 零裸 SQL
 *
 * 造数据只用两条**已存在**的端口：`harness.write.create()`（写侧全链路）与
 * `db.inserts('Contract<ClassName>')`（按描述符插行）。本文件里没有一条
 * `db.query()` —— 本包的「不手写 SQL」是硬规矩，用例也不例外。
 *
 * 键序那几条用 `db.inserts()` 而不是 `write.create()`：键序断言要求「这一行
 * **所有**列都有值」，而写侧会按契约改写 `id` / `createTime` / `tenantId` /
 * `updater`，逐列控制只能走插行端口。
 *
 * ## 两条与本文件并列的既有用例
 *
 * `contract-spec.test.ts` 守规格层（表名 / 列集合 / 端点表），
 * 本文件守**一行数据进出**的形状。两者都跑在 `openContractPostgres()` 上，
 * 建库 + 跑全迁移约 17 秒，所以超时统一给 300 秒。
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { descriptorOfModelNamed } from '@zjarlin/tgm-ext/backend'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { MIGRATION_BUNDLES } from '../../../../../backend-ts/generated/migrations.bundle.ts'
import {
  ASSOCIATION_MODELS,
  ContractReadService,
  conditionsOf,
  KEY_ORDER,
  associationViewsOf,
  modelNameOf,
  ordersOf,
  SIMPLE_LIST_SEMANTICS,
  projectionOf,
  type ContractCrudSpec,
} from '../backend/index.ts'
import { openContractPostgres, type ContractDatabase } from './support/postgres.ts'
import { harnessOf, otherTenantContext, specOf, type Harness } from './support/harness.ts'

/** 夹具的时间字面量（本地墙钟，与 JVM 探针同一份写法）。 */
const T = '2024-01-02 03:04:05'
/** 带小数秒的时间：读侧必须**截到秒**（Kotlin `LocalDateTime` 默认格式不带小数）。 */
const T_FRACTION = '2024-01-02 03:04:05.987654'
/** 一个合法的 `infra_file.content_sha256`（库上有 64 位小写十六进制的 check 约束）。 */
const SHA256 = 'a'.repeat(64)
/**
 * 迁移种子里的那条 `system_mail_template`（`V20260702_171000`，`status = 1`）。
 *
 * 它不是我插的夹具，而是**真迁移链**的一部分 —— 所以 `simple-list` 的手写覆盖
 * 断言里必然有它。写常量而不是散落字面量：判据是「只回 `status = 1` 的」，
 * 少算这一行会让「多回了一行」看起来像「过滤没生效」。
 */
const SEED_MAIL_TEMPLATE = '15'

/** 超 `Number.MAX_SAFE_INTEGER`（9007199254740992）的 19 位编号：证明 `bigint` 不丢精度。 */
const BIG_ID = '9007199254740993123'

/** 主表夹具的 id 前缀（19 位，与关联目标 18x 段分开，便于一眼看出一行属于哪一组）。 */
const ID = {
  deviceData0: '1810000000000000010',
  deviceData1: '1810000000000000011',
  deviceData2: '1810000000000000012',
  deviceData3: '1810000000000000013',
  deviceData4: '1810000000000000014',
  /** 全列填满的 `iot_protocol`（id 同时是「19 位不丢精度」的样本）。 */
  protocol: BIG_ID,
  /** 只有必填列的 `iot_protocol`：证明**普通标量给 null 时键缺席**。 */
  protocolSparse: '1810000000000000021',
  alertConfig: '1810000000000000022',
  faultAlarm: '1810000000000000023',
  mailLog: '1810000000000000024',
  mailAccount: '1810000000000000025',
  storedFile: '1810000000000000026',
  commandLog: '1810000000000000027',
  mailTemplateEnabled: '1810000000000000028',
  mailTemplateUnknown: '1810000000000000029',
  /** `status = 0`：`GET /simple-list` 的手写实现（`status = 1`）不该回它。 */
  mailTemplateDisabled: '1810000000000000032',
  /** 第二条 `status = 1` 的模板：判 `id ASC` 需要两行以上才看得出。 */
  mailTemplateSecond: '1810000000000000033',
  protocolField: '1810000000000000031',
  /** 关联目标是 `deleted=1` 的设备的告警。 */
  faultAlarmDeletedDevice: '1810000000000000040',
  /** 关联目标是**别的租户**的设备的告警。 */
  faultAlarmOtherTenant: '1810000000000000041',
  /** 处理人指向**别的租户**的用户（`processor` 不按租户过滤，见对应用例）。 */
  faultAlarmOtherTenantProcessor: '1820000000000000045',
  /** `deviceId` / `processorId` 双 NULL 的告警。 */
  faultAlarmNoIds: '1810000000000000042',
  /** 两条与 `faultAlarm` 共用同一批关联的行（数「一趟 in」用）。 */
  faultAlarmTwin1: '1810000000000000043',
  faultAlarmTwin2: '1810000000000000044',
  /** `thingModelId` / `deviceId` 双 NULL 的命令日志。 */
  commandLogNoIds: '1810000000000000050',
  /** `accountId` / `templateId` 双 NULL 的邮件日志。 */
  mailLogNoIds: '1810000000000000051',
  /** 关联目标是 `deleted=1` 的物模型的命令日志。 */
  commandLogDeletedThingModel: '1810000000000000052',
  /** 没有任何推送对象/场景规则边的告警配置（证明「无列 id 视图给 `[]`」）。 */
  alertConfigNoEdges: '1810000000000000060',
  /** 挂了 3 条场景规则边（存在 / `deleted=1` / 别的租户）的告警配置。 */
  alertConfigSceneEdges: '1810000000000000061',
  /** 物模型主表两行：`*Spec` 是**强类型 DTO 槽位**（见 `DTO_NORMALIZERS` 那条用例）。 */
  /** `powerFaultPrediction`：挂在 `ASSOC.device` 上，用来和告警对比 device 形状。 */
  powerFaultPrediction: '1820000000000000040',
  thingModelSparse: '1820000000000000030',
  thingModelNoisy: '1820000000000000031',
} as const

/** 关联目标行（`iot_device` / `system_users` / …）的 id。 */
const ASSOC = {
  device: '1820000000000000010',
  /** 同租户但 `deleted=1`。 */
  deviceDeleted: '1820000000000000011',
  /** 同租户不存在、但是**别的租户**的。 */
  deviceOtherTenant: '1820000000000000012',
  user: '1820000000000000013',
  recipient: '1820000000000000014',
  recipientOtherTenant: '1820000000000000015',
  recipientDeleted: '1820000000000000016',
  sceneRule: '1820000000000000017',
  sceneRuleDeleted: '1820000000000000018',
  sceneRuleOtherTenant: '1820000000000000019',
  /** 挂在**别的租户**下的用户（`processor` 不按租户过滤的样本）。 */
  userOtherTenant: '1820000000000000044',
  thingModel: '1820000000000000020',
  thingModelDeleted: '1820000000000000021',
  mailAccount: '1830000000000000010',
  mailTemplate: '1830000000000000020',
} as const

let database: ContractDatabase
let harness: Harness
/**
 * 关联目标表的描述符由 `loadContractCrudCatalog()` 自己登记 —— 本文件**不再**
 * 手工 `useDescriptors()`。
 *
 * 此前这里有一份 `useDescriptors('contract-read-tests', associationDescriptors())`，
 * 是为了绕开一个真缺陷（`loadContractCrudCatalog()` 只登记 18 张主表，带关联的读会抛
 * `tgm-ext: 模型 "ContractViewIotDevice" 没有对应的描述符`）。缺口补上之后那份垫片
 * 必须去掉：留着它，用例就不再证明「生产装配能让关联读跑起来」，而只是证明
 * 「用例自己补的那份能用」—— 那正是这个缺陷藏了这么久的原因。
 */
let disposeAssociations: (() => void) | undefined

beforeAll(async () => {
  database = await openContractPostgres(MIGRATION_BUNDLES.postgres)
  // `harnessOf()` → `loadContractCrudCatalog()`：描述符（主表 + 关联）在这一步登记。
  harness = await harnessOf(database.db)
  await seed()
}, 300_000)

// 超时同样要给：`dispose()` 要 drop 掉整个测试库（含被迫断开残留连接），
// 默认的 5 秒钩子超时会让一份全绿的文件以「afterEach hook timed out」收尾。
afterAll(async () => {
  harness?.dispose()
  await database?.dispose()
}, 300_000)

// ---------------------------------------------------------------- 夹具

/** 按描述符插一行主表数据（描述符名口径与读侧同一处：`Contract` + `className`）。 */
async function insert(modelCode: string, values: Readonly<Record<string, unknown>>): Promise<void> {
  await database.db.inserts(modelNameOf(specOf(harness.catalog, modelCode))).values({ ...values })
}

/** 插一行**关联目标表**数据（这些表没有契约，只能按 `ASSOCIATION_MODELS` 的描述符名）。 */
async function insertAssociation(model: string, values: Readonly<Record<string, unknown>>): Promise<void> {
  await database.db.inserts(model).values({ ...values })
}

/**
 * 全部夹具。
 *
 * 一律**不 catch**：夹具写错（少一列 NOT NULL、违反 check 约束）必须当场炸，
 * 而不是留下一张空表让后面的断言以「0 行」的形式静默通过。
 */
async function seed(): Promise<void> {
  // ---- iot_device_data：分页与排序的对照组 -------------------------------------
  // `uploadTime` 刻意与 `id` **反序**（id 递增，时间序是 3/1/5/2/4）。这样
  // 「按 `uploadTime DESC` 排」与「按 id 排」给出两个不同的序列，排序来源无法混淆。
  // 这张表没有租户列、没有逻辑删除列，是 18 张里最干净的一张。
  const days: readonly (readonly [string, string])[] = [
    [ID.deviceData0, '03'],
    [ID.deviceData1, '01'],
    [ID.deviceData2, '05'],
    [ID.deviceData3, '02'],
    [ID.deviceData4, '04'],
  ]
  for (const [id, day] of days) {
    await insert('iotDeviceData', {
      id, createTime: T, updateTime: T, deviceId: ASSOC.device,
      attributeKey: `k-${id.slice(-3)}`, attributeValue: 'v', description: 'd',
      uploadTime: `2024-01-${day} 00:00:00`,
    })
  }

  // ---- 键序 / 类型收口：六张「全列填满」的表 -----------------------------------
  // 全列都有值，于是「响应里少一个键」只可能是 `KEY_ORDER` 或 `rowOf` 的问题，
  // 不可能是「库里那列是 NULL」。
  await insert('iotProtocol', {
    id: ID.protocol, createTime: T_FRACTION, updateTime: T_FRACTION,
    updater: '1', creator: '1', deleted: 0,
    config: '{"a":1}', name: 'P1', protocolKey: 'k1', protocolType: 3, builtin: true,
    protocolCategory: 'c', boundedContext: 'b', communicationModel: 'm', pointTerm: 'pt',
    addressTerm: 'at', description: 'd',
  })
  // 只有必填列：`description` / `config` 是 NULL（证明普通标量 null → 键缺席）。
  // `iot_protocol.deleted` 是 NOT NULL 且**库上没有 DEFAULT**（实体上有 `@Default`），
  // 插行时必须显式给 0 —— 这正是 `contract-spec.test.ts` 里那条默认值用例的另一面。
  await insert('iotProtocol', {
    id: ID.protocolSparse, createTime: T, deleted: 0, protocolType: 1, builtin: false,
  })
  // 物模型的四个 `*Spec` 是**强类型 DTO 槽位**（与自由 JSON 不同）：
  //   protocolSpec  库里只给 `s7.byteOffset`，响应必须把另外三个子键补 `null`
  //                 （JVM 逐个实测：`/iot/thing-model/get?id=962000005011`）
  //   serviceSpec   DTO 只有 `value`
  //   eventSpec / propertySpec  DTO 没有可序列化字段 ⇒ 列非空就出空对象
  // 第二行专测「未知键丢」与「空对象列也算非空」两件事。
  // `powerFaultPrediction`：与 `iotFaultAlarm` 共用 `ASSOC.device`，用来对拍 device 形状。
  // 只填 NOT NULL 列（`id` / `create_time` / `deleted` / `prediction_code`）。
  await insert('powerFaultPrediction', {
    id: ID.powerFaultPrediction, createTime: T, deleted: 0, tenantId: '2002',
    predictionCode: 'P-1', deviceId: ASSOC.device, confidence: 0.75, riskScore: 0.5,
  })

  await insertAssociation(ASSOCIATION_MODELS.iotThingModel, {
    id: ID.thingModelSparse, createTime: T, updateTime: T, deleted: 0,
    accessMode: 'READ_ONLY', dataType: 'FLOAT', identifier: 'Voltage', name: '电压',
    type: '1', unit: 'V', protocolSpec: '{"s7":{"byteOffset":0}}',
    propertySpec: '{}',
  })
  await insertAssociation(ASSOCIATION_MODELS.iotThingModel, {
    id: ID.thingModelNoisy, createTime: T, updateTime: T, deleted: 0,
    accessMode: 'READ_ONLY', dataType: 'FLOAT', identifier: 'Voltage2', name: '电压2',
    type: '1', unit: 'V',
    protocolSpec: '{"s7":{"area":"DB","extra":1,"bitOffset":4,"areaNumber":2,"byteOffset":3},"top":5,"modbus":{"zzz":9,"offset":1}}',
    serviceSpec: '{"a":1}',
    eventSpec: '{}',
  })
  await insert('iotAlertConfig', {
    id: ID.alertConfig, createTime: T, updateTime: T, updater: '1', creator: '1',
    tenantId: '2002', deleted: 0, status: 1, name: 'A1', description: 'd', level: 2,
    receiveTypes: '[1,2]', smsTemplateCode: 's', mailTemplateCode: 'm',
    notifyTemplateCode: 'n', sceneRuleIds: '[7]',
  })
  await insert('iotFaultAlarm', {
    id: ID.faultAlarm, createTime: T, updateTime: T, updater: '1', creator: '1',
    tenantId: '2002', deleted: 0,
    alarmContent: 'c', alarmLevel: 'l', alarmStatus: 's', alarmTime: T, alarmType: 't',
    faultType: 'f', metricCode: 'mc', metricName: 'mn', metricValue: 'mv',
    processDescription: 'pd', processStatus: 'ps', processTime: T, recoverTime: T,
    remark: 'r', ruleCode: 'rc', ruleName: 'rn', thresholdValue: 'tv', triggerSource: 'ts',
    deviceId: ASSOC.device, processorId: ASSOC.user,
  })
  // `system_mail_log` 没有 `deleted` 列（`TABLE_SCOPE` 里它是 `null`），插行时给
  // `deleted` 会被描述符拒绝 —— 这条本身也是「逻辑删除逐表声明」的证据。
  await insert('mailLog', {
    id: ID.mailLog, createTime: T, updateTime: T, updater: '1', creator: '1',
    content: 'c', fromMail: 'f@x', sendException: 'e', sendMessageId: 'mid', sendStatus: 1,
    sendTime: T, title: 't', userId: '1', userType: 2, toMails: '["a@x"]',
    ccMails: '[]', bccMails: '[]', params: '{"k":"v"}',
    accountId: ASSOC.mailAccount, templateId: ASSOC.mailTemplate,
  })
  await insert('mailAccount', {
    id: ID.mailAccount, createTime: T, updateTime: T, host: 'h', mail: 'm@x',
    // `port` 是契约 `int32`：库里 `integer`，响应里必须是 **number**（见类型收口那组）。
    port: 465, sslEnable: true, starttlsEnable: false, password: 'pw', username: 'u',
  })
  // `infra_file.content_sha256` 上有 `^[0-9a-f]{64}$` 的 check 约束。
  await insert('storedFile', {
    id: ID.storedFile, createTime: T, updateTime: T, name: 'f.txt', path: '/p/f.txt',
    size: 12, type: 'text/plain', publicAccess: true, contentSha256: SHA256,
  })
  await insert('iotDeviceCommandLog', {
    id: ID.commandLog, createTime: T, updateTime: T, deleted: 0,
    errorMessage: 'e', protocolType: 'pt', requestParams: '{}', responseResult: '{}',
    success: true, tenantId: '2002',
    // 有值也不用：契约里有 `deviceId` 列，但 `fetchPaths` 里没有 `device.*`。
    deviceId: ASSOC.device, thingModelId: ASSOC.thingModel,
  })
  await insert('mailTemplate', {
    id: ID.mailTemplateEnabled, createTime: T, updateTime: T, code: 'C1', content: 'b',
    name: 'n', nickname: 'nn', remark: 'r', status: 1, title: 'ti', params: '{"p":1}',
    accountId: ASSOC.mailAccount,
  })
  // `common_status` 字典里只有 0/1：99 查不到 → 读侧给**空串**（不是缺键）。
  await insert('mailTemplate', {
    id: ID.mailTemplateUnknown, createTime: T, updateTime: T, code: 'C9', content: 'b',
    name: 'n', status: 99, title: 'ti',
  })
  // `GET /simple-list` 的手写实现只看 `status = 1`，这一行是**不该出现**的对照组。
  await insert('mailTemplate', {
    id: ID.mailTemplateDisabled, createTime: T, updateTime: T, code: 'C0', content: 'b',
    name: 'n', status: 0, title: 'ti',
  })
  await insert('iotProtocolField', {
    id: ID.protocolField, createTime: T, updateTime: T, deleted: 0,
    // `protocolId` 有列有值，但响应里**不该有** `protocol` / `protocolId`（实测）。
    protocolId: ID.protocol, fieldGroup: 'fg', fieldKey: 'fk', label: 'lb', term: 'tm',
    dataType: 'dt', required: true, defaultValue: 'dv', valueRange: 'vr',
    howToFill: 'hf', pitfall: 'pf', sortNo: 3,
  })

  // ---- 关联目标表 ---------------------------------------------------------------
  // `config` 刻意只给 `modbus.host` 一个子键：`IotDeviceConfig` DTO 的两个子对象、
  // 以及子对象里的每个字段都是**恒序列化**的，缺的那一半必须补 `null`
  // （见 `deviceConfigOf()` 的注释那张三层表）。
  await insertAssociation(ASSOCIATION_MODELS.iotDevice, {
    id: ASSOC.device, createTime: T, updateTime: T, name: 'DEV-1', namespace: 'ns',
    nodeType: 'DEVICE', status: 1, tenantId: '2002', deleted: 0,
    deviceKey: 'dk-1', address: 'addr',
    config: '{"modbus":{"host":"h"}}',
  })
  await insertAssociation(ASSOCIATION_MODELS.iotDevice, {
    id: ASSOC.deviceDeleted, createTime: T, updateTime: T, name: 'DEV-DELETED',
    nodeType: 'DEVICE', status: 1, tenantId: '2002', deleted: 1,
  })
  await insertAssociation(ASSOCIATION_MODELS.iotDevice, {
    id: ASSOC.deviceOtherTenant, createTime: T, updateTime: T, name: 'DEV-OTHER-TENANT',
    nodeType: 'DEVICE', status: 1, tenantId: '3000', deleted: 0,
  })
  // 每一列都填：`processor` 的**键集**是判据之一，空列会让「投影漏了那一列」
  // 与「这一列本来就空」长得一模一样（回退验证时踩到过：只填 10 列时，
  // 把投影清单退回 10 项仍然全绿）。
  await insertAssociation(ASSOCIATION_MODELS.systemUser, {
    id: ASSOC.user, createTime: T, updateTime: T, nickname: 'nick', password: 'pwd',
    sex: 1, status: 1, tenantId: '2002', userType: 2, username: 'u1',
    avatar: 'http://avatar', detailAddress: 'addr-detail', email: 'a@b.com',
    entryDate: '2020-03-04', idCard: '110101199003071234', loginDate: T,
    loginIp: '10.0.0.9', mobile: '13000000001', nation: '汉', nativePlace: '北京',
    realname: '真名', remark: 'rm', workNo: 'W1',
  })
  await insertAssociation(ASSOCIATION_MODELS.iotThingModel, {
    id: ASSOC.thingModel, createTime: T, updateTime: T, accessMode: 'r', dataType: 'int',
    description: 'tm', identifier: 'ident', name: 'TM-1', type: 'PROPERTY', unit: 'C',
    deleted: 0,
  })
  await insertAssociation(ASSOCIATION_MODELS.iotThingModel, {
    id: ASSOC.thingModelDeleted, createTime: T, updateTime: T, accessMode: 'r',
    dataType: 'int', identifier: 'ident-2', name: 'TM-DELETED', type: 'PROPERTY',
    unit: 'C', deleted: 1,
  })
  await insertAssociation(ASSOCIATION_MODELS.mailAccount, {
    id: ASSOC.mailAccount, createTime: T, updateTime: T, host: 'smtp.x', mail: 'a@x',
    port: 465, sslEnable: true, starttlsEnable: false, username: 'a@x',
  })
  await insertAssociation(ASSOCIATION_MODELS.mailTemplate, {
    id: ASSOC.mailTemplate, createTime: T, updateTime: T, code: 'C1', content: 'body',
    name: 'T1', nickname: 'n', remark: 'r', status: 1, title: 'title',
    accountId: ASSOC.mailAccount,
  })

  // ---- 关联可见性：三条推送对象 / 三条场景规则（存在 / deleted=1 / 别的租户）----
  await insertAssociation(ASSOCIATION_MODELS.iotPushRecipient, {
    id: ASSOC.recipient, createTime: T, updateTime: T, tenantId: '2002', deleted: 0,
    status: 1, name: 'R-SAME', email: 'p@x', mobile: '1',
  })
  await insertAssociation(ASSOCIATION_MODELS.iotPushRecipient, {
    id: ASSOC.recipientOtherTenant, createTime: T, updateTime: T, tenantId: '3000',
    deleted: 0, status: 1, name: 'R-OTHER-TENANT', email: 'q@x', mobile: '2',
  })
  await insertAssociation(ASSOCIATION_MODELS.iotPushRecipient, {
    id: ASSOC.recipientDeleted, createTime: T, updateTime: T, tenantId: '2002',
    deleted: 1, status: 1, name: 'R-DELETED', email: 'r@x', mobile: '3',
  })
  for (const [id, tenant, deleted, name] of [
    [ASSOC.sceneRule, '2002', 0, 'S-EXISTS'],
    [ASSOC.sceneRuleDeleted, '2002', 1, 'S-DELETED'],
    [ASSOC.sceneRuleOtherTenant, '3000', 0, 'S-OTHER-TENANT'],
  ] as const) {
    await insertAssociation(ASSOCIATION_MODELS.iotSceneRule, {
      id, createTime: T, updateTime: T, tenantId: tenant, deleted, status: 1, name,
      triggers: '[]', actions: '[]',
    })
  }

  // ---- 告警配置的两组边 ---------------------------------------------------------
  // 三条推送对象边全挂上（目标行的 `deleted` / `tenant` 各不相同）。
  for (const pushRecipientId of [ASSOC.recipient, ASSOC.recipientOtherTenant, ASSOC.recipientDeleted]) {
    await insertAssociation(ASSOCIATION_MODELS.alertConfigPushRecipient, {
      alertConfigId: ID.alertConfig, pushRecipientId,
    })
  }
  await insert('iotAlertConfig', {
    id: ID.alertConfigNoEdges, createTime: T, tenantId: '2002', deleted: 0, status: 1,
    name: 'A-NO-EDGES', level: 1, receiveTypes: '[]', sceneRuleIds: '[]',
  })
  await insert('iotAlertConfig', {
    id: ID.alertConfigSceneEdges, createTime: T, tenantId: '2002', deleted: 0, status: 1,
    name: 'A-SCENE-EDGES', level: 1, receiveTypes: '[]', sceneRuleIds: '[]',
  })
  for (const sceneRuleId of [ASSOC.sceneRule, ASSOC.sceneRuleDeleted, ASSOC.sceneRuleOtherTenant]) {
    await insertAssociation(ASSOCIATION_MODELS.alertConfigSceneRule, {
      alertConfigId: ID.alertConfigSceneEdges, sceneRuleId,
    })
  }

  // ---- 关联可见性的另三条告警 / 命令日志 ---------------------------------------
  await insert('iotFaultAlarm', {
    id: ID.faultAlarmDeletedDevice, createTime: T, deleted: 0, tenantId: '2002',
    alarmContent: 'x', deviceId: ASSOC.deviceDeleted,
  })
  await insert('iotFaultAlarm', {
    id: ID.faultAlarmOtherTenant, createTime: T, deleted: 0, tenantId: '2002',
    alarmContent: 'x', deviceId: ASSOC.deviceOtherTenant,
  })
  await insert('iotFaultAlarm', {
    id: ID.faultAlarmNoIds, createTime: T, deleted: 0, tenantId: '2002',
    alarmContent: 'no-ids', deviceId: null, processorId: null,
  })
  // 处理人在**别的租户**：JVM 照样投影出 `processor`（见对应用例）。
  await insertAssociation(ASSOCIATION_MODELS.systemUser, {
    id: ASSOC.userOtherTenant, createTime: T, updateTime: T, nickname: 'other',
    status: 1, tenantId: '3000', userType: 1, username: 'u-3000',
  })
  await insert('iotFaultAlarm', {
    id: ID.faultAlarmOtherTenantProcessor, createTime: T, deleted: 0, tenantId: '2002',
    alarmContent: 'cross-tenant-processor', deviceId: null,
    processorId: ASSOC.userOtherTenant,
  })
  // 两条与 `ID.faultAlarm` 共用同一批关联（同一个设备、同一个处理人）：数「一趟 in」用。
  for (const id of [ID.faultAlarmTwin1, ID.faultAlarmTwin2]) {
    await insert('iotFaultAlarm', {
      id, createTime: T, deleted: 0, tenantId: '2002', alarmContent: 'twin',
      deviceId: ASSOC.device, processorId: ASSOC.user,
    })
  }
  await insert('iotDeviceCommandLog', {
    id: ID.commandLogNoIds, createTime: T, deleted: 0, success: false, tenantId: '2002',
    deviceId: null, thingModelId: null,
  })
  await insert('iotDeviceCommandLog', {
    id: ID.commandLogDeletedThingModel, createTime: T, deleted: 0, success: true,
    tenantId: '2002', thingModelId: ASSOC.thingModelDeleted,
  })
  await insert('mailLog', {
    id: ID.mailLogNoIds, createTime: T, updateTime: T, content: 'c2',
    accountId: null, templateId: null,
  })
}

/** `findOne` 回 `null` 说明夹具那一行没进去 —— 点名报错，别让后续断言以「空对象」通过。 */
function rowOrFail(row: Record<string, unknown> | null, label: string): Record<string, unknown> {
  if (row === null) {
    throw new Error(`${label}：findOne 回了 null（夹具里那一行没插进去？）`)
  }
  return row
}

/** 实测白名单里那条模型的键序（缺了就是 `KEY_ORDER` 与目录不同步，当场点名）。 */
function measuredKeyOrder(modelCode: string): readonly string[] {
  const order = KEY_ORDER[modelCode]
  if (order === undefined) {
    throw new Error(`KEY_ORDER 里没有 ${modelCode} —— 新增模型时要先插一行读回来看键序。`)
  }
  return order
}

/**
 * 把 `Db` 包一层计数代理：只数 `pages` / `selects` 的**调用次数**，行为不变。
 *
 * 用途是「一趟 `in` (…) 而不是逐行查」那条判据 —— 它是**性能契约**
 * （JVM 侧 `@BatchSize`），只在行数上断言（20 行都对）完全看不出 N+1。
 * 不 spy 驱动层的 `query`：那会连 `pages()` 内部的计数语句一起数进来，
 * 判据就变成「SQL 条数」而不是「关联投影发了几趟」。
 */
function countingDb(source: Db, counter: { pages: number; selects: number }): Db {
  return new Proxy(source, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver)
      if (property !== 'pages' && property !== 'pagesIn' && property !== 'selects') {
        return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value
      }
      const method = value as (...args: unknown[]) => unknown
      return (...args: unknown[]): unknown => {
        if (property === 'pages' || property === 'pagesIn') counter.pages += 1
        else counter.selects += 1
        return method.apply(target, args)
      }
    },
  })
}

// ================================================================== 分页四分支

describe('分页的四条分支（顺序即语义）', () => {
  /** `iot_device_data` 有 5 行，且它的 `defaultOrders` 是 `uploadTime DESC`。 */
  const EXPECTED_UPLOAD_DESC = [
    ID.deviceData2, ID.deviceData4, ID.deviceData0, ID.deviceData3, ID.deviceData1,
  ]

  test('pageSize ∈ {-1, 0, 2147483647} → 全量，total 是全量行数（字符串）', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    for (const pageSize of [-1, 0, 2147483647]) {
      const page = await harness.read.page(spec, 1, pageSize, {}, '2002')
      // `total` 是**十进制字符串**：`Int.MAX_VALUE`、`-1`、`0` 三个「不限」取值
      // 走的是 `rows.length` 而不是库侧 count，形状仍必须与真分页一致。
      expect(page.total).toBe('5')
      expect(typeof page.total).toBe('string')
      expect(page.list).toHaveLength(5)
      // 「不限量」那一支仍然下发 `orders`（实测：`?pageSize=-1` 也是 uploadTime DESC）。
      expect(page.list.map((row) => row.id)).toEqual(EXPECTED_UPLOAD_DESC)
    }
  })

  test('pageNo < 1 → 空页 {list: [], total: "0"}', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    for (const pageNo of [0, -1, -100]) {
      const page = await harness.read.page(spec, pageNo, 10, {}, '2002')
      expect(page).toEqual({ list: [], total: '0' })
    }
  })

  test('pageSize < -1 → 400 `offset is too big`（文案照抄 JVM）', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    const error = await harness.read.page(spec, 1, -2, {}, '2002').catch((thrown: unknown) => thrown)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('offset is too big')
    // `platformError('validation', …)` 的 kind 决定 HTTP 400；只断言文案会让
    // 「文案对了但 kind 丢了」变成 500。
    expect((error as { kind?: string }).kind).toBe('validation')
  })

  test('顺序不可换：pageSize=-2&pageNo=0 是 200 空页，pageSize=-1&pageNo=0 是全量', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    // `pageNo<1` 命中在 `pageSize<-1` **之前**：同一个 `-2` 配 `pageNo=0` 是空页，
    // 配 `pageNo=1` 是 400（上一条）。这两条相互矛盾的实测只可能由这一个顺序同时满足。
    expect(await harness.read.page(spec, 0, -2, {}, '2002')).toEqual({ list: [], total: '0' })
    // 而「不限量」那一支又在 `pageNo<1` **之前**：`-1` 配 `pageNo=0` 回全量。
    const full = await harness.read.page(spec, 0, -1, {}, '2002')
    expect(full.total).toBe('5')
    expect(full.list).toHaveLength(5)
  })

  test('真分页：total 是字符串，list 长度 = min(pageSize, 剩余)', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    const first = await harness.read.page(spec, 1, 2, {}, '2002')
    expect(first.total).toBe('5')
    expect(first.list.map((row) => row.id)).toEqual([ID.deviceData2, ID.deviceData4])
    const second = await harness.read.page(spec, 2, 2, {}, '2002')
    expect(second.total).toBe('5')
    expect(second.list.map((row) => row.id)).toEqual([ID.deviceData0, ID.deviceData3])
    // 最后一页只剩 1 行 —— `min(pageSize, 剩余)` 的那一半。
    const third = await harness.read.page(spec, 3, 2, {}, '2002')
    expect(third.total).toBe('5')
    expect(third.list).toHaveLength(1)
    // 越过末页：空列表但 total 仍是真实值（不是 `'0'`）。
    const beyond = await harness.read.page(spec, 99, 2, {}, '2002')
    expect(beyond.total).toBe('5')
    expect(beyond.list).toEqual([])
  })

  test('真分页在同一事务会话内使用 pagesIn，而不是池上的分页端口', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    let transactions = 0
    let inSessionReads = 0
    const db = new Proxy(database.db, {
      get(target, property, receiver) {
        if (property === 'pages') {
          return () => { throw new Error('分页不得直接走池上的 pages()') }
        }
        if (property === 'pagesIn') {
          return (...args: never[]) => {
            inSessionReads += 1
            return (target.pagesIn as (...values: never[]) => unknown)(...args)
          }
        }
        if (property === 'transaction') {
          return (fn: (session: never) => Promise<unknown>) => {
            transactions += 1
            return target.transaction((session) => fn(session as never))
          }
        }
        const value = Reflect.get(target, property, receiver) as unknown
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const read = ContractReadService.of(db as never)
    const page = await read.page(spec, 1, 2, {}, '2002')
    expect(page.total).toBe('5')
    expect(page.list.map((row) => row.id)).toEqual([ID.deviceData2, ID.deviceData4])
    expect(transactions).toBe(1)
    expect(inSessionReads).toBe(1)
  }, 60_000)

  test('真 PostgreSQL 的 total 与 list 共享同一快照，不被 count 后的提交撕裂', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    const model = modelNameOf(spec)
    const concurrentId = '1810000000000000099'
    let injected = false
    // 在 count 返回、list 发出之间由另一条池连接插入并提交。默认 READ COMMITTED
    // 下 list 会看见新行而 total 仍是旧值；分页事务应已提升到 REPEATABLE READ。
    const db = new Proxy(database.db, {
      get(target, property, receiver) {
        if (property === 'transaction') {
          return async (fn: (session: never) => Promise<unknown>) => target.transaction(async (session) => {
            const wrappedSession = {
              ...session,
              sql: new Proxy(session.sql, {
                get(sqlTarget, sqlProperty) {
                  if (sqlProperty === 'rawSql') {
                    return async (text: string, params: readonly unknown[] = []) => {
                      const result = await sqlTarget.rawSql(text, params)
                      if (!injected && /select cast\(count\(\*\) as text\) as "total"/.test(text)) {
                        injected = true
                        await target.inserts(model).values({
                          id: concurrentId, createTime: T, updateTime: T, deviceId: ASSOC.device,
                          attributeKey: 'snapshot-race', attributeValue: 'v', description: 'd',
                          uploadTime: '2024-01-06 00:00:00',
                        })
                      }
                      return result
                    }
                  }
                  const value = Reflect.get(sqlTarget, sqlProperty, sqlTarget)
                  return typeof value === 'function' ? value.bind(sqlTarget) : value
                },
              }),
            }
            return fn(wrappedSession as never)
          })
        }
        const value = Reflect.get(target, property, receiver) as unknown
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    try {
      const page = await ContractReadService.of(db as never).page(spec, 1, 20, {}, '2002')
      expect(injected).toBe(true)
      expect(page.total).toBe('5')
      expect(page.list).toHaveLength(5)
      expect(page.list.some((row) => row.id === concurrentId)).toBe(false)
    } finally {
      await database.db.deletes(model).where({ id: concurrentId })
    }
  }, 60_000)

  test('pageSize 只要不是那三个「不限」值，再大也是真分页', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    // 2147483647 是不限量，2147483646 不是 —— 差一格的判据必须钉住，
    // 否则「pageSize 很大 ⇒ 不限量」这条错误直觉会让 total 的来源从库变成 rows.length。
    const page = await harness.read.page(spec, 1, 2147483646, {}, '2002')
    expect(page.total).toBe('5')
    expect(page.list).toHaveLength(5)
    const huge = await harness.read.page(spec, 1, 9999999999999, {}, '2002')
    expect(huge.total).toBe('5')
    expect(huge.list).toHaveLength(5)
  })

  test('offset 越过安全整数时钳成安全大数：不回 500，total 仍是真实值', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    // `(1e15 - 1) * 10 = 1e16 > Number.MAX_SAFE_INTEGER`：`offsetOf()` 把它钳到
    // `NO_LIMIT`。钳的是 offset 而不是分支 —— 所以 `total` 仍由库给出。
    const page = await harness.read.page(spec, 1e15, 10, {}, '2002')
    expect(page.total).toBe('5')
    expect(page.list).toEqual([])
  })
})

// ================================================================== 键序

describe('响应键序（KEY_ORDER 是实测白名单）', () => {
  test('iotProtocol：全列填满时键序与白名单逐位相等', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotProtocol'), BIG_ID, '2002'), 'iotProtocol')
    // `config` 排在 `name` **之前**（契约里它在 `deleted` 之后），这一位次只有
    // 对着实测抄才对：按契约声明序会得到 `name, protocolKey, …, config`。
    expect(Object.keys(row)).toEqual([...measuredKeyOrder('iotProtocol')])
    expect(Object.keys(row)).not.toContain('updater')
    expect(Object.keys(row)).not.toContain('creator')
    expect(Object.keys(row)).not.toContain('deleted')
  })

  test('iotAlertConfig：出 pushRecipients 但**不出** sceneRules', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotAlertConfig'), ID.alertConfig, '2002'), 'iotAlertConfig')
    const keys = Object.keys(row)
    // 契约里 `sceneRules` 有、`fetchPaths` 里没有 —— 于是 JVM 不取、响应里整键缺席。
    // 白名单里它排在 `pushRecipients` 之前，所以期望值是「白名单减去它」。
    expect(keys).toEqual(measuredKeyOrder('iotAlertConfig').filter((key) => key !== 'sceneRules'))
    expect(keys).not.toContain('sceneRules')
    // `pushRecipientIds` 是**无列**的 id 列表：它排在 `sceneRuleIds`（有列）之后。
    expect(keys.indexOf('pushRecipients')).toBeLessThan(keys.indexOf('sceneRuleIds'))
    expect(keys.indexOf('sceneRuleIds')).toBeLessThan(keys.indexOf('pushRecipientIds'))
  })

  test('iotFaultAlarm：关联对象**前置**于它的 id 视图', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarm, '2002'), 'iotFaultAlarm')
    const keys = Object.keys(row)
    expect(keys).toEqual([...measuredKeyOrder('iotFaultAlarm')])
    // 最反直觉的一位：`… device, processor, deviceId, processorId`，而不是
    // `device, deviceId, processor, processorId`。四个键必须同时在场。
    expect(keys.indexOf('device')).toBeLessThan(keys.indexOf('processor'))
    expect(keys.indexOf('processor')).toBeLessThan(keys.indexOf('deviceId'))
    expect(keys.indexOf('deviceId')).toBeLessThan(keys.indexOf('processorId'))
  })

  test('mailLog：`account` / `template` 前置，`accountId` / `templateId` 收尾', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'mailLog'), ID.mailLog, '2002'), 'mailLog')
    const keys = Object.keys(row)
    expect(keys).toEqual([...measuredKeyOrder('mailLog')])
    expect(keys.indexOf('params')).toBeLessThan(keys.indexOf('account'))
    expect(keys.indexOf('account')).toBeLessThan(keys.indexOf('template'))
    expect(keys.indexOf('template')).toBeLessThan(keys.indexOf('accountId'))
    expect(keys.indexOf('accountId')).toBeLessThan(keys.indexOf('templateId'))
  })

  test('mailAccount：`password` 有列、契约也有，但响应里**恒不出现**', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'mailAccount'), ID.mailAccount, '2002'), 'mailAccount')
    // 库里那一列是 `pw`（见夹具），JVM 的 DTO 没声明它。
    expect(Object.keys(row)).toEqual([...measuredKeyOrder('mailAccount')])
    expect(Object.keys(row)).not.toContain('password')
    expect(row.mail).toBe('m@x')
  })

  test('iotDeviceCommandLog：契约有 `deviceId`，响应里连 `device` 带 `deviceId` 都没有', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotDeviceCommandLog'), ID.commandLog, '2002'), 'iotDeviceCommandLog')
    const keys = Object.keys(row)
    expect(keys).toEqual([...measuredKeyOrder('iotDeviceCommandLog')])
    // 夹具里 `deviceId` **有值**（`ASSOC.device`），所以这两位缺席不是「值为空」，
    // 而是「`fetchPaths` 里没有 `device.*` ⇒ JVM 的 ResponseFetcher 不取」。
    expect(keys).not.toContain('device')
    expect(keys).not.toContain('deviceId')
    // `thingModel` / `thingModelId` 反过来是在的：`fetchPaths` 里有 `thingModel.*`。
    expect(keys.indexOf('thingModel')).toBeLessThan(keys.indexOf('thingModelId'))
  })

  test('iotProtocolField：`protocolId` 有列有值，响应里仍然没有它', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotProtocolField'), ID.protocolField, '2002'), 'iotProtocolField')
    const keys = Object.keys(row)
    expect(keys).toEqual([...measuredKeyOrder('iotProtocolField')])
    expect(keys).not.toContain('protocol')
    expect(keys).not.toContain('protocolId')
  })

  test('storedFile：计算列 `url` 恒在最后一位', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'storedFile'), ID.storedFile, '2002'), 'storedFile')
    const keys = Object.keys(row)
    expect(keys).toEqual([...measuredKeyOrder('storedFile')])
    expect(keys[keys.length - 1]).toBe('url')
  })

  test('白名单的三个「恒缺席」键在每一张表上都缺席', async () => {
    // 18 个模型逐行实测过（各插一行读回），但本文件只在上面几张表上验到 ——
    // 这一条把「`updater` / `creator` / `deleted` 写在 `KEY_ORDER` 里」这个改法
    // 钉死在**全部**条目上，改白名单时会立刻现形。
    for (const [modelCode, order] of Object.entries(KEY_ORDER)) {
      for (const absent of ['updater', 'creator', 'deleted']) {
        expect({ modelCode, absent, listed: order.includes(absent) }).toEqual({ modelCode, absent, listed: false })
      }
    }
  })
})

// ================================================================== 类型收口

describe('类型收口（按契约类型，不按库类型）', () => {
  test('bigint → 十进制字符串，19 位编号不丢精度', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotProtocol'), BIG_ID, '2002'), 'iotProtocol')
    expect(typeof row.id).toBe('string')
    // 逐字节相等 —— 一旦过了 `number`，末几位会变成 `…992`（`2^53 = 9007199254740992`）。
    expect(row.id).toBe(BIG_ID)
    expect(String(row.id).length).toBe(19)
    // 同样的位数走一遍 `number` 就回不去了：`String(Number(BIG_ID))` 是
    // `9007199254740993000`，而真值末四位是 `123`。判据是「能不能原样往返」，
    // 不是「两次舍入是否相等」（同一个数转两遍当然相等）。
    expect(String(Number(BIG_ID))).not.toBe(BIG_ID)
    expect(JSON.parse(JSON.stringify(row)).id).toBe(BIG_ID)
  })

  test('契约 int32 属性 → number（`mailAccount.port`）', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'mailAccount'), ID.mailAccount, '2002'), 'mailAccount')
    // 按**列类型**（`integer`）收口会让它变成 `"465"`；判据是契约的 `format: int32`。
    expect(row.port).toBe(465)
    expect(typeof row.port).toBe('number')
  })

  test('时间列 → `yyyy-MM-dd HH:mm:ss`：无小数、无时区', async () => {
    // 库里那一列是 `2024-01-02 03:04:05.987654`（夹具），响应必须截到秒；
    // 直出 `Date` 会被 `JSON.stringify` 成 ISO 且带时区（与 JVM 差 8 小时）。
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotProtocol'), BIG_ID, '2002'), 'iotProtocol')
    expect(row.createTime).toBe(T)
    expect(row.updateTime).toBe(T)
    expect(String(row.createTime)).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    expect(String(row.createTime)).not.toContain('.')
    expect(String(row.createTime)).not.toContain('T')
    expect(String(row.createTime)).not.toContain('Z')
  })

  test('boolean 列 → true / false（不是 0/1、不是 "t"）', async () => {
    const on = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotProtocol'), BIG_ID, '2002'), 'iotProtocol')
    expect(on.builtin).toBe(true)
    expect(typeof on.builtin).toBe('boolean')
    const off = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotProtocol'), ID.protocolSparse, '2002'), 'iotProtocol(sparse)')
    expect(off.builtin).toBe(false)
    const file = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'storedFile'), ID.storedFile, '2002'), 'storedFile')
    expect(file.publicAccess).toBe(true)
    const account = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'mailAccount'), ID.mailAccount, '2002'), 'mailAccount')
    expect(account.sslEnable).toBe(true)
    expect(account.starttlsEnable).toBe(false)
  })

  test('jsonb 列 → 已解析的结构（不是 JSON 字符串）', async () => {
    const alert = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotAlertConfig'), ID.alertConfig, '2002'), 'iotAlertConfig')
    expect(alert.receiveTypes).toEqual([1, 2])
    expect(alert.sceneRuleIds).toEqual([7])
    const log = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'mailLog'), ID.mailLog, '2002'), 'mailLog')
    expect(log.params).toEqual({ k: 'v' })
    expect(log.toMails).toEqual(['a@x'])
    expect(log.ccMails).toEqual([])
  })

  test('`text` 列存的 JSON 原样透传（`iotProtocol.config` 是 text，不是 jsonb）', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotProtocol'), BIG_ID, '2002'), 'iotProtocol')
    // 这一列在库里是 `text`，原文就是它该被交出去的东西 —— 解析了反而是契约变更。
    expect(row.config).toBe('{"a":1}')
  })
})

// ================================================================== id 视图与 null

describe('id 视图与 null 的两种处置', () => {
  test('普通标量给 null 时**键缺席**（`iotProtocol.description` / `config`）', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotProtocol'), ID.protocolSparse, '2002'), 'iotProtocol(sparse)')
    const keys = Object.keys(row)
    // 两列在库里都是 NULL（夹具没给），于是整键不出现 —— `'x' in row` 是前端分支。
    expect(keys).not.toContain('description')
    expect(keys).not.toContain('config')
    // 有值的标量当然在。
    expect(keys).toContain('protocolType')
    expect(row.protocolType).toBe(1)
  })

  test('无列的 id 视图恒给 `[]`（`pushRecipientIds`），不缺席也不 null', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotAlertConfig'), ID.alertConfigNoEdges, '2002'), 'iotAlertConfig')
    // `pushRecipientIds` 在库里**没有列**（`columnTypes.has()` 为假），值由关联投影算出来；
    // 一条边都没有时是与 Jimmer 非空集合 DTO 同形的 `[]`。
    expect(row.pushRecipientIds).toEqual([])
    expect(row.pushRecipients).toEqual([])
    expect(Object.keys(row)).toContain('pushRecipientIds')
  })

  test('强类型 DTO 槽位：子键缺席补 null、未知键丢（`protocolSpec` 一族）', async () => {
    // 契约里 `protocolSpec` 的类型是 `object`，`cellOf()` 照它走就会**原样透传**；
    // 而 JVM 上这一列是强类型 DTO，Jackson 序列化时子键**恒全出**（缺席补 `null`）、
    // 未知键丢掉。两者对同一个 `jsonb` 列给出不同形状：
    //
    //   库里 {"s7":{"byteOffset":0}}
    //   JVM  {"modbus":null,"s7":{"area":null,"areaNumber":null,"byteOffset":0,"bitOffset":null}}
    //   透传 {"s7":{"byteOffset":0}}                     ← 差 3 个子键 + 1 个顶层键
    //
    // 这在前端不是审美问题：`row.protocolSpec.s7.bitOffset` 从 `undefined` 变 `null`，
    // `?? null` 与直接取会走到不同分支。
    const sparse = rowOrFail(
      await harness.read.findOne(specOf(harness.catalog, 'iotThingModel'), ID.thingModelSparse, '2002'),
      'iotThingModel(sparse)',
    )
    expect(sparse.protocolSpec).toEqual({
      modbus: null,
      s7: { area: null, areaNumber: null, byteOffset: 0, bitOffset: null },
    })
    // `propertySpec` 的 DTO 没有可序列化字段 ⇒ 恒空对象。库里存的就是空对象，
    // 它**算非空**（所以键要在），判据不能用「键数为 0」。
    expect(sparse.propertySpec).toEqual({})
    // 这一行没给 `serviceSpec` / `eventSpec`，两键都缺席（列是 NULL）。
    expect(Object.keys(sparse)).not.toContain('serviceSpec')
    expect(Object.keys(sparse)).not.toContain('eventSpec')

    const noisy = rowOrFail(
      await harness.read.findOne(specOf(harness.catalog, 'iotThingModel'), ID.thingModelNoisy, '2002'),
      'iotThingModel(noisy)',
    )
    // 顶层未知键 `top` 丢、`modbus` 里的未知键 `zzz` 丢、`s7` 里的 `extra` 丢。
    expect(noisy.protocolSpec).toEqual({
      modbus: { offset: 1 },
      s7: { area: 'DB', areaNumber: 2, byteOffset: 3, bitOffset: 4 },
    })
    // `serviceSpec` 只留 `value`（库里 `{"a":1}` → `{"value":null}`）。
    expect(noisy.serviceSpec).toEqual({ value: null })
    expect(noisy.eventSpec).toEqual({})
  })

  test('有列的 id 视图给 null 时**键仍在**（值 `null`），普通标量才缺席', async () => {
    // `contract-rows.ts` 文件头第 3 条写的就是这条，JVM 实测逐字相同：
    //
    //   GET /system/mail-log/page
    //   {"id":"8990000000000000002","createTime":"…","title":"emptyparam",
    //    "params":{},"accountId":null,"templateId":null}
    //
    // 这条曾经是**实现与文档不符**：有列的 id 视图走 `cellOf()`，
    // 而 `cellOf()` 对 `null` 回 `ABSENT` 哨兵（「普通标量缺席」的语义）⇒ 键缺席。
    // 修法在 `rowOf()`：`cellOf()` 给出 `ABSENT` 而属性是 id 视图时，仍写 `null`
    // （`array` 给 `[]`）。
    const log = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'mailLog'), ID.mailLogNoIds, '2002'), 'mailLog(no ids)')
    expect(log.accountId).toBeNull()
    expect(log.templateId).toBeNull()
    expect(Object.keys(log)).toContain('accountId')
    expect(Object.keys(log)).toContain('templateId')
    // 但**关联对象**仍然不产出：`fillOne` 查不到目标时这一位没有值可给。
    // （JVM 在「关联目标被逻辑删除」时给 `account: null`；「外键本身是 NULL」时
    // 两个 `*Id` 在、对象不在 —— 与这里同形。）
    expect(Object.keys(log)).not.toContain('account')
    expect(Object.keys(log)).not.toContain('template')

    // 普通标量给 null 仍然是**键缺席**（对照，判据不混用）。
    // 夹具这一行只给了 `content`，`sendTime` / `sendStatus` / `userType` 都是 NULL。
    expect(Object.keys(log)).not.toContain('sendTime')
    expect(Object.keys(log)).not.toContain('sendStatus')
    expect(Object.keys(log)).not.toContain('userType')
    // 给了值的普通标量照常出现 —— 否则上面的三条「缺席」可能只是整行没读出来。
    expect(log.content).toBe('c2')

    // `deviceId` / `device` 都不在 `iotDeviceCommandLog` 的键序白名单里
    // （契约有 `deviceId`，但 `fetchPaths` 没有 `device.*`），所以这里只证明
    // 「没被上面的修复顺手带出来」。
    const command = rowOrFail(
      await harness.read.findOne(specOf(harness.catalog, 'iotDeviceCommandLog'), ID.commandLogNoIds, '2002'),
      'iotDeviceCommandLog(no ids)',
    )
    expect(Object.keys(command)).not.toContain('deviceId')
    expect(Object.keys(command)).not.toContain('device')
    // 它的 id 视图叫 `thingModelId`，在白名单里、也有列 ⇒ 现在给 `null`。
    expect(command.thingModelId).toBeNull()
    expect(Object.keys(command)).not.toContain('thingModel')
  })
})

// ================================================================== 计算列

describe('计算列 storedFile.url', () => {
  test('url = `/infra/file/content/<id>`，而库里没有这一列', async () => {
    const spec = specOf(harness.catalog, 'storedFile')
    const row = rowOrFail(await harness.read.findOne(spec, ID.storedFile, '2002'), 'storedFile')
    expect(row.url).toBe(`/infra/file/content/${ID.storedFile}`)
    // 三件事一起钉：库里没列、投影清单里没有它、放在读侧算。
    expect(spec.columnTypes.has('url')).toBe(false)
    expect(projectionOf(spec)).not.toContain('url')
    expect(projectionOf(spec)).toContain('contentSha256')
  })
})

// ================================================================== 字典翻译

describe('`_dictText`（读侧查不到给空串）', () => {
  test('查得到给 label，查不到给 `\'\'`（不是缺键）', async () => {
    const enabled = rowOrFail(
      await harness.read.findOne(specOf(harness.catalog, 'mailTemplate'), ID.mailTemplateEnabled, '2002'),
      'mailTemplate(status=1)',
    )
    // `common_status` 种子：0 → 关闭、1 → 开启。
    expect(enabled.status_dictText).toBe('开启')

    const unknown = rowOrFail(
      await harness.read.findOne(specOf(harness.catalog, 'mailTemplate'), ID.mailTemplateUnknown, '2002'),
      'mailTemplate(status=99)',
    )
    // 字典里只有 0/1。JVM 的读侧 DTO 这里给**空串**，写侧给**整键缺席** —— 两条
    // DTO 路径，不是缺陷（`dictionary.ts` 文件头那张表）。`toHaveProperty` 而不是
    // `toBe('')`：空串与缺键在 `===` 上分不清，但 `'x' in row` 分得清。
    expect(unknown).toHaveProperty('status_dictText')
    expect(unknown.status_dictText).toBe('')
  })

  test('`_dictText` 恒在**最后**一位；契约里带 `dictionaryCode` 但白名单外的属性没有它', async () => {
    const enabled = rowOrFail(
      await harness.read.findOne(specOf(harness.catalog, 'mailTemplate'), ID.mailTemplateEnabled, '2002'),
      'mailTemplate(status=1)',
    )
    const keys = Object.keys(enabled)
    expect(keys).toEqual([...measuredKeyOrder('mailTemplate'), 'status_dictText'])
    expect(keys[keys.length - 1]).toBe('status_dictText')

    // 反过来：`iotFaultAlarm` 的四个属性在契约里都有 `dictionaryCode`，但 JVM 的
    // ResponseFetcher 没翻译它们 ⇒ 响应里一个 `_dictText` 都没有。按契约推会凭空
    // 多出四个键，而「响应里多一个键」在前端是 `'x_dictText' in row` 由 false 变 true。
    const alarm = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarm, '2002'), 'iotFaultAlarm')
    expect(Object.keys(alarm).filter((key) => key.endsWith('_dictText'))).toEqual([])
    const protocol = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotProtocol'), BIG_ID, '2002'), 'iotProtocol')
    expect(Object.keys(protocol).filter((key) => key.endsWith('_dictText'))).toEqual([])
  })
})

// ================================================================== 关联投影

describe('关联投影（按 fetchPaths，一趟 in）', () => {
  test('iotFaultAlarm：device + processor 与 deviceId / processorId 同时出现', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarm, '2002'), 'iotFaultAlarm')
    const device = row.device as Record<string, unknown>
    const processor = row.processor as Record<string, unknown>
    expect(device.id).toBe(ASSOC.device)
    expect(device.name).toBe('DEV-1')
    // 关联对象里的编号也是字符串（`bigint` 列同样 `cast(… as text)`）。
    expect(typeof device.id).toBe('string')
    expect(row.deviceId).toBe(ASSOC.device)
    expect(processor.id).toBe(ASSOC.user)
    expect(processor.username).toBe('u1')
    // `system_users` 的 `password` 在**关联对象里是有**的（JVM 没做脱敏，照抄）。
    expect(processor.password).toBe('pwd')
    expect(row.processorId).toBe(ASSOC.user)
    // `fault-alarm` 的 device 多两个键，两个**恒在**：本夹具没建分类映射行，
    // 于是一位是空数组（不是缺席）。
    //
    // 这一格曾经钉错了方向：旧断言写「没建映射 ⇒ 两位都缺席」，而真库实测
    // （48099，178 行 `/page` + 逐条 `/get`）带 `device` 的行**没有一行**缺这两个键 ——
    // 没有分类的设备回的是 `"categories": [], "categoryIds": []`。缺键的症状是
    // 「设备恰好没有分类的那几行，`device` 里少两个键」。
    expect(device.categories).toEqual([])
    expect(device.categoryIds).toEqual([])
  })

  /**
   * `powerFaultPrediction` 与 `iotFaultAlarm` 的 `device` 形状必须一致。
   *
   * 两者的契约 `fetchPaths` 都写了 `device.categories.id` / `device.categories.name`。
   * 早先的实现按**模型名**（`=== 'iotFaultAlarm'`）决定补不补这两个键，于是同一台
   * 设备在故障预警表里少 `categories` / `categoryIds`，在告警表里却有 —— 前端对
   * 前者写 `device.categories.map(...)` 就整页 500，对后者正常。
   *
   * 判据改到契约的 `fetchPaths` 之后，这一格自然成立；本用例同时钉住「两个模型的
   * device 键集相同」这条形状约束，避免以后又出现按模型名分支。
   */
  test('powerFaultPrediction 的 device 也带 categories / categoryIds（与 iotFaultAlarm 同形）', async () => {
    const prediction = rowOrFail(
      await harness.read.findOne(specOf(harness.catalog, 'powerFaultPrediction'), ID.powerFaultPrediction, '2002'),
      'powerFaultPrediction',
    )
    const predictionDevice = prediction.device as Record<string, unknown>
    expect(predictionDevice.id).toBe(ASSOC.device)
    expect(predictionDevice.name).toBe('DEV-1')
    // 与 alert 一侧**同一个**设备、同一份分类映射，所以两边两个键都必须存在且相等。
    const alarm = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarm, '2002'), 'iotFaultAlarm')
    const alarmDevice = alarm.device as Record<string, unknown>
    expect(predictionDevice.categories).toEqual(alarmDevice.categories)
    expect(predictionDevice.categoryIds).toEqual(alarmDevice.categoryIds)
    expect(Object.keys(predictionDevice)).toEqual(Object.keys(alarmDevice))
  })

  test('`processor` 是**整份**用户 DTO（23 键），不是「用得上那几个」', async () => {
    // 真库对拍（2026-12-02，`wt_imp_jvm`）：JVM 的 `/iot/fault-alarm/get` 回
    // 23 个键，而 TS 当时只回 10 个 —— 少的是 `avatar` / `detailAddress` /
    // `email` / `entryDate` / `idCard` / `loginDate` / `loginIp` / `mobile` /
    // `nation` / `nativePlace` / `realname` / `remark` / `workNo` 这 13 个。
    //
    // 后果不止「少几个键」：导出 `负责人` 列写的是
    // `realname ?: nickname ?: username`，而 `realname` 根本没被选出来 ——
    // 三级回退在真实数据上永远从第二级开始，导出的名字是错的。
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarm, '2002'), 'iotFaultAlarm')
    const processor = row.processor as Record<string, unknown>
    // 键集：22 个读侧键里，本夹具只填了 7 列，其余列 NULL ⇒ 键缺席。
    // 所以断言的是「列声明了、值给了就出」，以及**顺序**：
    // 键序照抄 JVM 的响应原文：`id`、`createTime`、`updateTime`，其后是列名字母序。
    expect(Object.keys(processor)).toEqual([
      'id', 'createTime', 'updateTime', 'avatar', 'detailAddress', 'email', 'entryDate',
      'idCard', 'loginDate', 'loginIp', 'mobile', 'nation', 'nativePlace', 'nickname',
      'password', 'realname', 'remark', 'sex', 'status', 'tenantId', 'userType',
      'username', 'workNo',
    ])
    // 三级回退的第一级现在真的在（`realname`）：
    expect(processor.realname).toBe('真名')
    expect(processor.mobile).toBe('13000000001')
  })

  test('`processor` 的键**不按租户过滤**（与 `device` 相反，JVM 实测）', async () => {
    // `iot_fault_alarm.processor_id` 可以指向**别的租户**的用户：真库上 3 条
    // （告警租户 2002、用户租户 3000），JVM 照样把那个用户投影出来。
    //
    // 这条与 `device` 那两条**判据相反**，不是不一致：`processor_id` 由
    // `/iot/fault-alarm/process` 从令牌里取，不来自请求体，所以「按外键直取」
    // 不构成越权；`device_id` 则来自业务数据本身。
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarmOtherTenantProcessor, '2002'), 'iotFaultAlarm')
    // 主表行（租户 2002）看得见 —— 它自己没有跨租户问题。
    expect(row.id).toBe(ID.faultAlarmOtherTenantProcessor)
    // 而 `processor` 指向租户 3000 的用户，**仍然出**：
    const processor = row.processor as Record<string, unknown>
    expect(processor).toBeDefined()
    expect(processor.id).toBe(ASSOC.userOtherTenant)
    expect(processor.tenantId).toBe('3000')
    // 同一个用户的 `processorId`（有列的 id 视图）也照常给。
    expect(row.processorId).toBe(ASSOC.userOtherTenant)
  })

  test('嵌套 `device.config`：DTO 子对象与子字段都**恒在**，缺席补 `null`', async () => {
    // 库里存的是 `{"modbus":{"host":"h"}}`。252 实测（`/iot/device-event/page`
    // 与 `/iot/device/get`）JVM 回：
    //   {"modbus":{"host":"h","port":null,"unitId":null,"baseAddress":null},"s7":null}
    // 上一版按「普通标量 null ⇒ 键缺席」处理，回的是 `{"modbus":{"host":"h"},"s7":null}`
    // —— 三个子键静默消失，前端 `config.modbus.port ?? 502` 会拿到默认值而不是
    // 「没配」。这条与 `protocolSpec` 那条是同一个判据在两层嵌套上的两个面：
    // 强类型 DTO 槽位一律「键恒在」。
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarm, '2002'), 'iotFaultAlarm')
    const config = (row.device as Record<string, unknown>).config as Record<string, unknown>
    expect(config).toEqual({
      modbus: { host: 'h', port: null, unitId: null, baseAddress: null },
      s7: null,
    })
    // 键序也是判据（照 DTO 的字段声明序，不是字典序）。
    expect(Object.keys(config.modbus as object)).toEqual(['host', 'port', 'unitId', 'baseAddress'])
    expect(Object.keys(config)).toEqual(['modbus', 's7'])
  })

  test('iotDeviceCommandLog：响应里没有 device（契约有、fetchPaths 没有）', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotDeviceCommandLog'), ID.commandLog, '2002'), 'iotDeviceCommandLog')
    expect('device' in row).toBe(false)
    expect('deviceId' in row).toBe(false)
    // 同一张表的 `thingModel` 在，且只取 `fetchPaths` 里列出的那几位
    // （`description` / `id` / `identifier` / `name`），键序也是实测的。
    const thingModel = row.thingModel as Record<string, unknown>
    expect(Object.keys(thingModel)).toEqual([
      'id', 'createTime', 'updateTime', 'accessMode', 'dataType', 'description',
      'identifier', 'name', 'type', 'unit',
    ])
    expect(thingModel.identifier).toBe('ident')
  })

  test('iotProtocolField：没有 protocol / protocolId（两者都不在 fetchPaths 里）', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotProtocolField'), ID.protocolField, '2002'), 'iotProtocolField')
    expect('protocol' in row).toBe(false)
    // 这一张比 command-log 更极端：`protocolId` 有列、有值、契约也声明了，仍然不出现。
    expect('protocolId' in row).toBe(false)
  })

  test('mailLog：`account` / `template` / `template.account` 三层一次取回', async () => {
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'mailLog'), ID.mailLog, '2002'), 'mailLog')
    const account = row.account as Record<string, unknown>
    const template = row.template as Record<string, unknown>
    expect(account.host).toBe('smtp.x')
    // 关联对象里的 `port` 是 number（`mailAccountViewOf` 走 `numberOf`），
    // 与主表 `mailAccount.port` 的 int32 收口同形。
    expect(account.port).toBe(465)
    expect(typeof account.port).toBe('number')
    // `system_mail_account` 的 `password` 在**关联对象里也没有** —— 与主表一致。
    expect(Object.keys(account)).not.toContain('password')
    // 二级关联：`template.account.*`。
    const nested = template.account as Record<string, unknown>
    expect(nested.id).toBe(ASSOC.mailAccount)
    expect(nested.mail).toBe('a@x')
  })

  test('嵌套视图 `template` 里的 `accountId` **恒在**（null 也出键）', async () => {
    // 这一位是**嵌套**视图（`mailTemplateViewOf`），走的不是主表的 `rowOf()`，
    // 所以 id 视图的「键恒在」语义要在这里**单独**成立。
    //
    // 实测（`:48095`，JVM）—— 模板 `2126898481453551616` 的 `account_id` 是 NULL：
    //
    //   GET /system/mail-log/page
    //   "template": { …, "params": ["name"], "accountId": null }
    //
    // 键在、值 null。此前 `mailTemplateViewOf()` 写的是
    // `present('accountId', text(row.accountId))`，NULL 那一列让整键消失 ——
    // 于是同一份数据在「顶层 mail-template 分页」里键在（走 `rowOf()`）、
    // 在「嵌套进 mail-log」里键缺席（走这个函数）。前端按 `'accountId' in t`
    // 分支时表现为两个页面行为不一致。
    const withAccount = rowOrFail(
      await harness.read.findOne(specOf(harness.catalog, 'mailLog'), ID.mailLog, '2002'),
      'mailLog',
    )
    const template = withAccount.template as Record<string, unknown>
    // 有外键时是十进制**字符串**（`bigint` 列，与 `deviceId` 同口径）。
    expect(template.accountId).toBe(ASSOC.mailAccount)
    expect(typeof template.accountId).toBe('string')

    // 外键为 NULL 那一行：`mailTemplateUnknown` 没有 `accountId`。
    await insert('mailLog', {
      id: '1810000000000000099', createTime: T, updateTime: T, updater: '1', creator: '1',
      content: 'c', params: '{}', title: 't', userId: '1', userType: 2,
      toMails: '[]', ccMails: '[]', bccMails: '[]',
      accountId: null, templateId: ID.mailTemplateUnknown,
    })
    const sparse = rowOrFail(
      await harness.read.findOne(
        specOf(harness.catalog, 'mailLog'),
        '1810000000000000099',
        '2002',
      ),
      'mailLog(sparse template)',
    )
    const sparseTemplate = sparse.template as Record<string, unknown>
    expect(Object.keys(sparseTemplate)).toContain('accountId')
    expect(sparseTemplate.accountId).toBeNull()
    // 对照：**关联对象** `account` 才是真缺席（外键为空时 Jimmer 连对象都不给）。
    expect(Object.keys(sparseTemplate)).not.toContain('account')
  })

  test('一批行只发一趟 `in (…)`：行数从 1 变 6，关联 `selects` 仍是 3 次', async () => {
    const counter = { pages: 0, selects: 0 }
    const read = ContractReadService.of(countingDb(database.db, counter))
    const spec = specOf(harness.catalog, 'iotFaultAlarm')

    await read.findOne(spec, ID.faultAlarm, '2002')
    // 一次 get：1 趟 count+rows（`pages`）+ device / processor / device-category 各一趟。
    expect(counter.pages).toBe(1)
    expect(counter.selects).toBe(3)

    const beforePages = counter.pages
    const beforeSelects = counter.selects
    const page = await read.page(spec, 1, 50, {}, '2002')
    // 这一页里有 6 行（3 行共用同一批关联、1 行只有 `deleted=1` 的设备、
    // 1 行只有别的租户的设备、1 行双 NULL）。逐行查会是 6×2 起；一趟 `in` 就还是 3。
    expect(page.list.length).toBeGreaterThanOrEqual(6)
    expect(counter.pages - beforePages).toBe(1)
    expect(counter.selects - beforeSelects).toBe(3)
  })

  test('`loadContractCrudCatalog()` 自己就登记了关联描述符（装配缺口已补）', async () => {
    // 本条曾经钉的是一个**真缺陷**：`associationDescriptors()` 原先只有「定义」与
    // 「从 index 导出」两处引用，`loadContractCrudCatalog()` 只登记 18 张主表 ——
    // 于是真装配下带关联的读会抛
    // `tgm-ext: 模型 "ContractViewIotDevice" 没有对应的描述符`，
    // 六条基址（fault-alarm / device-command-log / thing-binding / mail-log /
    // mail-template / alert-config）全部 500。
    //
    // 现在 `loadContractCrudCatalog()` 把关联描述符与主表描述符放在**同一次**
    // `useDescriptors()` 里登记（分两次会被「整组替换」语义吞掉前者）。
    // 判据有三半，缺一条就可能是「用例自己垫了一份」而不是「生产装配能用」：
    // 1. 关联读能跑通（本文件**没有**任何手工 `useDescriptors`）；
    // 2. 登记的描述符数量 = 17 张主表 + 11 张关联目标表；
    // 3. 关联描述符的名字确实在登记表里（不是被 `selects()` 当成静态实体蒙到）。
    expect(database.db.inspect().runtimeDescriptors).toBeGreaterThanOrEqual(17 + 11)
    for (const model of [ASSOCIATION_MODELS.iotDevice, ASSOCIATION_MODELS.systemUser]) {
      expect(descriptorOfModelNamed(model)).toBeDefined()
    }
    const row = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarm, '2002'), 'iotFaultAlarm')
    expect((row.device as Record<string, unknown>).id).toBe(ASSOC.device)
    expect((row.processor as Record<string, unknown>).id).toBe(ASSOC.user)
  })
})

// ================================================================== 关联可见性

describe('关联可见性（逻辑删除 + 租户）', () => {
  test('租户隔离生效：别的租户的推送对象 / 设备不出现在结果里', async () => {
    const alert = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotAlertConfig'), ID.alertConfig, '2002'), 'iotAlertConfig')
    const ids = (alert.pushRecipients as readonly Record<string, unknown>[]).map((item) => item.id)
    // 三条边都挂在同一行上、目标行的租户分别是 2002 / 3000 / 2002：
    // 别的租户那一条必须被滤掉，否则 `/get` 会把别人的接收人一起返回（越权读）。
    expect(ids).not.toContain(ASSOC.recipientOtherTenant)
    expect(ids).toContain(ASSOC.recipient)
    // 逻辑删掉的那条也**不在**（见下一条用例的说明）。
    expect(ids).not.toContain(ASSOC.recipientDeleted)
    // 顺序是库返回序（中间表的 `selects` 没有 ORDER BY），所以按集合断言。
    expect([...ids].sort()).toEqual([ASSOC.recipient])

    const alarm = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarmOtherTenant, '2002'), 'iotFaultAlarm(other tenant)')
    // 关联目标在别的租户：对象**与它的 id 视图一起**变成 `null`。
    //
    // 这一格是 2026-12-03 被真库对拍推翻的（48099，同库 `wt_imp_jvm`，三条独立证据）：
    // `5550000000000000216`（设备租户 3000）/ `5550000000000000212`（设备 `deleted=1`）/
    // `2126829607911641088`（设备行不存在）的 `deviceId` 在 JVM 上**都是 `null`**。
    // 上一版断言的是 `deviceId` 保留外键原值 —— 那是 TS 自己的形状，不是 JVM 的。
    //
    // 为什么必须对齐：`deviceId` 存在而 `device` 缺席时，前端按
    // `deviceId ? 查详情 : 跳过` 分支，会对一条**已经看不见的设备**发请求。
    expect('device' in alarm).toBe(false)
    expect(alarm.deviceId).toBeNull()
  })

  test('`deleted=1` 的关联行**不**被投影（此前是整条过滤静默失效）', async () => {
    // 这一条以前钉的是**缺陷**：`ASSOCIATION_SCOPE` 给四张表声明了 `deleted`，
    // 但 `ASSOCIATION_PROPERTIES`（「响应里出现哪些键」的清单）里没有 `deleted`，
    // 而 `selects()` 只选它拿到的那些列 ⇒ `inScope()` 读到的 `row[deleted]` 恒是
    // `undefined` ⇒ `String(value) === '1'` 恒假 ⇒ 逻辑删除过滤整条失效。
    //
    // 修法是 `projectionOf()`：**在 `selects()` 的参数上**把
    // `ASSOCIATION_SCOPE` 点名的过滤列并进去（`deleted` / `tenantId`），
    // 但**不**把它们加进 `ASSOCIATION_PROPERTIES` —— 那样 `deviceViewOf()`
    // 会多出一个 `deleted` 键，那是前端契约变更。
    //
    // 四张带 `deleted` 的关联表全覆盖：`iot_device`（fault-alarm 的 `device`）/
    // `iot_thing_model`（command-log 的 `thingModel`）/ `iot_push_recipient` /
    // `iot_scene_rule`（后者见下一条用例）。
    const alert = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotAlertConfig'), ID.alertConfig, '2002'), 'iotAlertConfig')
    const ids = (alert.pushRecipients as readonly Record<string, unknown>[]).map((item) => item.id)
    expect(ids).not.toContain(ASSOC.recipientDeleted)

    const alarm = rowOrFail(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarmDeletedDevice, '2002'), 'iotFaultAlarm(deleted device)')
    // 对象不产出，且有列的 id 视图（`deviceId`）也压成 `null` ——
    // JVM 的 `@IdView` 与对象是同一次 fetch 的产物，关联不可见时两者一起为 `null`
    // （真库实测见上一条用例的注释）。
    expect('device' in alarm).toBe(false)
    expect(alarm.deviceId).toBeNull()

    const command = rowOrFail(
      await harness.read.findOne(specOf(harness.catalog, 'iotDeviceCommandLog'), ID.commandLogDeletedThingModel, '2002'),
      'iotDeviceCommandLog(deleted thingModel)',
    )
    expect('thingModel' in command).toBe(false)
  })

  test('场景规则边：同一趟 `in`、同一套可见性判据（含上面那个 `deleted` 缺口）', async () => {
    // `sceneRules.*` 这一支在**真目录里到不了**：18 份契约的 `fetchPaths` 没有一份
    // 含 `sceneRules.`（`iotAlertConfig` 只有 `pushRecipients.*`）。所以直接调
    // `associationViewsOf()` 并把 `fetchPaths` 补上 —— 这是唯一能覆盖该分支的入口，
    // 而且它正是 `viewsOf` 内部调的那个函数，判据同源。
    const base = specOf(harness.catalog, 'iotAlertConfig')
    const spec: ContractCrudSpec = { ...base, fetchPaths: [...base.fetchPaths, 'sceneRules.id'] }
    const rows: readonly Record<string, unknown>[] = [{ id: ID.alertConfigSceneEdges }]

    const sameTenant = await associationViewsOf(database.db, spec, rows, '2002')
    const ids = (sameTenant[0]?.sceneRules as readonly Record<string, unknown>[]).map((item) => item.id)
    // 存在的那条在；别的租户的不在；`deleted=1` 那条也不在（见上一条）。
    expect(ids).toContain(ASSOC.sceneRule)
    expect(ids).not.toContain(ASSOC.sceneRuleOtherTenant)
    expect(ids).not.toContain(ASSOC.sceneRuleDeleted)
    // `sceneRuleIds`（无列 id 列表）与对象列表同源、同序。
    expect(sameTenant[0]?.sceneRuleIds).toEqual(ids)

    // 未登录上下文（`tenantId === null`）：**租户**条件整条不加，但**逻辑删除**
    // 条件照旧生效 —— 两条条件是独立的，`null` 只影响前者
    // （与 JVM 的 `tenantCondition` 在 `?: return null` 时同形）。
    const anonymous = await associationViewsOf(database.db, spec, rows, null)
    const allIds = (anonymous[0]?.sceneRules as readonly Record<string, unknown>[]).map((item) => item.id)
    expect([...allIds].sort()).toEqual([ASSOC.sceneRule, ASSOC.sceneRuleOtherTenant].sort())
  })

  test('主表自己的逻辑删除 / 租户条件照常生效（对照组）', async () => {
    // 关联那一层有缺口，但主表这一层没有 —— 这一条防止「顺手把 scope 一起改坏」。
    // 一个 `tenantId = 3000` 的上下文看不到 2002 的告警。
    const other = await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), ID.faultAlarm, otherTenantContext().visitTenantId ?? null)
    expect(other).toBeNull()
    // 一个 `deleted = 1` 的主表行在 `/get` 里也不可见（夹具里没有这样的行，
    // 所以用「不存在的 id」的对照：回 `null` 而不是抛 404）。
    expect(await harness.read.findOne(specOf(harness.catalog, 'iotFaultAlarm'), '1810000000000000999', '2002')).toBeNull()
  })
})

// ================================================================== 排序来源

describe('排序来源：simpleList 无 ORDER BY（除非手写覆盖），listByCondition 是 id DESC，page 用 defaultOrders', () => {
  /** `uploadTime` 倒序（= `iot_device_data.defaultOrders`）。 */
  const BY_UPLOAD_TIME = [ID.deviceData2, ID.deviceData4, ID.deviceData0, ID.deviceData3, ID.deviceData1]
  /** `id` 倒序 —— `listByCondition` 的**恒定**排序。 */
  const BY_ID_DESC = [ID.deviceData4, ID.deviceData3, ID.deviceData2, ID.deviceData1, ID.deviceData0]

  test('page 用 `defaultOrders`（iotDeviceData 是 uploadTime DESC）', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    expect(ordersOf(spec)).toEqual([{ property: 'uploadTime', direction: 'desc' }])
    const page = await harness.read.page(spec, 1, 10, {}, '2002')
    expect(page.list.map((row) => row.id)).toEqual(BY_UPLOAD_TIME)
    // 列的插入序与 `uploadTime` 序是**反的**（夹具刻意如此），所以这条断言
    // 不可能被「恰好按 id 或按物理序返回」蒙对。
    expect(page.list.map((row) => row.uploadTime)).toEqual([
      '2024-01-05 00:00:00', '2024-01-04 00:00:00', '2024-01-03 00:00:00',
      '2024-01-02 00:00:00', '2024-01-01 00:00:00',
    ])
  })

  test('listByCondition **不读** `defaultOrders`：恒是 `id DESC`', async () => {
    // 这一条是 252 真库实测推翻上一版的：`iotDeviceData` 的
    // `POST /list-by-condition {}` 回 `0403 0402 0401 0101`（id DESC），
    // 而同表的 `GET /page` 回 `0101 0402 0403 0401`（uploadTime DESC）。
    // 两者不同源，所以「跑通任一条」都不能证明另一条对。
    const spec = specOf(harness.catalog, 'iotDeviceData')
    const rows = await harness.read.listByCondition(spec, {}, '2002')
    expect(rows.map((row) => row.id)).toEqual(BY_ID_DESC)
    // 反证：若它错用了 `ordersOf(spec)`，序列会等于 `BY_UPLOAD_TIME`。
    expect(rows.map((row) => row.id)).not.toEqual(BY_UPLOAD_TIME)
    expect(rows.map((row) => row.uploadTime)).toEqual([
      '2024-01-04 00:00:00', '2024-01-02 00:00:00', '2024-01-05 00:00:00',
      '2024-01-01 00:00:00', '2024-01-03 00:00:00',
    ])
  })

  test('listByCondition 对 `sceneRuleIds` 不生成 WHERE：数组过滤回全量', async () => {
    // 真库上夹具有三条 `iotAlertConfig`。`sceneRuleIds` 虽然对应 `scene_rule_ids
    // jsonb` 列，JVM 实体没有映射这一列，构造时按无列 `List<long>` 只校验形状。
    // 修复前这里会拿 `[]` / `[1]` 去比 jsonb，回 0 行。
    const spec = specOf(harness.catalog, 'iotAlertConfig')
    const baseline = await harness.read.listByCondition(spec, {}, '2002')
    expect(baseline).toHaveLength(3)
    const empty = await harness.read.listByCondition(spec, { sceneRuleIds: [] }, '2002')
    expect(empty.map((row) => row.id)).toEqual(baseline.map((row) => row.id))
    const one = await harness.read.listByCondition(spec, { sceneRuleIds: [1] }, '2002')
    expect(one.map((row) => row.id)).toEqual(baseline.map((row) => row.id))
  })

  test('listByCondition 对关联属性显式 null 不生成 WHERE', async () => {
    // JVM 在 34 个关联位置上实测 `{"…":null}` 回 200 与全量。纯判据层的
    // `contract-filters.test.ts` 已钉住返回空判据；这里再走一次真实 PostgreSQL，
    // 防止渲染层把空判据错误地变成 `IS NULL`。
    const spec = specOf(harness.catalog, 'iotAlertConfig')
    const baseline = await harness.read.listByCondition(spec, {}, '2002')
    const updaterNull = await harness.read.listByCondition(spec, { updater: null }, '2002')
    const creatorNull = await harness.read.listByCondition(spec, { creator: null }, '2002')
    expect(updaterNull.map((row) => row.id)).toEqual(baseline.map((row) => row.id))
    expect(creatorNull.map((row) => row.id)).toEqual(baseline.map((row) => row.id))
  })

  test('simpleList **不下发** ORDER BY：不抛错、条数对、集合对（不断言顺序）', async () => {
    const spec = specOf(harness.catalog, 'iotDeviceData')
    const rows = await harness.read.simpleList(spec, {}, '2002')
    // 顺序即库返回序（两种方言不同），协议上不承诺 —— 所以只断言集合。
    // 这一条的价值在于：`simpleList` 若被「顺手」加上 `ordersOf(spec)`，前端那六个
    // 别名端点的顺序就从「库序」变成「契约序」，而那是一次静默的行为变更。
    expect(rows).toHaveLength(5)
    expect([...rows.map((row) => row.id)].sort()).toEqual([...BY_UPLOAD_TIME].sort())
  })

  test('`simple-list` 的手写覆盖：只回 `status = 1`、按 id ASC、且不读任何查询参数', async () => {
    // 252 实测（`wt_user_probe`，6 行：13/14/15 + 三个雪花号，其中 13 / 14 /
    // 2127192423956959232 是 `status = 0`）：
    //
    //   GET /system/mail-template/simple-list                   → 3 行，id ASC
    //   GET /system/mail-template/simple-list?code=c            → 同 3 行
    //   GET /system/mail-template/simple-list?status=0          → 同 3 行
    //   GET /system/mail-template/simple-list?pageNo=2&pageSize=1 → 同 3 行
    //
    // 对照 JVM 的字节码：`MailApplicationServiceImpl.findEnabledTemplates` 的全部逻辑是
    // `templateService.page(1, -1, mapOf("status" to 1)).list.reversed()`
    // —— 不读 `call.request`，所以查询参数全部被忽略。
    // 通用 `simpleList` 回的是「无条件、无 ORDER BY」，6 行里含三行 status=0。
    const spec = specOf(harness.catalog, 'mailTemplate')
    expect(SIMPLE_LIST_SEMANTICS.mailTemplate).toEqual({ property: 'status', equals: 1 })

    // 夹具里 `status = 1` 的有三行：迁移种子的 `15`、`#…028`、以及关联目标那一行
    // `1830…020`。另外两行是 99 / 0 —— 判据是「只回 status=1 的」，不是「只回一行」。
    const enabled = [SEED_MAIL_TEMPLATE, ID.mailTemplateEnabled, ASSOC.mailTemplate].sort()
    const rows = await harness.read.simpleList(spec, {}, '2002')
    expect(rows.map((row) => row.id)).toEqual(enabled)
    // 对照组：`status = 1` 之外的两行（99 / 0）一行都不在。
    expect(rows.map((row) => row.id)).not.toContain(ID.mailTemplateUnknown)
    expect(rows.map((row) => row.id)).not.toContain(ID.mailTemplateDisabled)

    // 查询参数一律忽略：给 `status=0`（那两行的值）仍是同一份结果。
    const ignored = await harness.read.simpleList(spec, { status: ['0'] }, '2002')
    expect(ignored.map((row) => row.id)).toEqual(enabled)
    const ignoredByCode = await harness.read.simpleList(spec, { code: ['C9'] }, '2002')
    expect(ignoredByCode.map((row) => row.id)).toEqual(enabled)
  })

  test('`simple-list` 的手写覆盖：排序是 id **ASC**（JVM 的 page 是 id DESC + reversed）', async () => {
    // 判据只能靠多行才看得出：夹一行 `status = 1` 且 id 更小的进去，
    // 若沿用通用兜底的 `id DESC` 它就会排到最后。
    await insert('mailTemplate', {
      id: ID.mailTemplateSecond, createTime: T, updateTime: T, code: 'C2', content: 'b',
      name: 'n', status: 1, title: 'ti',
    })
    const rows = await harness.read.simpleList(specOf(harness.catalog, 'mailTemplate'), {}, '2002')
    // `15` < `#…028` < `#…033` < `1830…020`：四行的 id 升序。
    expect(rows.map((row) => row.id)).toEqual([
      SEED_MAIL_TEMPLATE, ID.mailTemplateEnabled, ID.mailTemplateSecond, ASSOC.mailTemplate,
    ])
    // 反证：若沿用通用兜底的 `id DESC`，序列恰好是它的倒序。
    expect(rows.map((row) => row.id)).not.toEqual([
      ASSOC.mailTemplate, ID.mailTemplateSecond, ID.mailTemplateEnabled, SEED_MAIL_TEMPLATE,
    ])
  })

  test('`ordersOf` 读契约 defaultOrders；空时才兜底 `id DESC`', async () => {
    expect(ordersOf(specOf(harness.catalog, 'iotProtocol'))).toEqual([{ property: 'id', direction: 'desc' }])
    // `iotFaultAlarm` 是唯一带 `defaultOrders` 的模型：冻结快照（两份方言）与
    // `backend-ts/tests/database/contract-snapshot-integrity.test.ts` 都钉住
    // `alarmTime DESC`。写成 `id DESC` 会掩盖「契约排序没被读」这条缺陷。
    expect(ordersOf(specOf(harness.catalog, 'iotFaultAlarm')))
      .toEqual([{ property: 'alarmTime', direction: 'desc' }])
    // 兜底那一条也要在真库上成立：两条同 `uploadTime` 之外无排序的模型里，
    // 后插的 id 更大 ⇒ `id DESC` 先回它。
    const rows = await harness.read.listByCondition(specOf(harness.catalog, 'iotFaultAlarm'), {}, '2002')
    const ids = rows.map((row) => String(row.id))
    expect(ids).toEqual([...ids].sort((left, right) => (left < right ? 1 : left > right ? -1 : 0)))
  })

  test('`modelNameOf` 返回本次目录加载绑定且稳定的描述符名', async () => {
    // 写侧的 `db.inserts()` / 读侧的 `db.pages()` 用的是同一个名字，两处口径
    // 分叉的症状是「这个模型读得到、写不进去」（或反过来）。
    const protocol = specOf(harness.catalog, 'iotProtocol')
    const mailLog = specOf(harness.catalog, 'mailLog')
    expect(modelNameOf(protocol)).toBe(modelNameOf(protocol))
    expect(modelNameOf(protocol).startsWith('ContractIotProtocol@')).toBe(true)
    expect(modelNameOf(mailLog).startsWith('ContractMailLog@')).toBe(true)
    expect(modelNameOf(protocol)).not.toBe(modelNameOf(mailLog))
    expect(descriptorOfModelNamed(modelNameOf(protocol))?.tableName).toBe(protocol.table)
    expect(descriptorOfModelNamed(modelNameOf(mailLog))?.tableName).toBe(mailLog.table)
  })
})

/**
 * `?confidence=` 的 `double` 判据必须穿过 `tgm-ext` 真的命中 `double precision`
 * 列。纯判据层只能证明「产出的是数字」，不能证明 PostgreSQL 绑参时没有把它当
 * 字符串做另一次隐式转换。种子行是 `confidence=0.75`、`riskScore=0.5`。
 */
test('查询串 double 判据在真 PostgreSQL 上按数值命中', async () => {
  const spec = specOf(harness.catalog, 'powerFaultPrediction')
  const page = await harness.read.page(
    spec, 1, -1, conditionsOf(new URLSearchParams('confidence=0.75')), '2002',
  )
  expect(page.total).toBe('1')
  expect(page.list[0]?.id).toBe(ID.powerFaultPrediction)
  const risk = await harness.read.page(
    spec, 1, -1, conditionsOf(new URLSearchParams('riskScore=0.5')), '2002',
  )
  expect(risk.total).toBe('1')
  expect(risk.list[0]?.id).toBe(ID.powerFaultPrediction)
})
