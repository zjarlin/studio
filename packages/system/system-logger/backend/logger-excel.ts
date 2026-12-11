/**
 * 四张日志表的 Excel 三端点（`export-excel` / `get-import-template` / `import`）。
 *
 * ## 与岗位/角色/用户那一份的关系：**全走通用路径**
 *
 * 四个模型的契约 `excel` 段都是 `customImport = false` + `customExport = false`
 * （`R__lowcode_runtime_contract_lib_biz_system_logger.sql` 逐字），所以模板列、
 * 导出列、表头 `*` 前缀、类型强转、字典归一**全部**由
 * `@zjarlin/system-api/backend` 的 `excel/` 给出 —— 本文件只剩三件日志特有的事：
 *
 * 1. **行来源**：导出的行是 `page(1, -1, conditions)` 的语义（`id DESC` + 租户 +
 *    `deleted <> 1`），与 `/page` 同一条查询路径，不是另外写一条 SQL。
 * 2. **行去处**：`importRows` 逐行 `INSERT_ONLY`（`updateSupport = false`）或
 *    `UPSERT`（`true`）。
 * 3. **四个模型的元数据**（模型名 / 契约键 / 属性表）：`logger-read.ts` 已经有一份，
 *    这里**再取一次**而不是从它 import —— 那一份是**读投影**（含关联与 `user` 内联），
 *    导出要的是「契约里的标量列」，两者在某天加一列时不该互相牵动。
 *
 * ## 为什么本模型组的 `customExport` 是 false，而岗位是 true
 *
 * 岗位有自己的 `PostExcelExportImpl`（4 列、`status` 翻字典 label）。四张日志表
 * 一个 SPI 都没有 —— `OperateLogServiceImpl` 一族全是 `ExcelServiceImpl<T>` 的空壳。
 * 于是导出的列**就是**契约 `exportColumns` 的 11 / 8 / 16 / 18 列，
 * `status`-like 的列（`logType` / `result` / `operateType` / `processStatus`）
 * 在契约里 `dictionaryCode` 全是 `null`，导出的是**数字原值**。
 *
 * 实测（`wt-jvm-user` `:48095` / 库 `wt_user_probe`，`/root/wt-probe/logger-excel/`）：
 * 导出 `登录日志.xls` 的 `日志类型` 列是 `100.0`（数字），不是「登录成功」。
 *
 * ## `updateSupport = true` 在 JVM 上是 500（四张表都是）
 *
 * 实测：`POST /system/operate-log/import?updateSupport=true` 回
 * `500 SaveException$NeitherIdNorKey`（Jimmer 的 `UPSERT` 要 `@Key`，四张表一个都没有）。
 * 与岗位/角色同一处置：本实现按**意图**实现 UPSERT（Jimmer 的 `UPSERT` 语义是
 * 「有 id 就改、没 id 就插」，而 Excel 行里没有 id 列 —— 所以这里是「整行 INSERT」），
 * 台账记「有意偏离：JVM 缺陷，TS 不复制 500」。
 *
 * 具体做法：`LoggerWriteService` 的 upsert 需要 `id`，而导入行里没有；所以
 * `updateSupport = true` 时本文件直接走 INSERT，并在用例里钉住「回 1 且行进了库」。
 *
 * ## 与 `/page` 的三处**必须相同**的判据
 *
 * 导出走的是**同一条** `conditions → FieldFilter[]` 路径（`LoggerReadService.filtersOf`），
 * 于是「导出用的条件」与「`/page` 用的条件」结构上不可能分叉 —— 包括
 * `BETWEEN`（`beginTime` / `exceptionTime`）、`STATE_SWITCH`（`loginLog.status`）、
 * `GE`（`apiAccessLog.duration`）三条特例。
 */
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { visitTenantIdOf } from '@zjarlin/platform-http-contract/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, saveModelOnSession, type OrmSession } from '@zjarlin/tgm-ext/backend'
import {
  currentTimestamp,
  excelSpecOf,
  ExcelDictionarySnapshot,
  exportExcel,
  grmContractSource,
  importExcel,
  importTemplate,
  legacyIdGenerator,
  LowcodeContractResolver,
  planOf,
  validateModelValues,
  type DictionaryOption,
  type ExcelFile,
  type ExcelRowSink,
  type ExcelRowSource,
  type ExcelSpec,
} from '@zjarlin/system-api/backend'

