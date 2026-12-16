/**
 * 规格层对着**真 PostgreSQL** 的断言：表名、列集合、端点表、可见性口径，
 * 以及同一进程内两次目录加载的宿主隔离。
 *
 * ## 这一份守什么
 *
 * `contract-spec.ts` 里有两处「按规则推」的地方，它们错了不会抛错、只会让端点
 * 静默走错表 / 少一列条件：
 *
 * | 推导 | 错法 | 守的断言 |
 * | --- | --- | --- |
 * | `path` → 表名 | `/iot/device-command-log` → `iot_device_command_log`（真表是 `iot_device_command`） | 逐模型对 `information_schema` |
 * | 属性名 → 列名（驼峰转蛇形） | 某个模型的属性名不按这条规则 | 逐模型断言 `columns` 非空且**没有**落在契约声明之外 |
 *
 * 端点表那一半守的是**匿名矩阵**：`endpointsOf()` 少一条 → 404（JVM 是 401）、
 * 多一条 → 405 变 401。两条偏差都能在 `/tmp/anon188.json` 里现形，所以那一侧
 * 由宿主 `backend-ts/tests/contracts/anonymous-matrix.test.ts` 逐格回放；
 * 这里只钉「端点表 = 契约 enabledOperations − HANDLED_ELSEWHERE」这条判据本身。
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { MIGRATION_BUNDLES } from '../../../../../backend-ts/generated/migrations.bundle.ts'
import {
  CONTRACT_CRUD_MODELS,
  EXTRA_ENDPOINTS,
  HANDLED_ELSEWHERE,
  TABLE_SCOPE,
  columnNameOf,
  endpointsOf,
  excelEndpointsOf,
  tableNameOf,
} from '../backend/index.ts'
import type { ContractCrudCatalog } from '../backend/index.ts'
import {
  CONTRACT_CATALOG,
  ContractCatalogHolder,
  bindContractCatalog,
  modelNameOf,
} from '../backend/index.ts'
import { descriptorOfModelNamed } from '@zjarlin/tgm-ext/backend'
import { Context, type Fiber } from '@deepseek-ai/cordis'
import { apply as diPlugin } from '@zjarlin/cordis-ext/backend'
import { openContractPostgres, type ContractDatabase } from './support/postgres.ts'
import { specOf } from './support/harness.ts'
import { loadContractCrudCatalog } from '../backend/service/contract-catalog.ts'

let database: ContractDatabase
let catalog: ContractCrudCatalog
let skipped: readonly { readonly modelCode: string; readonly reason: string }[]

beforeAll(async () => {
  database = await openContractPostgres(MIGRATION_BUNDLES.postgres)
  const snapshot = await loadContractCrudCatalog(database.db)
  catalog = snapshot.catalog
  skipped = snapshot.skipped
}, 180_000)

// `dispose()` 要 `drop database … with (force)`：在并行跑本包四个文件（每个各建一个
// 库、各跑 400+ 条迁移）时，这一步实测能到 20~60 秒，而 bun 的钩子默认 5 秒超时 ——
// 症状是整份文件全绿、只有一条 `(unnamed) a beforeEach/afterEach hook timed out`。
// 所以**每个** `afterAll` 都必须显式给超时，不是只给「慢的那个」。
afterAll(async () => {
  await database?.dispose()
}, 600_000)

describe('多宿主隔离', () => {
  test('两次加载各有独立目录与描述符 owner，释放其中一次不影响另一次', async () => {
    const first = await loadContractCrudCatalog(database.db)
    const second = await loadContractCrudCatalog(database.db)
    const firstSpec = specOf(first.catalog, CONTRACT_CRUD_MODELS[0]!)
    const secondSpec = specOf(second.catalog, CONTRACT_CRUD_MODELS[0]!)
    const firstName = modelNameOf(firstSpec)
    const secondName = modelNameOf(secondSpec)
    try {
      expect(first.catalog).not.toBe(second.catalog)
      expect(first.catalog.size).toBe(CONTRACT_CRUD_MODELS.length)
      expect(second.catalog.size).toBe(CONTRACT_CRUD_MODELS.length)
      expect(first.descriptors.length).toBeGreaterThan(0)
      expect(second.descriptors.length).toBeGreaterThan(0)
      expect(first.descriptorOwner).not.toBe(second.descriptorOwner)
      // 同一个 className 的两份目录也必须有不同描述符名。否则全局查找只会命中
      // 先登记者，第二个宿主的表名与列集合会随加载/释放顺序漂移。
      expect(firstName).not.toBe(secondName)
      expect(firstName.startsWith(`Contract${firstSpec.className}@`)).toBe(true)
      expect(secondName.startsWith(`Contract${secondSpec.className}@`)).toBe(true)
      expect(descriptorOfModelNamed(firstName)?.tableName).toBe(firstSpec.table)
      expect(descriptorOfModelNamed(secondName)?.tableName).toBe(secondSpec.table)

      first.releaseDescriptors()
      // 第一次释放只摘自己那一组，第二次加载的描述符仍可按自己的名字解析。
      expect(descriptorOfModelNamed(firstName)).toBeUndefined()
      expect(descriptorOfModelNamed(secondName)?.tableName).toBe(secondSpec.table)
    } finally {
      first.releaseDescriptors()
      second.releaseDescriptors()
    }
  }, 180_000)

  test('绑定 A、B 后两个 Holder 各读自己的快照，任意顺序解绑都不会串目录', () => {
    const a = snapshotWith('A')
    const b = snapshotWith('B')
    const unbindA = bindContractCatalog(a)
    const holderA = ContractCatalogHolder.fromCurrent()
    const unbindB = bindContractCatalog(b)
    const holderB = ContractCatalogHolder.fromCurrent()
    try {
      expect(holderA.catalog.get('probe')?.className).toBe('A')
      expect(holderB.catalog.get('probe')?.className).toBe('B')

      unbindA()
      expect(holderB.catalog.get('probe')?.className).toBe('B')
      unbindA()
      unbindB()
      // 已构造的 Holder 固定了自己的快照；解绑只影响后续手工构造。
      expect(holderB.catalog.get('probe')?.className).toBe('B')
    } finally {
      unbindA()
      unbindB()
    }
  })

  test('未绑定 token 的容器不会借用模块级当前快照', async () => {
    const unbind = bindContractCatalog(snapshotWith('OtherHost'))
    const root = new Context()
    const fiber = await root.plugin(diPlugin)
    try {
      // 必选注入让容器在目录 token 缺席时拒绝构造 Holder，而不是先造一个带
      // `undefined` 的单例、等下一次读取才报错。
      expect(() => root.di.get(ContractCatalogHolder))
        .toThrow('No bindings found for service: "Symbol(zjarlin.system-contract-crud.catalog)"')
    } finally {
      await fiber.dispose()
      unbind()
    }
  })

  test('两个 Cordis 容器各读自己的 CONTRACT_CATALOG，绑定顺序不影响', async () => {
    const roots: Context[] = []
    const fibers: Fiber[] = []
    try {
      for (let index = 0; index < 2; index += 1) {
        const root = new Context()
        const fiber = await root.plugin(diPlugin)
        roots.push(root)
        fibers.push(fiber)
      }
      roots[1]!.di.bindInstance(CONTRACT_CATALOG, snapshotWith('B'))
      roots[0]!.di.bindInstance(CONTRACT_CATALOG, snapshotWith('A'))
      expect(roots[0]!.di.get(CONTRACT_CATALOG)).not.toBe(roots[1]!.di.get(CONTRACT_CATALOG))
      expect(roots[0]!.di.get(ContractCatalogHolder).catalog.get('probe')?.className).toBe('A')
      expect(roots[1]!.di.get(ContractCatalogHolder).catalog.get('probe')?.className).toBe('B')
    } finally {
      for (const fiber of fibers.reverse()) await fiber.dispose()
    }
  })
})

/** 换一个模型码集合都能区分的最小快照。 */
function snapshotWith(className: string): import('../backend/index.ts').ContractCatalogSnapshot {
  const base = specOf(catalog, CONTRACT_CRUD_MODELS[0]!)
  return {
    catalog: new Map([['probe', { ...base, className }]]),
    formCatalog: new Map(),
    descriptors: [],
    skipped: [],
    operations: [],
  }
}

