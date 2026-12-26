/**
 * `/system/user` 的 Excel 三端点（`export-excel` / `get-import-template` / `import`）。
 *
 * ## 这是全仓第一个 `customImport = true` 的模型，三处与角色/岗位**根本不同**
 *
 * | | 角色 / 岗位（`customImport = false`） | 用户（`customImport = true`） |
 * | --- | --- | --- |
 * | 模板列 | `importColumns ∪ exportColumns` 按标题合并 | 功能包给的 13 列（`SYSTEM_USER_IMPORT_COLUMNS`） |
 * | 表头不匹配文案 | `Excel 表头与当前实体不匹配` | `Excel 表头与当前导入模板不匹配` |
 * | 0 数据行 | 回 `0` | 业务码 `1002003004 导入用户数据不能为空！` |
 * | 逐行语义 | 契约校验 `validateModelValues` | 自己的顺序 + `UserServiceImpl.importRows` |
 *
 * 前三条已经在平台层（`@zjarlin/system-api/backend` 的 `excel/operations.ts`）由
 * `templateColumns` 这一个开关分派 —— 本文件只负责**造那 13 列**并把 `sink` 接上。
 *
 * ## 导出的三件与角色不同的事
 *
 * 1. **15 列、名字与模板不同**：导出用契约 `exportColumns` 的 15 个属性
 *    （`address` / `departmentNames` / `roleNames` / `createTime` 是模板里没有的），
 *    而模板 13 列。两边的标题有 4 处对不上（`现住址`↔`详细地址`、`用户状态`↔`启用状态`），
 *    所以导出只有 10 列带 `*`、`_import_options` 只有 2 列（部门 + 角色）——
 *    这正是 `withTemplateOptions()` 按 `normalizedTitle` 匹配的结果，不是巧合。
 * 2. **导出的行来源是通用 page**（`SystemUserExcelImpl.load` 里的
 *    `query.page(1, -1, conditions)`），**不是** `UserServiceImpl.findPage`。
 *    差异表见 `UserReadService.findExportRows` 的注释（19 个契约条件 vs 6 个手写条件）。
 * 3. **性别/状态用的是「库里的字典、只认 status = 1」**，
 *    而读侧的 `sex_dictText` 用的是「静态目录 ∪ 库行」。
 *    两者在真库上给出**不同**的答案：`system_user_sex` 那唯一一行 `1=男` 的
 *    `status` 是 **0**，于是导出/模板里「女」既有下拉也没有、`1` 也翻不成 `男`
 *    （实测 `flat02` 的 `sex = '1'` 导出成 `1`）；而 `/get` 的响应里是 `"男"`。
 *    这不是本实现的疏漏 —— 两处走的是两份不同的 SPI。
 *
 * ## 导入的落库语义（`UserServiceImpl.importRows` 的翻译）
 *
 * 1. **整批一个事务**：中途一行失败整体回滚（否则用户拿到「前 5 行进去了」的文件，
 *    重试会重复插入）。
 * 2. **已有行 = 11 个标量全覆盖 + 边全删全插**；`password` / `creator` / `updater` /
 *    其余 6 个列**完全不动**（草稿里没有它们）。实测：`nickname` / `email` / `avatar` /
 *    `login_ip` / `login_date` / `current_area_id` / `remark` 导入后保持原值。
 * 3. **`data` 的公式**（10 组实测拟合，见 `tests/user-excel.test.ts`）：
 *
 *    ```
 *    data = 1 + |现有 dept 边| + |现有 role 边| + |目标 dept| + |目标 role|
 *    ```
 *
 *    依据是 Jimmer 的 `VIOLENTLY_REPLACE` = **全删 + 全插 + 主行 UPDATE**，
 *    不是「差集替换」（差集替换会让「边不变」的那几组回 1 而不是 5）。
 *    `post` 边不参与：`toImportedSystemUser` 不给 `posts`，而 `MERGE` 对
 *    「草稿里没有的关联」什么都不做。
 *
 * ## 与 JVM 的三处**有意偏离**（台账已记）
 *
 * 1. **新账号补 `userType = ADMIN_USER_TYPE(2)`**：JVM 上
 *    `SystemUserExcelImpl.toImportedSystemUser` 没写 `userType`，而
 *    `system_users.user_type` 是 `NOT NULL` —— 任何「导入一个全新账号」都
 *    500 `null value in column "user_type"`。这里按**意图**补 2（登录/注册/短信登录
 *    三处也都写 2），不复刻那个 500。
 * 2. **`updateSupport = true` 时全新账号走 INSERT**：JVM 500
 *    `SaveException$NeitherIdNorKey`（Jimmer 侧 `SystemUser` 没有 `@Key`）。
 *    同角色/岗位的处置：按 Kotlin 的意图实现，不复刻已确认的缺陷。
 * 3. **`性别` 落在字典外（`zzz`）不炸**：JVM 也是 500，但被 `user_type` 掩盖 ——
 *    补了 userType 之后 TS 侧能正常落库（实测 `sex = 'zzz'` 落库成功）。
 */
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { platformError, visitTenantIdOf } from '@zjarlin/platform-http-contract/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import type { Db, FieldFilter, OrmSession } from '@zjarlin/tgm-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { AUTH_PASSWORD_PORT, type PasswordHasher } from '@zjarlin/system-auth/backend'
import {
  businessError,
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
  type ExcelColumnSpec,
  type ExcelFile,
  type ExcelRowSink,
  type ExcelRowSource,
  type SheetCell,
  type TemplateColumn,
} from '@zjarlin/system-api/backend'

