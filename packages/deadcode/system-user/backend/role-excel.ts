/**
 * `/system/role` 的 Excel 三端点（`export-excel` / `get-import-template` / `import`）。
 *
 * ## 与岗位那一份的差别只有三处（其余全部共用平台层）
 *
 * 全部通用判据（表头合并、必填表头、字典归一、类型强转、容器编码、6 步上传判据、
 * 两个响应头）都在 `@zjarlin/system-api/backend` 的 `excel/` 里。本文件只做
 * **角色特有**的三件事：
 *
 * 1. **导出走自定义投影**（契约 `MODEL:systemRole.excel.customExport = true`）：
 *    `SystemRoleExcelExportImpl.toExportRow` 给 6 列（`code` / `sort` / `name` /
 *    `status` / `type` / `dataScope`），`status` 用字典 **label**、查不到回原值。
 *    模板是 7 列（多 `remark`）—— 与岗位同一模式：合并后的模板比导出的多一列。
 * 2. **导出的行来源是通用 page**（`id DESC` + 契约 `queryFields` 的 7 个条件），
 *    **不是** `RoleServiceImpl.findPage`（那条只有 4 组条件 + `sort ASC, id ASC`）。
 *    见 {@link RoleReadService.findExportRows} 的对照表。
 * 3. **导入的写入语义**：`updateSupport = false` → 逐行 INSERT_ONLY；
 *    `true` → 按 `code` 命中则 PATCH。JVM 的 `true` 分支是 500
 *    （`SaveException$NeitherIdNorKey`，Jimmer 侧 `SystemRole` 没有 `@Key`），
 *    这里按意图实现 —— 与岗位同一处置，台账已记这处有意偏离。
 *
 * ## 导入**不**跑 `RoleServiceImpl` 的业务校验（照抄 JVM）
 *
 * `PersistentCrudOperations.importRows` 只做三件事：`withWriteContext` →
 * `keyUniqueValidator.validate` → `mutationSpi.beforeCreate`。角色侧
 * `mutationSpi` 是 `MetadataValidatedCrudMutationImpl`（契约校验）**不是**
 * `RoleServiceImpl.validateAndNormalize` —— 后者只在手写 controller 的
 * `create` / `upsert` / `update` 上跑。
 *
 * 于是实测（`wt_user_probe`）这些在 `POST /system/role/import` 上**全部成功**：
 *
 * | 导入内容 | 结果 |
 * | --- | --- |
 * | `code = super_admin`（与已有行重名） | **200**，插出第二行（不做唯一性预检） |
 * | `name` 空 / 缺列 | 200，`name` 落 **NULL** |
 * | `status = 9` | 200，落 9（`状态只能是 0 或 1` 那条只在 `create`/`update` 上跑） |
 * | `code = "  zsp  "` | 200，落库是 **`zsp`**（Excel 侧先 trim，见 `readValidatedRows`） |
 * | 只给 `*编码` + `*状态` 两列 | 200，`name`/`sort`/`type`/`dataScope`/`remark` 全 NULL |
 *
 * 所以这里**不要**顺手加超管保护或状态取值校验 —— 那会让上面五行从 200 变 400/500，
 * 而 JVM 从没拦过它们（导入是运维批量修数据的通道，不是表单）。
 *
 * ## 审计列与租户
 *
 * 实测导入出来的行 `creator = updater = 1`（上下文用户）、`tenant_id = 2002`
 * （`visitTenantId`），`create_time` 与 `update_time` 是两个**相差几微秒**的时刻
 * （`INSERT_ONLY` 走 `withWriteContext`，两个拦截器各自取 `now()`）。
 * 本实现两个时刻取同一个 `now`（台账记「微小偏离」：前端只在这些时刻上格式化显示，
 * 没有相等性依赖）。
 */
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { userIdOf, visitTenantIdOf } from '@zjarlin/platform-http-contract/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { Db, FieldFilter, OrmSession } from '@zjarlin/tgm-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import {
  currentTimestamp,
  dictionaryCellOf,
  ExcelDictionarySnapshot,
  excelSpecOf,
  exportExcel,
  grmContractSource,
  importExcel,
  importTemplate,
  legacyIdGenerator,
  LowcodeContractResolver,
  planOf,
  validateModelValues,
  type DictionaryOption,
  type ExcelColumnSpec,
  type ExcelFile,
  type ExcelRowSink,
  type ExcelRowSource,
  type SheetCell,
} from '@zjarlin/system-api/backend'