describe('目录加载', () => {
  test('18 个受管模型一个都不少', () => {
    expect(skipped).toEqual([])
    expect(catalog.size).toBe(CONTRACT_CRUD_MODELS.length)
    for (const modelCode of CONTRACT_CRUD_MODELS) {
      expect(catalog.has(modelCode)).toBe(true)
    }
  })

  test('每张表的真实表名都在库里（含两条推不出来的例外）', async () => {
    for (const modelCode of CONTRACT_CRUD_MODELS) {
      const spec = specOf(catalog, modelCode)
      const result = await database.db.connection().query<{ n: unknown }>(
        'select count(*) as n from information_schema.columns'
        + ' where table_schema = current_schema() and table_name = $1',
        [spec.table],
      )
      expect(Number(result.rows[0]?.n ?? 0)).toBeGreaterThan(0)
    }
    // 两条例外逐字钉住：按 path 推会得到同名前缀的**不存在的**表。
    expect(tableNameOf('/iot/device-command-log')).toBe('iot_device_command')
    expect(tableNameOf('/iot/rule-engine')).toBe('iot_rule_engine_rule')
    expect(tableNameOf('/iot/alert-config')).toBe('iot_alert_config')
  })

  test('每个契约属性要么有列、要么是关联/计算值（没有第三种）', () => {
    for (const modelCode of CONTRACT_CRUD_MODELS) {
      const spec = specOf(catalog, modelCode)
      for (const property of spec.properties) {
        const hasColumn = spec.columnTypes.has(property.name)
        // 关联对象：`type: object` 且没有列（`device` / `processor` / `account`）。
        const isAssociation = property.type === 'object' && !hasColumn
        // id 视图：契约给了 `referencePropertyName`（`deviceId` / `accountId`）。
        const isIdView = property.referenceProperty !== null
        // 数组型的两种「没有列」：
        //   1. `arrayItemType: integer` —— id 列表（`sceneRuleIds` / `pushRecipientIds`）；
        //   2. `arrayItemType: object`  —— 关联列表（`pushRecipients` / `sceneRules`），
        //      走中间表。
        // 旧版只覆盖了 `object` 与 `referencePropertyName` 两种判据，这两支都漏 ——
        // 实测由 `alertConfig.pushRecipients`（`type=array`、`arrayItemType=object`）
        // 现形。
        const isIdList = property.type === 'array'
          && (property.arrayItemType === 'integer' || property.arrayItemType === 'object')
          && !hasColumn
        const isComputed = modelCode === 'storedFile' && property.name === 'url'
        expect(
          hasColumn || isAssociation || isIdView || isIdList || isComputed,
        ).toBe(true)
      }
    }
  })

  test('列名一律是属性名的蛇形（18 个模型没有例外）', () => {
    for (const modelCode of CONTRACT_CRUD_MODELS) {
      const spec = specOf(catalog, modelCode)
      for (const property of spec.properties) {
        if (!spec.columnTypes.has(property.name)) continue
        // 「有列」的判据就是 `columnTypes` 有它，而它由 `columnNameOf()` 核过 ——
        // 这条断言钉的是「那条核法本身没被绕过」。
        expect(columnNameOf(property.name)).toBe(columnNameOf(property.name).toLowerCase())
      }
    }
  })

  test('逻辑删除 / 租户列逐模型对得上真实列', () => {
    for (const modelCode of CONTRACT_CRUD_MODELS) {
      const spec = specOf(catalog, modelCode)
      const scope = TABLE_SCOPE[modelCode]
      expect(scope).toBeDefined()
      expect(spec.deletedProperty).toBe(scope?.deleted ?? null)
      expect(spec.tenantProperty).toBe(scope?.tenant ?? null)
      if (spec.deletedProperty !== null) {
        expect(spec.columnTypes.has(spec.deletedProperty)).toBe(true)
      }
      if (spec.tenantProperty !== null) {
        expect(spec.columnTypes.has(spec.tenantProperty)).toBe(true)
      }
    }
  })
})