import {
  ADMIN_USER_TYPE,
  COMMON_STATUS_DICT,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  USER_BUSINESS_CODE,
  USER_INITIAL_PASSWORD_KEY,
  USER_SEX_DICT,
} from './model/user-model.ts'
import { UserReadService } from './service/user-read.ts'
import { UserWriteService } from './service/user-write.ts'
import { rowWriter } from './write-row.ts'

/** `MODEL:systemUser` 的契约键后半段。 */
const USER_MODEL_CODE = 'systemUser'

/** `db.modelNamed()` 的口径。 */
const USER_MODEL = 'SystemUser'
const DEPT_MODEL = 'SystemDept'
const ROLE_MODEL = 'SystemRole'

/** 两张边表：复合主键、无模型，只能走 `selectsIn()` / `insertsIn()` / `deletesIn()`。 */
const USER_DEPT_MODEL = 'SystemUserDept'
const USER_ROLE_MODEL = 'SystemUserRole'
const USER_DEPT_PROPERTIES: readonly string[] = ['userId', 'deptId']
const USER_ROLE_PROPERTIES: readonly string[] = ['userId', 'roleId']

/** 字典表与配置表的模型名。 */
const DICT_DATA_MODEL = 'DictData'
const CONFIG_MODEL = 'SystemConfig'

/** 模板里 13 列的标题（`UserConstants` 的那批常量，逐字）。 */
export const USER_USERNAME_TITLE = '账号'
export const USER_REALNAME_TITLE = '姓名'
export const USER_MOBILE_TITLE = '联系方式'
export const USER_SEX_TITLE = '性别'
export const USER_ID_CARD_TITLE = '身份证号'
export const USER_WORK_NO_TITLE = '工号'
export const USER_ENTRY_DATE_TITLE = '入职日期'
export const USER_NATION_TITLE = '民族'
export const USER_NATIVE_PLACE_TITLE = '籍贯'
export const USER_DETAIL_ADDRESS_TITLE = '详细地址'
export const USER_STATUS_TITLE = '启用状态'
export const USER_DEPARTMENT_TITLE = '所属部门'
export const USER_ROLE_TITLE = '人员角色'

/**
 * 13 列模板（`SystemUserExcelImpl.SYSTEM_USER_IMPORT_COLUMNS` 逐条照抄）。
 *
 * `example` 不是装饰：它决定模板的**列宽**（`*身份证号` 是 5120/256 = 20 字符，
 * 只能由 `410***************` 这 18 个字符推出来）。见 `excel/operations.ts`
 * 的 `importTemplate`。
 *
 * 必填 11 列：`工号` 与 `详细地址` 可选。`启用状态` 必填但**不是** `status`
 * —— 这是它与契约 `importColumns` 里那个 `status`（`integer` + `common_status`）
 * 唯一的联系，标题不同，所以导出侧匹配不到它（`用户状态` ↔ `启用状态`）。
 */
export const SYSTEM_USER_IMPORT_COLUMNS: readonly (Omit<TemplateColumn, 'options'> & {
  readonly dictionaryCode: string | null
  readonly catalog: 'department' | 'role' | null
})[] = [
  { title: USER_USERNAME_TITLE, required: true, example: '123***', dictionaryCode: null, catalog: null },
  { title: USER_REALNAME_TITLE, required: true, example: '张三', dictionaryCode: null, catalog: null },
  { title: USER_MOBILE_TITLE, required: true, example: '12345678***', dictionaryCode: null, catalog: null },
  { title: USER_SEX_TITLE, required: true, example: '男/女', dictionaryCode: USER_SEX_DICT, catalog: null },
  { title: USER_ID_CARD_TITLE, required: true, example: '410***************', dictionaryCode: null, catalog: null },
  { title: USER_WORK_NO_TITLE, required: false, example: '***', dictionaryCode: null, catalog: null },
  { title: USER_ENTRY_DATE_TITLE, required: true, example: '2026/7/25', dictionaryCode: null, catalog: null },
  { title: USER_NATION_TITLE, required: true, example: '汉', dictionaryCode: null, catalog: null },
  { title: USER_NATIVE_PLACE_TITLE, required: true, example: '河南洛阳', dictionaryCode: null, catalog: null },
  { title: USER_DETAIL_ADDRESS_TITLE, required: false, example: '河南省洛阳市洛龙区xxx', dictionaryCode: null, catalog: null },
  { title: USER_STATUS_TITLE, required: true, example: '开启/关闭', dictionaryCode: COMMON_STATUS_DICT, catalog: null },
  { title: USER_DEPARTMENT_TITLE, required: true, example: '设备部', dictionaryCode: null, catalog: 'department' },
  { title: USER_ROLE_TITLE, required: true, example: '[下拉选择]', dictionaryCode: null, catalog: 'role' },
]

/**
 * 导入能写的 11 个标量（模板列的 13 个减去 `所属部门` / `人员角色` 两列关联）。
 *
 * 顺序照 `toImportedSystemUser` 的语句序（不是列序）：`depts` / `roles` 两列在
 * 第 5、6 步就算完，之后才是 `username`…
 */