import { RoleReadService, type RoleConditions, type RoleRow } from './role-read.ts'
import { rowWriter } from './write-row.ts'

/** `MODEL:systemRole` 的契约键后半段（与读写两侧同一个常量值）。 */
const ROLE_MODEL_CODE = 'systemRole'

/** 契约里的模型名（`db.modelNamed()` 的口径，与 `role-read.ts` 同一份）。 */
const ROLE_MODEL = 'SystemRole'

/** `common_status`：角色唯一的字典列（`UserConstants.COMMON_STATUS_DICT`）。 */
const COMMON_STATUS_DICT = 'common_status'

/** 字典表的模型名。 */
const DICT_DATA_MODEL = 'DictData'

/**
 * 契约里可写的标量（`MODEL:systemRole.properties` 中 `createWritable = true` 的
 * 7 个，去掉 `tenantId`：那一列只由 `visitTenantId` 决定，请求体不参与）。
 *
 * 顺序即契约属性序，也是 `INSERT` 的列序（列序不是契约，但保持同序让对拍容易看）。
 */
const WRITABLE_SCALARS: readonly string[] = [
  'code', 'dataScope', 'name', 'remark', 'sort', 'status', 'type',
]

/**
 * 落库列里 **NOT NULL** 的标量（`system_role` 的 DDL：`code` / `status` / `create_time`）。
 *
 * 与岗位同一用途：契约没有 `nullable` 字段，所以「显式 `null` 折成未加载」这条
 * Jimmer 行为只能由写库层提供。`{"code":null}` 在 JVM 上等价于「没给」。
 */
const NON_NULL_SCALARS: ReadonlySet<string> = new Set(['code', 'status'])

/**
 * 角色的 Excel 能力。
 *
 * 三个方法分别对应三个端点，没有共享状态 —— `ExcelDictionarySnapshot` 是**每趟请求**
 * 现查的（字典可以在运行期改，缓存会让「改了字典但导出还是旧文案」）。
 */