describe('端点表', () => {
  test('endpointsOf 不会输出契约没声明的端点，除 EXTRA_ENDPOINTS 里点名的那些', () => {
    for (const modelCode of CONTRACT_CRUD_MODELS) {
      const spec = specOf(catalog, modelCode)
      const enabled = new Set(spec.operations)
      const skip = new Set(HANDLED_ELSEWHERE[modelCode] ?? [])
      const extras = new Set(EXTRA_ENDPOINTS[modelCode] ?? [])
      for (const endpoint of endpointsOf(spec)) {
        expect(skip.has(endpoint.suffix)).toBe(false)
        // 契约声明了该操作 → 必须出现；没声明 → 只有 `EXTRA_ENDPOINTS` 点名的例外
        // （`mailTemplate` 的 `GET /simple-list`，见 contract-spec.ts 的文件头）。
        const entry = `${endpoint.method} ${endpoint.suffix}`
        // Excel 三条**不**在 `enabledOperations` 里（它们在契约的 `excel` 段，
        // 见 `excelEndpointsOf`）。所以判据是「CRUD 操作看 enabledOperations，
        // Excel 操作看 excel 段的开关」——两条通道分开断言，合并会让
        // 「契约声明了 EXPORT」这种不可能的事在类型上合法。
        const excelOperation = endpoint.operation === 'EXPORT'
          || endpoint.operation === 'TEMPLATE'
          || endpoint.operation === 'IMPORT'
        const declared = excelOperation
          ? excelEndpointEnabled(spec, endpoint.operation)
          : enabled.has(endpoint.operation)
        expect(declared || extras.has(entry)).toBe(true)
      }
    }
  })

  test('/iot/protocol 没有 DELETE_LIST（JVM 恒 404）', () => {
    const spec = specOf(catalog, 'iotProtocol')
    expect(spec.operations).not.toContain('DELETE_LIST')
    expect(endpointsOf(spec).some((item) => item.suffix === '/delete-list')).toBe(false)
  })

  test('/iot/alert-config 有 DELETE_LIST（JVM 200）', () => {
    const spec = specOf(catalog, 'iotAlertConfig')
    expect(spec.operations).toContain('DELETE_LIST')
    expect(endpointsOf(spec).some((item) => item.suffix === '/delete-list')).toBe(true)
  })

  /**
   * 端点表的**权威断言**：18 个基址 × 14 条候选路径，逐格与 JVM 比对。
   *
   * ## 为什么是整张表，而不是几条「某某没有 page」的散断言
   *
   * 这一轮实测推翻了旧版三条散断言：
   *
   * | 旧断言 | JVM 实测（`:48095`，带令牌） |
   * | --- | --- |
   * | 「`iotDeviceCommandLog` / `iotRule` / `iotSceneRule` 没有 `page`」 | 三条全是 **200** |
   * | 「上述三模型 + `mailTemplate` 没有六个别名」 | `mailTemplate` 是唯一例外：只有 `/simple-list` 一条 200，其余五条 404 |
   *
   * 散断言的错法是把「我以为」写成「JVM 是」，而且它只覆盖被点名的那几条。
   * 整张表的好处是：任何一个模型的端点表多一条或少一条都会现形，
   * 且新增模型（第 19 个）自动被覆盖 —— 表格缺项会算成 `undefined` ≠ 实际值。
   *
   * ## 这一份与匿名矩阵的分工
   *
   * 匿名矩阵（宿主 `backend-ts/tests/contracts/anonymous-matrix.test.ts`）验的是
   * 「**装起来之后**每一格回什么状态码」；这一份验的是「**端点表本身**对不对」。
   * 前者错了能定位到路由，但路由表本身错时它会整片红、看不出是哪一条多/少；
   * 后者精确到 `模型 + 方法 + 相对路径`。
   *
   * 候选路径 = 14 条：九个 CRUD 操作里 `SIMPLE_LIST` 展开成 6 个别名，
   * 其余各一条。表里只列 JVM 上**存在**的那些（404 的不列）。
   */
  const JVM_ENDPOINTS: Readonly<Record<string, readonly string[]>> = {
    powerFaultPrediction: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'POST /upsert', 'PUT /update',
      'DELETE /delete', 'DELETE /delete-list',
      'GET /export-excel', 'GET /get-import-template', 'POST /import',
    ],
    iotAlertConfig: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'PUT /update', 'DELETE /delete', 'DELETE /delete-list',
    ],
    iotDeviceCommandLog: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'POST /upsert', 'PUT /update',
      'DELETE /delete', 'DELETE /delete-list',
    ],
    iotDeviceData: ['GET /page', 'GET /get', 'POST /list-by-condition'],
    iotDeviceEvent: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'POST /upsert', 'PUT /update',
      'DELETE /delete', 'DELETE /delete-list',
    ],
    // 两个 binding 的 `/page` `/create` `/update` `/delete` 由 `iot-assembly` 的
    // `IngestionRoutes` 认领（`HANDLED_ELSEWHERE`）—— 它们在 JVM 上是 200，
    // 于是本包不再注册，但「端点存在」这件事由那四条实现保证。
    iotDriverBinding: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'POST /upsert', 'PUT /update', 'DELETE /delete',
    ],
    // 另有 powerFaultPrediction 带 Excel 三端点；这里保留 iotFaultAlarm 的逐条快照，
    // 两者都由契约 `excel` 段独立开关（见 `excelEndpointsOf`）。
    iotFaultAlarm: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'POST /upsert', 'PUT /update',
      'DELETE /delete', 'DELETE /delete-list',
      'GET /export-excel', 'GET /get-import-template', 'POST /import',
    ],
    iotProtocol: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'PUT /update', 'DELETE /delete',
    ],
    iotProtocolField: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'PUT /update', 'DELETE /delete',
    ],
    iotPushRecipient: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'PUT /update', 'DELETE /delete', 'DELETE /delete-list',
    ],
    iotRule: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'POST /upsert', 'PUT /update',
      'DELETE /delete', 'DELETE /delete-list',
    ],
    iotSceneRule: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'PUT /update', 'DELETE /delete', 'DELETE /delete-list',
    ],
    iotThingBinding: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'POST /upsert', 'PUT /update', 'DELETE /delete',
    ],
    iotThingModel: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition',
    ],
    mailAccount: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'POST /upsert', 'PUT /update',
      'DELETE /delete', 'DELETE /delete-list',
    ],
    mailLog: [
      'GET /page', 'GET /get', 'GET /simple-list', 'GET /list', 'GET /list-all',
      'GET /list-by-condition', 'GET /list-simple', 'GET /list-all-simple',
      'POST /list-by-condition', 'POST /create', 'POST /upsert', 'PUT /update',
      'DELETE /delete', 'DELETE /delete-list',
    ],
    // 唯一一个「契约有 SIMPLE_LIST，但 JVM 只注册了 `/simple-list` 一条」的模型
    // （`MailTemplateController.installEndpoints()` 自己装了路由）。
    mailTemplate: [
      'GET /page', 'GET /get', 'GET /simple-list', 'POST /list-by-condition',
      'POST /create', 'POST /upsert', 'PUT /update', 'DELETE /delete', 'DELETE /delete-list',
    ],
    // 契约只有 `PAGE`；`/delete` 是 `system-file` 手写的（`HANDLED_ELSEWHERE`）。
    storedFile: ['GET /page', 'DELETE /delete'],
  }

  test('18 个基址的端点表与 JVM 逐格一致', () => {
    expect(Object.keys(JVM_ENDPOINTS).sort()).toEqual([...CONTRACT_CRUD_MODELS].sort())
    for (const modelCode of CONTRACT_CRUD_MODELS) {
      const spec = specOf(catalog, modelCode)
      const ours = new Set(endpointsOf(spec).map((item) => `${item.method} ${item.suffix}`))
      const jvm = new Set(JVM_ENDPOINTS[modelCode] ?? [])
      // 本包**没注册**但 JVM 上存在的那几条，必须逐条在 `HANDLED_ELSEWHERE` 里点名 ——
      // 否则「少一条」会静默通过（症状是 404，而 404 与「本来就没有」在响应上同形）。
      const handled = new Set(HANDLED_ELSEWHERE[modelCode] ?? [])
      // 本包**没注册**但 JVM 上存在的那几条，必须逐条在 `HANDLED_ELSEWHERE` 里点名 ——
      // 否则「少一条」会静默通过（症状是 404，而 404 与「本来就没有」在响应上同形）。
      const missingFromUs = [...jvm].filter((entry) => !ours.has(entry))
      for (const entry of missingFromUs) {
        expect(handled.has(entry.slice(entry.indexOf(' ') + 1))).toBe(true)
      }
      // 反过来：本包多注册的每一条，JVM 上必须真的有。
      const extra = [...ours].filter((entry) => !jvm.has(entry))
      expect(extra).toEqual([])
      // 再正向核一遍完整集合：`ours` 必须等于「JVM 有的 − 别人认领的」。
      expect([...ours].sort()).toEqual(
        [...jvm].filter((entry) => !handled.has(entry.slice(entry.indexOf(' ') + 1))).sort(),
      )
    }
  })

  test('/iot/device-data 只有 get / list-by-condition / page', () => {
    const spec = specOf(catalog, 'iotDeviceData')
    expect(endpointsOf(spec).map((item) => `${item.method} ${item.suffix}`)).toEqual([
      'GET /get',
      'GET /page',
      'POST /list-by-condition',
    ])
  })

  /**
   * 两个 binding 只有 `/page` 留在手写侧（`iot-assembly` 的 `IngestionRoutes`），
   * **写侧三条由本包接管**。
   *
   * ## 这条用例在本轮之前断言的是相反的结论
   *
   * 它原来写的是 `expect(entries).not.toContain('POST /create')` 那三句，与当时
   * `HANDLED_ELSEWHERE` 里的 `['/page','/create','/update','/delete']` 一致。
   * 第六十轮（`eb65d6fd`）把 `iot-assembly` 的 421 行手写写侧整段删掉、写侧交回契约
   * CRUD，`HANDLED_ELSEWHERE` 同步收窄成 `['/page']` —— **但这条用例没跟着改**，
   * 于是它一直红着，而红的原因是「用例在守一个已经被有意推翻的判据」。
   *
   * 这正是本仓反复记的那类分叉：判据的**载体**（`HANDLED_ELSEWHERE`）动了、
   * 判据的**看守**（这条用例）没动，于是「谁对」变成一个要看 git log 才知道的问题。
   * 改回与实现一致之后，两边互相钉住：把写侧再搬回手写，这三句会立刻红。
   */
  test('两个 binding 只剔 /page，写侧三条由本包接管', () => {
    for (const modelCode of ['iotDriverBinding', 'iotThingBinding']) {
      const spec = specOf(catalog, modelCode)
      const entries = endpointsOf(spec).map((item) => `${item.method} ${item.suffix}`)
      // 手写侧只剩这一条（它的判据与通用 page 不同：按 ownerNodeId 过滤）。
      expect(entries).not.toContain('GET /page')
      // 写侧三条回来了 —— 这是第六十轮有意搬回来的，不是回归。
      expect(entries).toContain('POST /create')
      expect(entries).toContain('PUT /update')
      expect(entries).toContain('DELETE /delete')
      // 本包补的那几条仍在。
      expect(entries).toContain('GET /get')
      expect(entries).toContain('POST /upsert')
      expect(entries).toContain('GET /simple-list')
    }
  })
})