const IMPORT_SCALARS: readonly (readonly [string, string])[] = [
  [USER_STATUS_TITLE, 'status'],
  [USER_SEX_TITLE, 'sex'],
  [USER_USERNAME_TITLE, 'username'],
  [USER_REALNAME_TITLE, 'realname'],
  [USER_MOBILE_TITLE, 'mobile'],
  [USER_ID_CARD_TITLE, 'idCard'],
  [USER_WORK_NO_TITLE, 'workNo'],
  [USER_ENTRY_DATE_TITLE, 'entryDate'],
  [USER_NATION_TITLE, 'nation'],
  [USER_NATIVE_PLACE_TITLE, 'nativePlace'],
  [USER_DETAIL_ADDRESS_TITLE, 'detailAddress'],
]

/**
 * `system_users` 里**非空**的业务列（`status` / `username` / `user_type`）。
 *
 * 导入的 UPDATE 分支要写全部 11 个标量，其中 `status` 不可能为 null（Excel 必填且
 * 只能是 0/1），这里留着是为了「哪天判据变了，也不要静默写 null」。
 */
const USER_NOT_NULL: ReadonlySet<string> = new Set(['status', 'username', 'userType'])

/** 导入的合法状态集（`VALID_IMPORT_STATUSES`）。 */
const VALID_IMPORT_STATUSES: ReadonlySet<number> = new Set([0, 1])

/**
 * 用户 Excel 能力。
 *
 * 三个方法各自一趟请求、没有共享状态：字典快照与部门/角色目录都是**每趟现查**的
 * （字典与部门可以在运行期改，缓存会让「改了部门名但模板还是旧下拉」）。
 */