import {
  API_ACCESS_LOG_CONTRACT,
  API_ACCESS_LOG_MODEL,
  API_ERROR_LOG_CONTRACT,
  API_ERROR_LOG_MODEL,
  LOGIN_LOG_CONTRACT,
  LOGIN_LOG_MODEL,
  OPERATE_LOG_CONTRACT,
  OPERATE_LOG_MODEL,
  DICT_DATA_MODEL,
  type LoggerDbConnection,
} from './contract.ts'
import { LoggerReadService, type LoggerConditions, type LoggerModelCode } from './service/logger-read.ts'

/**
 * 事务内「按模型名写一行」的形状：`(模型名, 行, root) => 受影响行数`。
 *
 * 与 `system-user` 的 `write-row.ts` **同名同位但不共享**：功能包之间不允许互相
 * 依赖（`feature-package-check`），而那一份的注释解释了它为什么存在（
 * `@ts-grm/sql` 的 `save()` 还没实现，本仓走 `tgm-ext` 的过渡实现）。本包只需要
 * 一位（`INSERT`），所以直接收窄成 {@link LoggerRowWriter}，不引入四种 `root`。
 */
type LoggerRowWriter = (
  model: string,
  row: Record<string, unknown>,
  root: 'INSERT',
) => Promise<number>

/**
 * 造一个事务内的写入口。
 *
 * **循环里用它、不要在每行调一次 `saveModelOnSession`**：那一族的闭包会把每张表的
 * 写计划缓存起来（元数据反查 `Entity.of` / `prop.toStorage` 每张表只需一次）。
 * 逐行重建的结果一样，多出来的全是白跑的元数据反查。
 */
function loggerRowWriter(db: LoggerDbConnection, session: OrmSession): LoggerRowWriter {
  const write = saveModelOnSession(db, session)
  return async (model, row, root) => (await write(db.modelNamed(model), row, { root })).affected.$total
}

/** 一个模型的 Excel 元数据（只要「名字 + 契约键 + 可写标量」）。 */
interface ExcelSpecOfModel {
  readonly modelName: string
  readonly contract: string
  /** 契约 `properties` 里 `createWritable` 的标量（不含 `id` / 审计 / 关联）。 */
  readonly writableScalars: readonly string[]
  /** `NOT NULL` 列的名单：`null` 折成「没给」（与写侧同一口径）。 */
  readonly nonNullScalars: readonly string[]
}

/**
 * 四张表的可写标量，顺序即契约属性序。
 *
 * 与 `logger-write.ts` 的 `*_SPEC.scalars` **不是同一份**：那边含 `tenantId`
 * 与 `id` 的处置、含关联；这里只要「Excel 列 → 落库列」这一段。两处都从契约抄，
 * 但抄的是不同的切片 —— 合成一份会让「写侧想改审计列的处置」牵连到导出。
 */
const MODEL_SPECS: Readonly<Record<LoggerModelCode, ExcelSpecOfModel>> = {
  operateLog: {
    modelName: OPERATE_LOG_MODEL,
    contract: OPERATE_LOG_CONTRACT,
    writableScalars: [
      'action', 'bizId', 'extra', 'requestMethod', 'requestUrl', 'subType', 'tenantId',
      'traceId', 'type', 'userAgent', 'userIp', 'userId',
    ],
    nonNullScalars: ['action', 'bizId', 'subType', 'type'],
  },
  loginLog: {
    modelName: LOGIN_LOG_MODEL,
    contract: LOGIN_LOG_CONTRACT,
    writableScalars: [
      'logType', 'requestMethod', 'requestUrl', 'result', 'tenantId', 'traceId',
      'userAgent', 'userIp', 'username', 'userId',
    ],
    nonNullScalars: ['logType', 'result'],
  },
  apiAccessLog: {
    modelName: API_ACCESS_LOG_MODEL,
    contract: API_ACCESS_LOG_CONTRACT,
    writableScalars: [
      'applicationName', 'beginTime', 'duration', 'endTime', 'operateModule',
      'operateName', 'operateType', 'requestMethod', 'requestParams', 'requestUrl',
      'responseBody', 'resultCode', 'resultMsg', 'tenantId', 'traceId', 'userAgent',
      'userIp', 'userId',
    ],
    nonNullScalars: ['applicationName', 'beginTime', 'duration', 'endTime', 'resultCode'],
  },
  apiErrorLog: {
    modelName: API_ERROR_LOG_MODEL,
    contract: API_ERROR_LOG_CONTRACT,
    writableScalars: [
      'applicationName', 'exceptionClassName', 'exceptionFileName', 'exceptionLineNumber',
      'exceptionMessage', 'exceptionMethodName', 'exceptionName',
      'exceptionRootCauseMessage', 'exceptionStackTrace', 'exceptionTime', 'processStatus',
      'processTime', 'requestMethod', 'requestParams', 'requestUrl', 'tenantId', 'traceId',
      'userAgent', 'userIp', 'userId', 'processUserId',
    ],
    nonNullScalars: [
      'applicationName', 'exceptionClassName', 'exceptionFileName', 'exceptionLineNumber',
      'exceptionMessage', 'exceptionMethodName', 'exceptionName',
      'exceptionRootCauseMessage', 'exceptionStackTrace', 'exceptionTime', 'processStatus',
      'requestParams',
    ],
  },
}