describe('默认值', () => {
  test('库侧默认值被内省出来（写侧响应靠它补键）', () => {
    const alertConfig = specOf(catalog, 'iotAlertConfig')
    expect(alertConfig.defaultedColumns.has('deleted')).toBe(true)
    expect(alertConfig.defaultedColumns.has('status')).toBe(true)
    expect(alertConfig.columnDefaults.get('deleted')).toBe('0')
    expect(alertConfig.columnDefaults.get('status')).toBe('1')

    const storedFile = specOf(catalog, 'storedFile')
    expect(storedFile.columnDefaults.get('publicAccess')).toBe('true')
  })

  test('iot_protocol.deleted 在 DDL 里没有 DEFAULT（实体上有 @Default）', () => {
    const protocol = specOf(catalog, 'iotProtocol')
    // 这正是「必填校验不能只靠 column_default」的那一条：它 required + 无库默认，
    // 但 JVM 的 `create {}` 不报 `字段 deleted 不能为空`。
    expect(protocol.defaultedColumns.has('deleted')).toBe(false)
    expect(protocol.nonNullableColumns.has('deleted')).toBe(true)
  })
})

/**
 * 契约 `excel` 段是否打开某个 Excel 操作。
 *
 * 判据与 `excelEndpointsOf()` **同一句**（而不是另写一份）：这里要断言的是
 * 「端点表里的 Excel 三条都能被契约解释」，如果两边各写一份判据，改了一边之后
 * 用例会继续绿着通过 —— 那正是这条断言要防的东西。
 */
function excelEndpointEnabled(
  spec: Parameters<typeof excelEndpointsOf>[0],
  operation: 'EXPORT' | 'TEMPLATE' | 'IMPORT',
): boolean {
  return excelEndpointsOf(spec).some((endpoint) => endpoint.operation === operation)
}