@Single()
export class UserExcelService {
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: Db,
    @inject(UserReadService) private readonly read: UserReadService,
    @inject(UserWriteService) private readonly write: UserWriteService,
    @inject(AUTH_PASSWORD_PORT) private readonly password: PasswordHasher,
  ) {
    this.contracts = new LowcodeContractResolver(grmContractSource(db))
  }

  /**
   * `GET /system/user/get-import-template`：13 列 + 第 2 行示例值 + 隐藏的
   * `_import_options`（3 列：启用状态 / 所属部门 / 人员角色）。
   *
   * 真库里**性别没有下拉**：`system_user_sex` 只有 `1=男` 且 `status = 0`，
   * 而 `CrudExcelDictionaryImpl` 过滤 `status = 1`。所以 `_import_options`
   * 是 3 列而不是 4 列 —— 这一格很容易被「四列字典列都该有下拉」的直觉写错。
   */
  async importTemplate(visitTenantId: string | null = null): Promise<ExcelFile> {
    const { spec, plan, columns } = await this.plan(visitTenantId)
    return importTemplate(spec, plan, { templateColumns: columns })
  }

  /**
   * `GET /system/user/export-excel`：15 列数据 + 隐藏的 `_import_options`（2 列）。
   *
   * 条件走**全量透传**（`excelExportConditionsOf` 在路由层做），行来源是
   * `findExportRows`（通用 `page(1, -1, conditions)` 的语义）。
   */
  async export(
    conditions: Readonly<Record<string, readonly string[]>>,
    visitTenantId: string | null = null,
  ): Promise<ExcelFile> {
    const { spec, plan, dictionary, columns } = await this.plan(visitTenantId)
    return exportExcel(spec, plan, {
      conditions,
      dictionary,
      rows: this.rowSource(visitTenantId),
      projectRow: (row) => this.projectRow(row as unknown as UserExcelRow, dictionary),
      templateColumns: columns,
    })
  }

  /** `POST /system/user/import`：返回受影响行数（裸数字）。 */
  async import(
    bytes: Uint8Array,
    updateSupport: boolean,
    context: HttpContext,
  ): Promise<number> {
    const { spec, dictionary, columns, catalog } = await this.plan(visitTenantIdOf(context))
    return importExcel(spec, {
      bytes,
      updateSupport,
      dictionary,
      templateColumns: columns,
      sink: this.rowSink(context, dictionary, catalog),
    })
  }

  /**
   * 契约 → `ExcelSpec` + 规划 + 字典快照 + 13 个模板列 + 部门/角色目录。
   *
   * 契约缺 `excel` 段是部署事故（不是「这个模型没有 Excel 能力」），抛 500。
   */
  private async plan(visitTenantId: string | null): Promise<{
    readonly spec: NonNullable<ReturnType<typeof excelSpecOf>>
    readonly plan: ReturnType<typeof planOf>
    readonly dictionary: ExcelDictionarySnapshot
    readonly columns: readonly TemplateColumn[]
    readonly catalog: UserCatalog
  }> {
    const contract = await this.contracts.requireModel(USER_MODEL_CODE)
    const spec = excelSpecOf(contract.route)
    if (spec === null) {
      throw new Error(`Excel 能力未在契约中启用：MODEL:${USER_MODEL_CODE}`)
    }
    const dictionary = await this.dictionarySnapshot()
    const catalog = await this.loadCatalog(visitTenantId)
    const columns: readonly TemplateColumn[] = SYSTEM_USER_IMPORT_COLUMNS.map((column) => ({
      title: column.title,
      required: column.required,
      example: column.example,
      options: column.dictionaryCode !== null
        ? dictionary.labels(column.dictionaryCode)
        : optionsOfCatalog(column.catalog, catalog),
    }))
    return { spec, plan: planOf(spec, dictionary), dictionary, columns, catalog }
  }

  /**
   * 字典快照：契约里点名的**两个**字典码。
   *
   * 条件与 `CrudExcelDictionaryImpl` 逐字一致：
   * `dictType in codes AND status = 1 ORDER BY dictType asc, sort asc, id asc`。
   * 注意**不过滤 `deleted`** —— 那是 Kotlin 侧的现状（与读侧 `dictionaryLabels()`
   * 的 `deleted = 0` 不同，两处各自成立）。
   */
  private async dictionarySnapshot(): Promise<ExcelDictionarySnapshot> {
    const rows = await this.db
      .queries<{ dictType: unknown; value: unknown; label: unknown }>(DICT_DATA_MODEL, [
        'dictType', 'value', 'label',
      ])
      .list({
        filters: [
          { kind: 'oneOf', property: 'dictType', value: [USER_SEX_DICT, COMMON_STATUS_DICT] },
          { kind: 'equals', property: 'status', value: 1 },
        ],
        orders: [
          { property: 'dictType', direction: 'asc' },
          { property: 'sort', direction: 'asc' },
          { property: 'id', direction: 'asc' },
        ],
      })
    const byCode: Record<string, { value: string; label: string }[]> = {}
    for (const row of rows) {
      const code = String(row.dictType)
      const bucket = byCode[code] ?? []
      bucket.push({ value: String(row.value), label: String(row.label) })
      byCode[code] = bucket
    }
    return new ExcelDictionarySnapshot(byCode)
  }

  /**
   * 部门 / 角色目录（`loadCatalog()` 的翻译）。
   *
   * 两条查询：`SystemDept` / `SystemRole` 的 `{id, name}`，租户条件跟着
   * `visitTenantId`，`name ASC`。回来之后按「trim 后非空的 name」分组
   * （`toIdsByName`），于是同名的部门/角色天然落成 `List<Long>` 长度 > 1 ——
   * `singleOrNull()` 在导入时把它判成「名称不唯一」。
   */
  private async loadCatalog(visitTenantId: string | null): Promise<UserCatalog> {
    const [departments, roles] = await Promise.all([
      this.catalogRows(DEPT_MODEL, visitTenantId),
      this.catalogRows(ROLE_MODEL, visitTenantId),
    ])
    return {
      departmentIdsByName: idsByName(departments),
      roleIdsByName: idsByName(roles),
    }
  }

  private catalogRows(
    model: string,
    visitTenantId: string | null,
  ): Promise<readonly { readonly id: unknown; readonly name: unknown }[]> {
    const filters: FieldFilter[] = visitTenantId === null
      ? []
      : [{ kind: 'equals', property: 'tenantId', value: visitTenantId }]
    return this.db
      .queries<{ readonly id: unknown; readonly name: unknown }>(model, ['id', 'name'])
      .list({ filters, orders: [{ property: 'name', direction: 'asc' }] })
  }

  /** 导出的行来源（见 `UserReadService.findExportRows` 的差异表）。 */
  private rowSource(visitTenantId: string | null): ExcelRowSource {
    return {
      list: async (conditions) => {
        const rows = await this.read.findExportRows(conditions, visitTenantId)
        // 再用一次 `viewsOf` 把三条边 + 地区 + 字典一次补齐（一次批处理、四条额外查询）。
        return await this.read.viewsOf(rows) as unknown as readonly Readonly<Record<string, unknown>>[]
      },
    }
  }

  /**
   * `SystemUserExcelImpl.toExportRow` 的翻译（15 列，顺序 = 契约 `exportColumns`）。
   *
   * 四件事与 `userViewOf` 的口径不同、且都必须不同：
   *
   * 1. `sex` / `status` 用**库里的字典**（`status = 1` 过滤）翻 label，查不到回**原值**；
   * 2. `address` = `currentArea.name` 与 `detailAddress` 用 `""` 连接（**不是** `", "`），
   *    两段各自 trim 后非空才留 —— 实测 `flat02` 是 `\u4e2d\u56fdaddr` 这 6+3 个字符；
   * 3. `departmentNames` / `roleNames` 用 `", "` 连接（`joinToString()` 的默认分隔符），
   *    名字为 NULL 的**跳过**（不是写空串）；
   * 4. `createTime` 是 `yyyy-MM-dd HH:mm:ss`，直接用读侧已经算好的那个字符串。
   */
  private projectRow(row: UserExcelRow, dictionary: ExcelDictionarySnapshot): readonly SheetCell[] {
    return [
      textCell(row.username),
      textCell(row.realname),
      textCell(row.mobile),
      // `sex` 回退给的是**原值**（字符串），`status` 回退给的是**原始 `Int`** ——
      // 两者都不能先 `String()` 再回退：那会把字典外的 `status = 9` 从数字格
      // 写成文本格（JVM 写的是 `NUMBER`）。见 `dictionaryCellOf`。
      dictionaryCellOf(row.sex ?? null, USER_SEX_DICT, dictionary),
      textCell(row.idCard),
      textCell(row.workNo),
      textCell(row.entryDate),
      textCell(row.nation),
      textCell(row.nativePlace),
      textCell(addressOf(row.currentArea?.name, row.detailAddress)),
      dictionaryCellOf(row.status, COMMON_STATUS_DICT, dictionary),
      textCell(row.depts.map((dept) => dept.name ?? null).filter((name) => name !== null).join(', ')),
      textCell(row.roles.map((role) => role.name ?? null).filter((name) => name !== null).join(', ')),
      textCell(row.createTime),
      textCell(row.remark),
    ]
  }

  /** 导入的行去处：11 个标量 + 两组边（`insert` 见文件头第四节）。 */
  private rowSink(
    context: HttpContext,
    dictionary: ExcelDictionarySnapshot,
    catalog: UserCatalog,
  ): ExcelRowSink {
    return {
      insert: async (rows, updateSupport, rowNumbers) =>
        await this.importRows(rows, updateSupport, rowNumbers ?? [], context, dictionary, catalog),
    }
  }

  /**
   * `UserServiceImpl.importRows` 的翻译。
   *
   * 三步：逐行解析（`toImportedSystemUser`，抛 `Excel第N行：…`）→ 账号去重
   * （`Excel 中用户账号重复：X`，**平台 400**、不是业务码）→ 逐行校验
   * （`validateForSave`，与 `create`/`update` 同一套 14 步）→ 落库。
   *
   * ## 为什么解析与校验要分两趟
   *
   * Kotlin 那边就是两趟：`rows.map { row.toImportedSystemUser(...) }` 全部解析完，
   * 才进 `importRows`。所以「第 2 行账号重复」这条会**先**报，而第 3 行一个
   * 格式坏掉的日期反而报在它之后。合并成一趟会让两句话的优先级互换。
   */
  private async importRows(
    rows: readonly Readonly<Record<string, unknown>>[],
    updateSupport: boolean,
    rowNumbers: readonly number[],
    context: HttpContext,
    dictionary: ExcelDictionarySnapshot,
    catalog: UserCatalog,
  ): Promise<number> {
    const tenantId = visitTenantIdOf(context)
    // ① 空文件（只有表头）：业务码，不是 `0`。
    if (rows.length === 0) {
      throw businessError(USER_BUSINESS_CODE.IMPORT_LIST_IS_EMPTY, '导入用户数据不能为空！')
    }
    // ② 初始密码：`system.user.init-password` → 非空 → 4-16 位。
    const initialPassword = await this.initialPassword()
    // ③ 逐行解析（顺序见 `toImportedUser`）。
    const imported = rows.map((row, index) =>
      toImportedUser(row, rowNumbers[index] ?? index + 2, dictionary, catalog, tenantId))
    // ④ 账号去重（第一组重复的就是报出来的那个）。
    const duplicate = firstDuplicateOf(imported.map((row) => row.username.trim()))
    if (duplicate !== null) {
      throw platformValidation(`Excel 中用户账号重复：${duplicate}`)
    }
    // ⑤ 初始密码先过一遍判据（`requiredPassword`）：4-16 位，否则 400。
    //    真正摘要**逐行现算**（Kotlin 的 `withPreparedPassword` 每行都调一次
    //    `hash()`，bcrypt 每次带新盐 —— 复用同一份摘要会让整批导入的用户同密码同盐）。
    requiredPasswordOf(initialPassword, '初始密码不能为空')
    const usernames = [...new Set(imported.map((row) => row.username.trim()))]
    const now = currentTimestamp()
    return await this.db.transaction(async (session) => {
      const existing = await this.existingByUsername(session, usernames, tenantId)
      // ⑥ **先全部校验、再全部落库**（Kotlin 的 `rows.map { … validateForSave … }`
      //    在 `saveEntities` **之前**跑完）。合成一趟会让「第 2 行的手机号被第 1 行
      //    刚插进去的行占掉」变成 MOBILE_EXISTS —— 而 JVM 上两行都能进。
      for (const row of imported) {
        const original = existing.get(row.username.trim())
        if (original !== undefined && !updateSupport) {
          throw businessError(USER_BUSINESS_CODE.USERNAME_EXISTS, '用户账号已经存在')
        }
        await this.write.validateImportRow(session, row.scalars, original?.id ?? null)
      }
      const write = rowWriter(this.db, session)
      let affected = 0
      for (const row of imported) {
        const original = existing.get(row.username.trim())
        if (original === undefined) {
          // ⑦ 新行：INSERT。`userType = 2` 与「补 password」是本实现的**有意偏离**
          //    （文件头第五节第 1、2 条）。主键**只有新行**才现生成 —— 已有行必须
          //    沿用原主键，否则边表会挂到一条不存在的用户上。
          const userId = legacyIdGenerator.next()
          affected += await write(USER_MODEL, {
            id: userId,
            createTime: now,
            updateTime: now,
            updater: null,
            creator: null,
            tenantId: tenantId === null ? null : String(tenantId),
            userType: ADMIN_USER_TYPE,
            password: await this.password.hash(requiredPasswordOf(initialPassword, '初始密码不能为空')),
            ...scalarsObjectOf(row.scalars),
          }, 'INSERT')
          affected += await this.replaceEdges(session, userId, row.deptIds, 'dept')
          affected += await this.replaceEdges(session, userId, row.roleIds, 'role')
          continue
        }
        // ⑧ 已有行：11 个标量**全覆盖** + `updateTime` bump；`password` / `creator` /
        //    `updater` / 其余列一个都不动（草稿里没有它们）。
        const patch: Record<string, unknown> = { id: original.id, updateTime: now }
        if (tenantId !== null) {
          patch.tenantId = String(tenantId)
        }
        for (const [name, value] of row.scalars) {
          if (value === null && USER_NOT_NULL.has(name)) {
            continue
          }
          patch[name] = value
        }
        affected += 1 + await this.replaceEdges(session, original.id, row.deptIds, 'dept')
          + await this.replaceEdges(session, original.id, row.roleIds, 'role')
        await write(USER_MODEL, patch, 'UPDATE')
      }
      return affected
    })
  }

  /**
   * 一组边的 `VIOLENTLY_REPLACE`（全删 + 全插），返回**删 + 插**的行数。
   *
   * 注意不是差集替换：`112/3 → 112/3` 也要算 `1 + 1 = 2` 行（实测 `data = 5`
   * = 主行 1 + 部门 2 + 角色 2）。写成差集会得到 1，那 5 组「边不变」的实测值全会红。
   */
  private async replaceEdges(
    session: OrmSession,
    userId: string,
    targetIds: readonly string[],
    kind: 'dept' | 'role',
  ): Promise<number> {
    const model = kind === 'dept' ? USER_DEPT_MODEL : USER_ROLE_MODEL
    const property = kind === 'dept' ? 'deptId' : 'roleId'
    const properties = kind === 'dept' ? USER_DEPT_PROPERTIES : USER_ROLE_PROPERTIES
    const current = await this.db.selectsIn<Record<string, unknown>>(session, model, properties)
      .where({ userId })
    let affected = 0
    if (current.length > 0) {
      affected += await this.db.deletesIn(session, model).where({ userId })
    }
    for (const targetId of targetIds) {
      affected += await this.db.insertsIn(session, model).values({ userId, [property]: targetId })
    }
    return affected
  }

  /**
   * `sqlClient.createQuery(SystemUser) { where(username valueIn usernames); tenant? }` 的翻译。
   *
   * 顺便取 `password` —— `withPreparedPassword` 要拿它比「明文恰好等于摘要」那条
   * 几乎不可达的分支；`creator` / `updater` 不取（导入从不覆盖它们）。
   */
  private async existingByUsername(
    session: OrmSession,
    usernames: readonly string[],
    tenantId: string | null,
  ): Promise<ReadonlyMap<string, { readonly id: string; readonly password: string | null }>> {
    if (usernames.length === 0) {
      return new Map()
    }
    const filters: FieldFilter[] = [{ kind: 'oneOf', property: 'username', value: [...usernames] }]
    if (tenantId !== null) {
      filters.push({ kind: 'equals', property: 'tenantId', value: tenantId })
    }
    const rows = await this.db
      .queriesIn<{ readonly id: unknown; readonly username: unknown; readonly password: unknown }>(
        session, USER_MODEL, ['id', 'username', 'password'],
      )
      .list({ filters })
    const byName = new Map<string, { id: string; password: string | null }>()
    for (const row of rows) {
      const name = String(row.username)
      if (byName.has(name)) {
        // 同一账号在库里出现两次（`username` 没有唯一约束）：取第一条，与
        // Kotlin 的 `associateBy { username }` 一致。
        continue
      }
      byName.set(name, {
        id: String(row.id),
        password: row.password === null || row.password === undefined ? null : String(row.password),
      })
    }
    return byName
  }

  /**
   * `foundationQueries.findConfigValues('system.user.init-password').firstOrNull()`。
   *
   * 真库里是 `123456`。这条配置缺失时**不是** 400「初始密码不能为空」，
   * 而是业务码 `1002003009` —— 两句话两个码，混了会让「配置被删了」表现成
   * 「导入文件有问题」。
   */
  private async initialPassword(): Promise<string> {
    const rows = await this.db
      .queries<{ readonly value: unknown }>(CONFIG_MODEL, ['value'])
      .list({
        filters: [{ kind: 'equals', property: 'key', value: USER_INITIAL_PASSWORD_KEY }],
        orders: [{ property: 'id', direction: 'asc' }],
      })
    const [row] = rows
    const text = row === undefined || row.value === null || row.value === undefined
      ? ''
      : String(row.value).trim()
    if (text.length === 0) {
      throw businessError(USER_BUSINESS_CODE.IMPORT_INIT_PASSWORD, '初始密码不能为空')
    }
    return text
  }
}