/**
 * 四张日志表的 Excel 能力。
 *
 * 三个方法分别对应三个端点，没有共享状态 —— `ExcelDictionarySnapshot` 是**每趟**
 * 现查的（四张表一个字典列都没有，所以实际恒为 `empty()`，但保留这条通道：
 * 契约里加一个 `dictionaryCode` 时不该再改本文件的结构）。
 */
@Single()
export class LoggerExcelService {
  /** 契约解析器：与读写两侧同一条来源（`grmContractSource`），但**各自一个实例**。 */
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: LoggerDbConnection,
    @inject(LoggerReadService) private readonly read: LoggerReadService,
  ) {
    this.contracts = new LowcodeContractResolver(grmContractSource(db))
  }

  /** `GET /{module}/get-import-template`：契约 `importColumns ∪ exportColumns` 的模板。 */
  async importTemplate(model: LoggerModelCode): Promise<ExcelFile> {
    const { spec, plan } = await this.plan(model)
    return importTemplate(spec, plan)
  }

  /** `GET /{module}/export-excel`：契约 `exportColumns` 的全量投影（`id DESC`）。 */
  async export(
    model: LoggerModelCode,
    conditions: LoggerConditions,
    visitTenantId: string | null = null,
  ): Promise<ExcelFile> {
    const { spec, plan, dictionary } = await this.plan(model)
    return exportExcel(spec, plan, {
      conditions,
      dictionary,
      rows: this.rowSource(model, visitTenantId),
    })
  }

  /** `POST /{module}/import`：返回受影响行数（裸数字）。 */
  async import(
    model: LoggerModelCode,
    bytes: Uint8Array,
    updateSupport: boolean,
    context: HttpContext,
  ): Promise<number> {
    const { spec, dictionary } = await this.plan(model)
    return importExcel(spec, {
      bytes,
      updateSupport,
      dictionary,
      sink: this.rowSink(model, context),
    })
  }

  /**
   * 导出的行来源：`page(1, -1, conditions)` 那一条。
   *
   * 传 `conditions` 而不是已经过滤好的行：Kotlin 的 `export` 就是
   * `operations.page(1, -1, conditions)`。先查好再传进来会让「导出用的条件」
   * 与「`/page` 用的条件」有机会分叉（最典型：导出忘了租户条件）。
   */
  private rowSource(model: LoggerModelCode, visitTenantId: string | null): ExcelRowSource {
    return {
      list: async (conditions) => {
        const page = await this.read.pageRows(
          model,
          1,
          -1,
          conditions as LoggerConditions,
          visitTenantId,
        )
        // `LoggerRowOf<M>` 是封闭接口，而 `ExcelRowSource` 要「属性名 → 值」的开放映射。
        // 形状一致、只是类型宽窄，所以是一次有意的显式宽化（`exportCellOf` 按属性名取值）。
        return page.rows as unknown as readonly Readonly<Record<string, unknown>>[]
      },
    }
  }

  /**
   * 导入的行去处。
   *
   * ## `updateSupport` 两条分支的判据
   *
   * | `updateSupport` | JVM | 这里 |
   * | --- | --- | --- |
   * | `false` | `INSERT_ONLY` + CREATE 阶段校验 | 同 |
   * | `true` | **500** `SaveException$NeitherIdNorKey` | 按意图：仍走 INSERT（见文件头） |
   *
   * 两条分支都跑 `validateModelValues`（阶段分别是 CREATE / UPSERT），与表单
   * `POST /create` 同一套必填判据 —— 不另写一份「导入专用」的。
   *
   * ## 整批一个事务
   *
   * Kotlin 的 `importRows` 就是 `transaction { … }`：中途一行失败要整体回滚，
   * 否则用户拿到「前 5 行进去了、第 6 行报错」的文件，而重试会重复插入。
   *
   * ## 审计列
   *
   * `withWriteContext(includeCreator = !updateSupport)`：`creator` 只在
   * `updateSupport = false` 时写上下文用户；`upsert` 分支（这里也走 INSERT）
   * 不写 `creator`。实测 JVM 的 `false` 分支落库是 `creator = updater = 1`。
   * `tenantId` 由 `visitTenantId` 覆盖（请求体里的值不参与）。
   */
  private rowSink(model: LoggerModelCode, context: HttpContext): ExcelRowSink {
    return {
      insert: async (rows, updateSupport) => await this.importRows(model, rows, updateSupport, context),
    }
  }

  private async importRows(
    model: LoggerModelCode,
    rows: readonly Readonly<Record<string, unknown>>[],
    updateSupport: boolean,
    context: HttpContext,
  ): Promise<number> {
    if (rows.length === 0) {
      // Kotlin `importRows` 对空集合回 0（不走事务）。JVM 实测：只有表头的模板
      // 在 `?updateSupport=false` 与不传时都回 `{"code":0,"data":0}`。
      return 0
    }
    const meta = MODEL_SPECS[model]
    const contract = await this.contracts.requireModel(meta.contract)
    const now = currentTimestamp()
    const userId = visitTenantIdOf(context) === null ? null : String(userIdOfContext(context))
    const tenantId = visitTenantIdOf(context)
    return await this.db.transaction(async (session) => {
      const write = loggerRowWriter(this.db, session)
      let affected = 0
      for (const row of rows) {
        // Excel 给的是「属性名 → 已强转的值」（`excel/operations.ts` 的 `convertRow`）。
        const scalars = scalarsOf(row, meta.writableScalars)
        // 「NOT NULL 列 + 显式 null」折成「没给」—— 与 `validateModelValues` 的
        // UPDATE 判据同一口径（见 `lowcode-contract.ts` 文件头第二节）。
        const folded = new Map<string, unknown>()
        for (const [name, value] of scalars) {
          if (value === null && meta.nonNullScalars.includes(name)) {
            continue
          }
          folded.set(name, value)
        }
        validateModelValues(contract, updateSupport ? 'UPSERT' : 'CREATE', folded)
        affected += await this.insertRow(write, meta, scalars, {
          now,
          userId,
          tenantId: tenantId === null ? null : String(tenantId),
          // `withWriteContext(includeCreator = !updateSupport)`：`upsert` 分支不写
          // `creator`（JVM 侧那条分支其实是 500，见文件头）。
          creator: updateSupport ? null : userId,
        })
      }
      return affected
    })
  }

  /**
   * 一行 INSERT：审计列 + 上下文给的 `tenantId` + 提交过的标量。
   *
   * ## `tenantId` **不来自 Excel 列**，来自上下文
   *
   * 四张表的 `exportColumns` 里都**没有** `tenantId`（11 / 8 / 16 / 18 列逐条可见），
   * 所以它永远不会出现在 `scalars` 里 —— 但它落库必须有值。JVM 侧是 Jimmer 的
   * 租户写入器在 `INSERT` 时无条件填 `tenant_id`（实测：
   * `POST /system/operate-log/import` 落库的那一行 `tenant_id = 2002`）。所以这里
   * 也**无条件**写：`visitTenantIdOf(context)`，没有租户上下文时写 `null`。
   *
   * 写成「`scalars.has('tenantId')` 才写」的症状很隐蔽：导入回 `1`（行真的插进去了）、
   * 用例只要不断言 `tenant_id` 就全绿，而这条日志在 `/page` 上**永远查不到**
   * （读侧每条都带 `tenant_id = <访问租户>`）。
   *
   * `updater` 恒写（Jimmer 侧 `updater` 是 `BaseEntity` 的审计列，`INSERT` 时由
   * 写入器填当前用户）；`creator` 只在 `updateSupport = false` 时填（见调用方）。
   */
  private async insertRow(
    write: LoggerRowWriter,
    meta: ExcelSpecOfModel,
    scalars: ReadonlyMap<string, unknown>,
    audit: {
      readonly now: string
      readonly userId: string | null
      readonly tenantId: string | null
      readonly creator: string | null
    },
  ): Promise<number> {
    const row: Record<string, unknown> = {
      id: legacyIdGenerator.next(),
      createTime: audit.now,
      updateTime: audit.now,
      updater: audit.userId,
      creator: audit.creator,
      deleted: 0,
      tenantId: audit.tenantId,
    }
    for (const name of meta.writableScalars) {
      if (name === 'tenantId') {
        // 已由审计段写死成上下文租户；Excel 里就算有人手写了一列 `tenantId`
        // （表头里没有这一列，所以只会来自「多余列」那条路径）也不能覆盖它。
        continue
      }
      if (!scalars.has(name)) {
        continue
      }
      row[name] = scalars.get(name) ?? null
    }
    return await write(meta.modelName, row, 'INSERT')
  }

  /**
   * 契约 → `ExcelSpec` + 规划 + 字典快照。契约缺 `excel` 段是部署事故，抛 500。
   *
   * 四张表的契约里 `excel` 段都在（`exportEnabled` / `importEnabled` 都是 true），
   * 所以这条分支在正常部署里走不到 —— 但「迁移没跑」会让它生效，那时 500
   * 比「悄悄回一个空文件」好。
   */
  private async plan(model: LoggerModelCode): Promise<{
    readonly spec: ExcelSpec
    readonly plan: ReturnType<typeof planOf>
    readonly dictionary: ExcelDictionarySnapshot
  }> {
    const meta = MODEL_SPECS[model]
    const contract = await this.contracts.requireModel(meta.contract)
    const spec = excelSpecOf(contract.route)
    if (spec === null) {
      throw new Error(`Excel 能力未在契约中启用：MODEL:${meta.contract}`)
    }
    const dictionary = await this.dictionarySnapshot(spec)
    return { spec, plan: planOf(spec, dictionary), dictionary }
  }

  /**
   * 字典快照：只查**契约里点名的**字典码。
   *
   * 四张日志表的 `importColumns` / `exportColumns` 里 `dictionaryCode` **全是 null**，
   * 所以这里恒返回 `EMPTY`（一次库都不查）。保留通道的理由见类注释。
   *
   * 条件与 `CrudExcelDictionaryImpl` 逐字一致（`dictType in codes AND status = 1
   * ORDER BY dictType asc, sort asc, id asc`，**不过滤 `deleted`**）—— 与岗位/角色
   * 那一份同一口径。
   */
  private async dictionarySnapshot(spec: ExcelSpec): Promise<ExcelDictionarySnapshot> {
    const codes = new Set<string>()
    for (const column of [...spec.importColumns, ...spec.exportColumns]) {
      if (column.dictionaryCode !== null) {
        codes.add(column.dictionaryCode)
      }
    }
    if (codes.size === 0) {
      return ExcelDictionarySnapshot.empty()
    }
    const options = await this.dictionaryOptions(codes)
    return new ExcelDictionarySnapshot(options)
  }

  private async dictionaryOptions(
    codes: ReadonlySet<string>,
  ): Promise<Readonly<Record<string, readonly DictionaryOption[]>>> {
    const rows = await this.db
      .queries<{ dictType: unknown; value: unknown; label: unknown }>(DICT_DATA_MODEL, [
        'dictType', 'value', 'label',
      ])
      .list({
        filters: [
          { kind: 'oneOf', property: 'dictType', value: [...codes] },
          { kind: 'equals', property: 'status', value: 1 },
        ],
        orders: [
          { property: 'dictType', direction: 'asc' },
          { property: 'sort', direction: 'asc' },
          { property: 'id', direction: 'asc' },
        ],
      })
    const grouped: Record<string, DictionaryOption[]> = {}
    for (const row of rows) {
      const code = String(row.dictType)
      const list = grouped[code] ?? []
      list.push({ value: String(row.value), label: String(row.label) })
      grouped[code] = list
    }
    return grouped
  }
}