@Single()
export class RoleExcelService {
  /** 契约解析器：与读写两侧同一条来源（`grmContractSource`），但**各自一个实例**。 */
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: Db,
    @inject(RoleReadService) private readonly read: RoleReadService,
  ) {
    this.contracts = new LowcodeContractResolver(grmContractSource(db))
  }

  /** `GET /system/role/get-import-template`：七列模板（`importColumns ∪ exportColumns`）。 */
  async importTemplate(): Promise<ExcelFile> {
    const { spec, plan } = await this.plan()
    return importTemplate(spec, plan)
  }

  /** `GET /system/role/export-excel`：六列数据（`customExport` 的投影）。 */
  async export(
    conditions: RoleConditions,
    visitTenantId: string | null = null,
  ): Promise<ExcelFile> {
    const { spec, plan, dictionary } = await this.plan()
    return exportExcel(spec, plan, {
      conditions,
      dictionary,
      rows: this.rowSource(visitTenantId),
      projectRow: (row) => this.projectRow(row as unknown as RoleRow, dictionary),
    })
  }

  /** `POST /system/role/import`：返回受影响行数（裸数字）。 */
  async import(
    bytes: Uint8Array,
    updateSupport: boolean,
    context: HttpContext,
  ): Promise<number> {
    const { spec, dictionary } = await this.plan()
    return importExcel(spec, {
      bytes,
      updateSupport,
      dictionary,
      sink: this.rowSink(context),
    })
  }

  /**
   * `SystemRoleExcelExportImpl.toExportRow` 的翻译。
   *
   * 六列、顺序与契约 `exportColumns` 一致。`status` 用字典 label；查不到时**回原值**
   * （Kotlin `statusOptions[status.toString()]?.label ?: status`）—— 于是
   * 「字典里没有 9」导出成 `9` 而不是空单元格（实测 `zstatus9` 那行就是 `9`）。
   *
   * 三个 `?: null` 是「库里的 NULL → 空单元格」：`name` / `sort` / `type` /
   * `dataScope` 都可空，实测 `zminimal` 那行的后三列是空格子。
   */
  private projectRow(
    row: RoleRow,
    dictionary: ExcelDictionarySnapshot,
  ): readonly SheetCell[] {
    return [
      textCell(row.code),
      numberCell(row.sort),
      textCell(row.name),
      // **不要先 `String()` 再回退**：那样字典外的 `status = 9` 会写成文本格，
      // 而 JVM 写的是数字格（`?:` 右边是原始 `Int`）。见 `dictionaryCellOf`。
      dictionaryCellOf(row.status, COMMON_STATUS_DICT, dictionary),
      numberCell(row.type),
      numberCell(row.dataScope),
    ]
  }

  /** 导出与模板都要的行来源（`operations.page(1, -1, conditions).list`）。 */
  private rowSource(visitTenantId: string | null): ExcelRowSource {
    return {
      list: async (conditions) => {
        const rows = await this.read.findExportRows(conditions, visitTenantId)
        // `RoleRow` 是封闭接口，而 `ExcelRowSource` 要「属性名 → 值」的开放映射。
        // 形状一致、只是类型宽窄，所以是一次有意的显式宽化（`projectRow` 仍按
        // `RoleRow` 取值）。
        return rows as unknown as readonly Readonly<Record<string, unknown>>[]
      },
    }
  }

  /** 导入的行去处：逐行 INSERT 或「按 code 命中则 PATCH」。 */
  private rowSink(context: HttpContext): ExcelRowSink {
    return {
      insert: async (rows, updateSupport) => await this.importRows(rows, updateSupport, context),
    }
  }

  /**
   * `PersistentCrudOperations.importRows` 的翻译（两张分支见文件头第 3 条）。
   *
   * ## 两条分支的校验阶段不同
   *
   * `updateSupport = false` → CREATE 阶段（`required && createWritable` 才算必填）；
   * `true` → UPSERT 阶段。**不是** `RoleServiceImpl.validateAndNormalize`
   * （见文件头「导入不跑业务校验」）。
   *
   * ## 逐行累加受影响行数
   *
   * `affectedRowCount += saveResult.totalAffectedRowCount`。PostgreSQL 的 `update`
   * 命中但值不变时也回 1，所以「导入 3 行、3 行都能命中」是 3 而不是 0。
   *
   * ## 整批一个事务
   *
   * Kotlin 的 `importRows` 就是 `transaction { … }`：中途一行失败要整体回滚 ——
   * 否则用户拿到「前 5 行进去了、第 6 行报错」的文件，而重试会重复插入。
   */
  private async importRows(
    rows: readonly Readonly<Record<string, unknown>>[],
    updateSupport: boolean,
    context: HttpContext,
  ): Promise<number> {
    if (rows.length === 0) {
      return 0
    }
    const contract = await this.contracts.requireModel(ROLE_MODEL_CODE)
    // 导入的必填口径来自 `importColumns`，不是模型属性：JVM 实测 `name` 为空时
    // 允许落 NULL（见文件头「导入不跑 RoleServiceImpl 的业务校验」），而模型属性
    // 把 `name` 标成 required。按模型校验会在导入第一行就回
    // `字段 name 不能为空`，与 182 的 200 + NULL 分叉。这里只把导入列里
    // required 的属性保留为必填，其余属性仍参与 maxLength / enum 校验。
    const importSpec = excelSpecOf(contract.route)
    const requiredImportColumns = new Set(
      (importSpec?.importColumns ?? [])
        .filter((column) => column.required)
        .map((column) => column.propertyName),
    )
    const importContract = importSpec === null
      ? contract
      : {
          ...contract,
          properties: contract.properties.map((property) =>
            requiredImportColumns.has(property.name) ? property : { ...property, required: false },
          ),
        }
    const now = currentTimestamp()
    const userId = auditOf(context)
    const tenantId = visitTenantIdOf(context)
    return await this.db.transaction(async (session) => {
      // 造一次写入口、循环里复用：`saveNamedOnSession()` 会把每张表的写计划缓存
      // 在闭包里，逐行 `saveRow()` 等于每行重建一次元数据反查（见 `write-row.ts`）。
      const write = rowWriter(this.db, session)
      let affected = 0
      for (const row of rows) {
        // Excel 给的是「属性名 → 已强转的值」（`excel/operations.ts` 的 `convertRow`）。
        const scalars = scalarsOfImportRow(row)
        // 「非空列 + 显式 null」折成「没给」—— 与 `validateModelValues` 的 UPDATE
        // 判据同一口径（见 `lowcode-contract.ts` 文件头第二节）。
        const folded = new Map<string, unknown>()
        for (const [name, value] of scalars) {
          if (value === null && NON_NULL_SCALARS.has(name)) {
            continue
          }
          folded.set(name, value)
        }
        validateModelValues(importContract, updateSupport ? 'UPSERT' : 'CREATE', folded)
        const existing = updateSupport
          ? await this.existingByCode(session, textOf(scalars, 'code') ?? '', tenantId)
          : undefined
        if (existing === undefined) {
          affected += await write(ROLE_MODEL, {
            id: legacyIdGenerator.next(),
            createTime: now,
            updateTime: now,
            creator: userId,
            updater: userId,
            code: textOf(scalars, 'code') ?? '',
            name: textOf(scalars, 'name') ?? null,
            remark: textOf(scalars, 'remark') ?? null,
            sort: intOf(scalars, 'sort') ?? null,
            status: intOf(scalars, 'status') ?? 0,
            type: intOf(scalars, 'type') ?? null,
            dataScope: intOf(scalars, 'dataScope') ?? null,
            tenantId: tenantId === null ? null : String(tenantId),
          }, 'INSERT')
          continue
        }
        // 已有行：只写**导入文件里出现过的**列（与 PATCH 同一判据：没提交的列不动
        // —— 否则「导入一个只有 code/status 的文件」会把 name 清空）。
        const patch: Record<string, unknown> = { updateTime: now, updater: userId }
        for (const name of WRITABLE_SCALARS) {
          if (!scalars.has(name)) {
            continue
          }
          if (name === 'code' && scalars.get('code') === null) {
            // NOT NULL 列给 null = 「不动这一列」。
            continue
          }
          patch[name] = scalars.get(name) ?? null
        }
        affected += await write(ROLE_MODEL, { id: existing, ...patch }, 'UPDATE')
      }
      return affected
    })
  }

  /**
   * `updateSupport = true` 时按 `code` 定位已有行。
   *
   * 走**事务内**的谓词端口：这里要的是「有没有这一行、它的 id 是什么」。`code` 的
   * 等值比较用字符串**精确**匹配（不是 `like`）：契约 `queryFields` 里 `code` 是 EQ，
   * 而导入的语义是「同一个业务标识」—— 实测 JVM 上 `?code=ztest1` 精确命中 2 行
   * （两条同 code 的脏数据），本实现取第一条（`id ASC` 兜底），与 `findFirst` 同义。
   *
   * 租户条件**加上**：`importRows` 的 `requireWriteAccess` 在 Kotlin 里是
   * 「别的租户的行不可见」（`visitTenantId` 存在时）。不加会让一次导入改到别租户的行。
   */
  private async existingByCode(
    session: OrmSession,
    code: string,
    tenantId: string | null,
  ): Promise<string | undefined> {
    const filters: FieldFilter[] = [{ kind: 'equals', property: 'code', value: code }]
    if (tenantId !== null) {
      filters.push({ kind: 'equals', property: 'tenantId', value: tenantId })
    }
    const rows = await this.db
      .queriesIn<{ readonly id: unknown }>(session, ROLE_MODEL, ['id'])
      .list({ filters, orders: [{ property: 'id', direction: 'asc' }] })
    const [row] = rows
    return row === undefined ? undefined : String(row.id)
  }

  /** 契约 → `ExcelSpec` + 规划 + 字典快照。契约缺 `excel` 段是部署事故，抛 500。 */
  private async plan(): Promise<{
    readonly spec: NonNullable<ReturnType<typeof excelSpecOf>>
    readonly plan: ReturnType<typeof planOf>
    readonly dictionary: ExcelDictionarySnapshot
  }> {
    const contract = await this.contracts.requireModel(ROLE_MODEL_CODE)
    const spec = excelSpecOf(contract.route)
    if (spec === null) {
      throw new Error(`Excel 能力未在契约中启用：MODEL:${ROLE_MODEL_CODE}`)
    }
    const dictionary = await this.dictionarySnapshot()
    return { spec, plan: planOf(spec, dictionary), dictionary }
  }

  /**
   * 字典快照：只查**契约里点名的**字典码（角色只有 `common_status`）。
   *
   * 条件与 `CrudExcelDictionaryImpl` 逐字一致：`dictType in codes AND status = 1
   * ORDER BY dictType asc, sort asc, id asc` —— 注意**不过滤 `deleted`**，
   * 那是 Kotlin 侧的现状（与读侧 `statusLabels()` 的 `deleted = 0` 不同，两处各自成立）。
   */
  private async dictionarySnapshot(): Promise<ExcelDictionarySnapshot> {
    const rows = await this.db
      .queries<{ dictType: unknown; value: unknown; label: unknown }>(DICT_DATA_MODEL, [
        'dictType', 'value', 'label',
      ])
      .list({
        filters: [
          { kind: 'equals', property: 'dictType', value: COMMON_STATUS_DICT },
          { kind: 'equals', property: 'status', value: 1 },
        ],
        orders: [
          { property: 'dictType', direction: 'asc' },
          { property: 'sort', direction: 'asc' },
          { property: 'id', direction: 'asc' },
        ],
      })
    return new ExcelDictionarySnapshot({
      [COMMON_STATUS_DICT]: rows.map((row) => ({
        value: String(row.value),
        label: String(row.label),
      })),
    })
  }
}