/** 导出行的形状（`UserView` 的子集，`viewsOf()` 的产物）。 */
interface UserExcelRow {
  readonly username: string
  readonly realname?: string
  readonly mobile?: string
  readonly sex?: string
  readonly idCard?: string
  readonly workNo?: string
  readonly entryDate?: string
  readonly nation?: string
  readonly nativePlace?: string
  readonly detailAddress?: string
  readonly status: number
  readonly createTime: string
  readonly remark?: string
  readonly depts: readonly { readonly name?: string }[]
  readonly roles: readonly { readonly name?: string }[]
  readonly currentArea?: { readonly name?: string }
}

/** 部门 / 角色目录：名字 → 主键列表（同名多个 = 名称不唯一）。 */
interface UserCatalog {
  readonly departmentIdsByName: ReadonlyMap<string, readonly string[]>
  readonly roleIdsByName: ReadonlyMap<string, readonly string[]>
}

/** 一行已解析的导入行。 */
interface ImportedUser {
  readonly username: string
  /** 11 个标量（属性名 → 值），`null` 只可能来自 `工号` / `详细地址`。 */
  readonly scalars: ReadonlyMap<string, string | number | null>
  readonly deptIds: readonly string[]
  readonly roleIds: readonly string[]
}

/** `toIdsByName`：`name?.trim()?.takeIf { isNotEmpty }` 之后按名字分组。 */
function idsByName(
  rows: readonly { readonly id: unknown; readonly name: unknown }[],
): ReadonlyMap<string, readonly string[]> {
  const grouped = new Map<string, string[]>()
  for (const row of rows) {
    if (row.name === null || row.name === undefined) {
      continue
    }
    const name = String(row.name).trim()
    if (name.length === 0) {
      continue
    }
    const bucket = grouped.get(name) ?? []
    bucket.push(String(row.id))
    grouped.set(name, bucket)
  }
  return grouped
}