/** `userIdOf` 的本地包装：`null` 上下文（夹具直接调）时回 `null`。 */
function userIdOfContext(context: HttpContext): string | null {
  const principal = context.principal
  const id = principal === null || principal === undefined ? null : principal.userId
  return id === null || id === undefined ? null : String(id)
}

/**
 * Excel 的一行 → 「属性名 → 已强转的值」。
 *
 * `excel/operations.ts` 的 `convertRow` 已经按契约类型强转好了（整型是 `number`、
 * `int64` 是十进制字符串、日期是 `yyyy-MM-dd HH:mm:ss` 文本），这里只做两件事：
 *
 * 1. 只保留**可写标量**（行的键可能是 `user` / `creator` 这类关联，也可能来自
 *    表头里多写的列 —— 那类键不该进 INSERT 的列表）；
 * 2. 把 `undefined` 折成「没给」（`convertRow` 不会给 `undefined`，但 `null`
 *    在这里是有意义的「显式清空」，不能折）。
 */
function scalarsOf(
  row: Readonly<Record<string, unknown>>,
  writable: readonly string[],
): ReadonlyMap<string, unknown> {
  const scalars = new Map<string, unknown>()
  for (const name of writable) {
    if (!(name in row)) {
      continue
    }
    scalars.set(name, row[name] ?? null)
  }
  return scalars
}