/** 导出列的属性名（只给用例与诊断用）。 */
export function roleExportProperties(
  spec: { readonly exportColumns: readonly ExcelColumnSpec[] },
): readonly string[] {
  return spec.exportColumns.map((column) => column.propertyName)
}

/** 单元格：可空文本/数字列 → 空单元格（与 Kotlin `values.getOrNull(i)` 同义）。 */
function textCell(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

function numberCell(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null
  }
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

/** 上下文用户编号；没有登录上下文时是 `null`（写 `creator`/`updater` 为 NULL）。 */
function auditOf(context: HttpContext): string | null {
  const userId = userIdOf(context)
  return userId === null ? null : String(userId)
}

/** 导入行 → 「属性名 → 值」（`convertRow` 的产物已经是强转后的值）。 */
function scalarsOfImportRow(
  row: Readonly<Record<string, unknown>>,
): ReadonlyMap<string, string | number | null> {
  const scalars = new Map<string, string | number | null>()
  for (const name of WRITABLE_SCALARS) {
    if (!(name in row)) {
      continue
    }
    const value = row[name]
    if (value === null || value === undefined) {
      scalars.set(name, null)
      continue
    }
    if (typeof value === 'number') {
      scalars.set(name, value)
      continue
    }
    scalars.set(name, String(value))
  }
  return scalars
}

function textOf(
  scalars: ReadonlyMap<string, string | number | null>,
  name: string,
): string | null | undefined {
  const value = scalars.get(name)
  if (value === undefined) {
    return undefined
  }
  return value === null ? null : String(value)
}

function intOf(
  scalars: ReadonlyMap<string, string | number | null>,
  name: string,
): number | null {
  const value = scalars.get(name)
  if (typeof value === 'number') {
    return value
  }
  if (value === null || value === undefined) {
    return null
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