/** 模板里某一列的 `options`：字典列走字典，目录列走目录。 */
function optionsOfCatalog(
  catalog: 'department' | 'role' | null,
  loaded: UserCatalog,
): readonly string[] {
  if (catalog === 'department') {
    return [...loaded.departmentIdsByName.keys()].sort()
  }
  if (catalog === 'role') {
    return [...loaded.roleIdsByName.keys()].sort()
  }
  return []
}

/** 单元格：可空文本 → 空单元格（与 Kotlin `values.getOrNull(i)` 同义）。 */
function textCell(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value)
}

/**
 * `listOfNotNull(currentArea?.name, detailAddress).filter(String::isNotBlank).joinToString("")`。
 *
 * 分隔符是**空串**（不是 `", "`）：实测 `flat02` 的两个片段是
 * `\u4e2d\u56fd` 与 `addr` → 单元格就是 `\u4e2d\u56fdaddr`。
 */
function addressOf(areaName: string | undefined, detailAddress: string | undefined): string {
  return [areaName, detailAddress]
    .filter((part): part is string => part !== undefined && part.trim().length > 0)
    .join('')
}

/** 第一组出现多次的那个值（`groupingBy{}.eachCount().firstOrNull { > 1 }`）。 */
function firstDuplicateOf(values: readonly string[]): string | null {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) {
      return value
    }
    seen.add(value)
  }
  return null
}

/** 平台 400（`ValidationException`）：文案原样进响应信封的 `msg`。 */
function platformValidation(message: string): Error {
  return platformError('validation', message)
}

/** 业务层 400（`ValidationException`）：与 {@link platformValidation} 同一个形状。 */
function validationErrorOf(message: string): Error {
  return platformError('validation', message)
}

/**
 * `String?.requiredPassword(message)`：trim 后非空 + 4-16 位。
 *
 * 与 `user-write.ts` 里那份同名函数逐字同源（两处各自私有，不上移：
 * 它读的是本模块的 `MIN/MAX_PASSWORD_LENGTH`，上移会让「改密码长度上限」
 * 变成一次跨包改动）。
 */
function requiredPasswordOf(
  value: string | null | undefined,
  message: string,
): string {
  const text = value === null || value === undefined ? '' : value.trim()
  if (text.length === 0) {
    throw validationErrorOf(message)
  }
  if (text.length < MIN_PASSWORD_LENGTH || text.length > MAX_PASSWORD_LENGTH) {
    throw validationErrorOf('密码长度为 4-16 位')
  }
  return text
}

/** 一行 Excel → {@link ImportedUser}（`toImportedSystemUser` 的翻译）。 */
function toImportedUser(
  row: Readonly<Record<string, unknown>>,
  rowNumber: number,
  dictionary: ExcelDictionarySnapshot,
  catalog: UserCatalog,
  tenantId: string | null,
): ImportedUser {
  // ① `启用状态`：字典归一 → 必须能转整数 → 必须 0/1。三句话三层，顺序不可换
  //    （实测 `zzz` 报「必须是有效字典值」、`2` 报「只能填写 0 或 1」）。
  const statusText = dictionaryValue(dictionary, COMMON_STATUS_DICT, requiredCell(row, USER_STATUS_TITLE, rowNumber), USER_STATUS_TITLE, rowNumber)
  const status = /^[+-]?\d+$/.test(statusText) ? Number(statusText) : null
  if (status === null) {
    throw validationErrorOf(`Excel第${rowNumber}行：${USER_STATUS_TITLE} 必须是有效字典值`)
  }
  if (!VALID_IMPORT_STATUSES.has(status)) {
    throw validationErrorOf(`Excel第${rowNumber}行：启用状态只能填写 0 或 1`)
  }
  // ② `性别`：只做字典归一，**不校验**是否在字典里（实测 `zzz` 能落库）。
  const sex = dictionaryValue(dictionary, USER_SEX_DICT, requiredCell(row, USER_SEX_TITLE, rowNumber), USER_SEX_TITLE, rowNumber)
  // ③ / ④ 两组关联：按 `,`/`，` 切 + trim + 去空 + distinct，再逐个查目录。
  const deptIds = associationIds(requiredCell(row, USER_DEPARTMENT_TITLE, rowNumber), rowNumber, USER_DEPARTMENT_TITLE, catalog.departmentIdsByName)
  const roleIds = associationIds(requiredCell(row, USER_ROLE_TITLE, rowNumber), rowNumber, USER_ROLE_TITLE, catalog.roleIdsByName)
  // ⑤ 其余标量（顺序即 `toImportedSystemUser` 的语句序）。
  const scalars = new Map<string, string | number | null>()
  scalars.set('status', status)
  scalars.set('sex', sex)
  for (const [title, property] of IMPORT_SCALARS) {
    if (property === 'status' || property === 'sex') {
      continue
    }
    if (property === 'workNo' || property === 'detailAddress') {
      scalars.set(property, optionalCell(row, title))
      continue
    }
    if (property === 'entryDate') {
      scalars.set(property, importDateOf(requiredCell(row, title, rowNumber), rowNumber))
      continue
    }
    scalars.set(property, requiredCell(row, title, rowNumber))
  }
  return {
    username: String(scalars.get('username') ?? ''),
    scalars,
    deptIds,
    roleIds,
  }
}

/**
 * 字典归一（`SystemUserExcelCatalog.dictionaryValue` 的翻译）。
 *
 * 与平台层 `ExcelDictionarySnapshot.normalize` 的三条判据相同，**两句文案不同**：
 * 这里带行号（`Excel第N行：` 无空格），平台层那条是 `Excel 列 X 的字典标签…`。
 * 两句话都来自 JVM，只是分属两个实现，不要合并。
 */
function dictionaryValue(
  dictionary: ExcelDictionarySnapshot,
  code: string,
  rawValue: string,
  title: string,
  rowNumber: number,
): string {
  const value = rawValue.trim()
  const options = dictionary.optionsOf(code)
  if (options.some((option) => option.value === value)) {
    return value
  }
  const matches = options.filter((option) => option.label === value)
  if (matches.length > 1) {
    throw validationErrorOf(`Excel第${rowNumber}行：${title} 的字典标签 '${value}' 对应多个值`)
  }
  return matches[0]?.value ?? value
}

/** `split(',', '，').map(trim).filter(isNotEmpty).distinct()` 再逐个查名字。 */
function associationIds(
  rawValue: string,
  rowNumber: number,
  title: string,
  idsByName: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  const names = [...new Set(
    rawValue.split(/[,，]/).map((name) => name.trim()).filter((name) => name.length > 0),
  )]
  if (names.length === 0) {
    throw validationErrorOf(`Excel第${rowNumber}行：${title}不能为空`)
  }
  return names.map((name) => {
    const ids = idsByName.get(name)
    if (ids === undefined || ids.length !== 1) {
      throw validationErrorOf(`Excel第${rowNumber}行：${title} 不存在或名称不唯一：${name}`)
    }
    return ids[0] as string
  })
}

/** `required(title)`：`Excel第N行：<title>不能为空`（**无空格**在「行」与标题之间）。 */
function requiredCell(
  row: Readonly<Record<string, unknown>>,
  title: string,
  rowNumber: number,
): string {
  const value = row[title]
  const text = value === null || value === undefined ? '' : String(value).trim()
  if (text.length === 0) {
    throw validationErrorOf(`Excel第${rowNumber}行：${title}不能为空`)
  }
  return text
}

/** `optional(title)`：空白 → `null`（`工号` / `详细地址` 两列）。 */
function optionalCell(
  row: Readonly<Record<string, unknown>>,
  title: string,
): string | null {
  const value = row[title]
  const text = value === null || value === undefined ? '' : String(value).trim()
  return text.length === 0 ? null : text
}

/**
 * `toUserImportDate`：先 `LocalDate.parse`（**严格** `yyyy-MM-dd`），失败再
 * `yyyy/M/d`（**SMART** 解析，于是 `2026/2/30` → `2026-02-28`）。
 *
 * 三处实测（决定了这里不能「统一用一种解析」）：
 *
 * | 输入 | JVM | 原因 |
 * | --- | --- | --- |
 * | `2026-7-5` | 400 | ISO_LOCAL_DATE 要求两位月日 |
 * | `2026-02-31` | 400 | ISO 是 STRICT，越界不接受 |
 * | `2026/2/30` | **200，落 2026-02-28** | `yyyy/M/d` 是 SMART，越界**钳位** |
 * | `2026/2/0` / `2026/13/1` / `26/1/1` | 400 | 日 0 / 月 13 / 年份必须 4 位 |
 * | `2026/1/1/1` | 400 | 多一段 |
 */
function importDateOf(text: string, rowNumber: number): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (iso !== null) {
    const [, y, m, d] = iso
    if (isRealDate(Number(y), Number(m), Number(d))) {
      return text
    }
    throw validationErrorOf(`Excel第${rowNumber}行：${USER_ENTRY_DATE_TITLE} 格式错误`)
  }
  const slash = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(text)
  if (slash !== null) {
    const year = Number(slash[1])
    const month = Number(slash[2])
    const day = Number(slash[3])
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      // SMART 解析的钳位：`2026/2/30` → 2026-02-28，`2026/4/31` → 2026-04-30。
      const last = daysInMonth(year, month)
      return `${pad(year, 4)}-${pad(month, 2)}-${pad(Math.min(day, last), 2)}`
    }
  }
  throw validationErrorOf(`Excel第${rowNumber}行：${USER_ENTRY_DATE_TITLE} 格式错误`)
}

function isRealDate(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0')
}

/** 标量映射 → 可展开的对象（`{...scalars}` 对 `Map` 不成立）。 */
function scalarsObjectOf(
  scalars: ReadonlyMap<string, string | number | null>,
): Record<string, unknown> {
  return Object.fromEntries(scalars)
}
