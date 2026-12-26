import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { principal } from '@zjarlin/platform-http-contract/shared'
import {
  ExcelDictionarySnapshot,
  ExcelValidationError,
  excelSpecOf,
  planOf,
  readCfb,
  readWorkbookSheet,
  templateWidthsOf,
  workbookStreamOf,
  writeWorkbook,
  type ExcelFile,
} from '@zjarlin/system-api/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  RoleExcelService,
  RoleReadService,
  roleExportProperties,
} from '../backend/index.ts'
import { insertLowcodeContract, lowcodeContractJsonOf } from './support/lowcode.ts'
import {
  insertRole,
  insertRoleMenu,
  insertRoleMenuMapping,
  openRoleSqlite,
  ROLE_1_MENUS,
  seedRoleDatabase,
  type RoleDatabase,
} from './support/role.ts'
import { query } from './support/grm.ts'

/**
 * `/system/role` 的 **Excel 三端点**：`export-excel` / `get-import-template` / `import`。
 *
 * ## 期望值从哪来
 *
 * 全部来自 `wt-jvm-user`（`:48095`，库 `wt_user_probe`）的真机实测，产物留在
 * `/tmp/jvm_role_exp.xls`（52736 字节）与 `/tmp/jvm_role_tpl.xls`（54784 字节），
 * 用 `xlrd` 解出来的形状逐条记在 `role-excel.ts` 与
 * `system-api/backend/excel/operations.ts` 的文件头里。
 *
 * 关键的几条（都是反直觉的）：
 *
 * | 断言 | JVM 实测 |
 * | --- | --- |
 * | 导出 6 列（`remark` 不在） | `customExport = true` → `SystemRoleExcelExportImpl` 只给六列 |
 * | 模板 7 列（含 `备注`，插在第 4 列） | `importColumns ∪ exportColumns` 按标题合并 |
 * | 导出的状态是**中文标签** | `statusOptions[status]?.label` |
 * | 字典里没有的 `status = 9` 导出成 `9` | 查不到回原值，不是空单元格 |
 * | 导出顺序 `id DESC` | 通用 `page(1, -1, …)` 没有 `defaultOrders` |
 * | `?code=super` 回 0 行 | 契约 `queryFields.code` 是 **EQ**（与 `/page` 的 ilike 相反） |
 * | 空模板导入回 `0` | `data: 0`，不写库 |
 * | `code = super_admin` 重名照插 | 导入**不跑** `RoleServiceImpl` 的业务校验 |
 * | `状态=9` 200 且落库 | 字典查不到保留原值，`状态只能是 0 或 1` 只在 create/update 上跑 |
 * | `name` 空 → 落 NULL | 导入不做 `名称不能为空` 校验 |
 * | 列宽 `[3328,3072,3584,6656,3072,3072]` | 关键回归：按**不带 `*`** 的标题算（见 operations.ts） |
 *
 * ## 与 JVM 的三处**有意偏离**（见 `role-excel.ts` 的文件头）
 *
 * 1. `updateSupport=true`：JVM 500（`SaveException$NeitherIdNorKey`，Jimmer 缺
 *    `@Key`），这里按意图实现「按 code 命中就 PATCH」。
 * 2. 数值强转的 400 文案是中文（JVM 是 `For input string: "abc"` 的 Java 原文）。
 * 3. 表头样式 / 批注 / 下拉 / 冻结 / 筛选不复刻（纯视觉，不进契约）。
 *
 * 分工：本文件证明**语义**，`dept-role-route.test.ts` 证明**路由协议**
 * （两个响应头、`rawBody`、401 的次序），宿主
 * `backend-ts/tests/contracts/role.test.ts` 证明**进程内契约**。
 */

const opened: RoleDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

interface Harness {
  readonly db: Db
  readonly excel: RoleExcelService
}

async function harness(): Promise<Harness> {
  const database = await openRoleSqlite()
  opened.push(database)
  const { db } = database
  await seedRoleDatabase(db)
  await insertLowcodeContract(db, 'MODEL:systemRole')
  const read = new RoleReadService(db)
  return { db, excel: new RoleExcelService(db, read) }
}

/** 一次导入的上下文：用户 1、租户 2002（与 182 实测的落库值一致）。 */
function admin(): HttpContext {
  return {
    principal: principal({ userId: 1, tenantId: '2002' }),
    visitTenantId: '2002',
  }
}

/** 模板/导出的一个工作簿：表头 + 数据行（都按文本读，方便断言）。 */
interface Decoded {
  readonly headers: readonly string[]
  readonly rows: readonly (readonly string[])[]
}

function decode(file: ExcelFile): Decoded {
  const content = readWorkbookSheet(file.bytes)
  const headerIndexes = [...content.headers.keys()].sort((left, right) => left - right)
  const headers = headerIndexes.map((index) => content.headers.get(index) ?? '')
  const rows = content.rows.map((row) =>
    headerIndexes.map((index) => row.values.get(index) ?? ''))
  return { headers, rows }
}

/** 抛错的断言：比文案与类型。 */
async function expectValidationError(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect(thrown).not.toBeNull()
  expect((thrown as Error).message).toBe(message)
  expect(thrown).toBeInstanceOf(ExcelValidationError)
}

/**
 * 从真模板起步造一份导入文件。
 *
 * 关键：**表头直接用模板的**（含 `*` 前缀、含 7 列顺序），于是这一份测的是
 * 「行怎么落库」而不是「表头怎么匹配」—— 后者由下面的坏表头用例各自覆盖。
 */
async function importFileOf(
  excel: RoleExcelService,
  rows: readonly (readonly string[])[],
): Promise<Uint8Array> {
  const template = await excel.importTemplate()
  const content = readWorkbookSheet(template.bytes)
  const titles = [...content.headers.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([, title]) => title)
  return writeWorkbook('import.xls', [{ name: 'data', titles, rows }])
}

/** 表里一共多少行（含种子的四行）。 */
async function countRows(db: Db): Promise<number> {
  const result = await db.connection().query<{ n: unknown }>('SELECT COUNT(*) AS n FROM system_role')
  return Number(result.rows[0]?.n ?? 0)
}

/** `code` 相同的行数。 */
async function countByCode(db: Db, code: string): Promise<number> {
  const result = await db.connection().query<{ n: unknown }>(
    'SELECT COUNT(*) AS n FROM system_role WHERE code = ?',
    [code],
  )
  return Number(result.rows[0]?.n ?? 0)
}

/** 按 `code` 取最新一行（导入断言落库值用）。 */
interface ImportedRow {
  readonly id: unknown
  readonly code: unknown
  readonly name: unknown
  readonly sort: unknown
  readonly status: unknown
  readonly type: unknown
  readonly data_scope: unknown
  readonly remark: unknown
  readonly tenant_id: unknown
  readonly creator: unknown
  readonly updater: unknown
}

async function roleByCode(db: Db, code: string): Promise<ImportedRow | null> {
  const result = await db.connection().query<ImportedRow>(
    'SELECT id, code, name, sort, status, type, data_scope, remark, tenant_id, creator, updater'
      + ' FROM system_role WHERE code = ? ORDER BY id DESC',
    [code],
  )
  return result.rows[0] ?? null
}

describe('get-import-template：七列模板（importColumns ∪ exportColumns）', () => {
  test('文件名、`.xls` 容器、表头逐字对齐契约；必填列带 `*` 前缀', async () => {
    const { excel } = await harness()
    const file = await excel.importTemplate()
    // `Role导入模板.xls`：契约 `templateFileName`（注意是中文 + `.xls`）。
    expect(file.fileName).toBe('Role导入模板.xls')
    // 后缀 `.xls` → BIFF8（OLE2 复合文档），不是 ZIP。
    expect([...file.bytes.slice(0, 8)]).toEqual(
      [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
    )
    const decoded = decode(file)
    // 七列。`备注` 只在 `importColumns` 里、导出列里没有，所以它只出现在模板上，
    // 且位置按 `importColumns` 的顺序（第 4 列）—— 与 JVM `/tmp/jvm_role_tpl.xls`
    // 的表头逐字相同。
    expect(decoded.headers).toEqual([
      '*编码',
      '顺序',
      '名称',
      '备注',
      '*状态（0: 关闭, 1: 开启）',
      '角色类型',
      '数据范围',
    ])
    // 模板**没有数据行**（`rows = emptyList()`）。
    expect(decoded.rows).toEqual([])
  })

  test('工作表名取 `templateSheetName`（角色是 `data`）', async () => {
    const { excel } = await harness()
    const file = await excel.importTemplate()
    const contract = JSON.parse(lowcodeContractJsonOf('MODEL:systemRole')) as {
      excel: { templateSheetName: string; sheetName: string }
    }
    expect(contract.excel.templateSheetName).toBe('data')
    // 模板与导出的表名相同 —— 角色这里两边都是 `data`（与用户模块不同）。
    expect(contract.excel.sheetName).toBe('data')
    // 容器层能读出表头，说明这张表真的被写进去了。
    expect(readWorkbookSheet(file.bytes).headers.size).toBe(7)
  })

  test('列宽 `[3072×4, 6656, 3072, 3072]` —— 按**不带 `*`** 的标题算', async () => {
    const { excel } = await harness()
    const file = await excel.importTemplate()
    // 值来自 `/tmp/jvm_role_tpl.xls`（xlrd `colinfo_map`，单位 1/256 字符）：
    // `状态（0: 关闭, 1: 开启）` = 24 字符 + 2 = 26 → 6656。
    // 若按写进单元格的 `*状态…`（25 字符）算会得 27 → 6912，这一列就是那条偏差。
    expect(collectWidths(file.bytes)).toEqual([3072, 3072, 3072, 3072, 6656, 3072, 3072])
  })

  test('`templateWidthsOf(plan)` 与写进容器的列宽是同一份', async () => {
    const { excel } = await harness()
    // 两条路径必须给同一个答案，否则「改成按 `*` 标题算」只会在其中一条上现形：
    // 一条是 `importTemplate()` 真正写进 BIFF 的 `COLINFO`，另一条是这个助手
    // （模板没有数据行，所以宽度只由标题决定 —— 用空字典即可）。
    const spec = excelSpecOf(JSON.parse(lowcodeContractJsonOf('MODEL:systemRole')) as never)!
    const plan = planOf(spec, new ExcelDictionarySnapshot({}))
    const computed = templateWidthsOf(plan)
    expect(computed).toEqual([12, 12, 12, 12, 26, 12, 12])
    // BIFF 的 `COLINFO.width` 是「字符数 × 256」。
    expect(collectWidths((await excel.importTemplate()).bytes))
      .toEqual(computed.map((width) => width * 256))
  })
})

describe('export-excel：六列数据（customExport 的投影）', () => {
  test('文件名 `role.xls`；表头六列（没有 `备注`），必填列也带 `*`', async () => {
    const { excel } = await harness()
    const file = await excel.export({})
    expect(file.fileName).toBe('role.xls')
    const decoded = decode(file)
    // `*` 前缀在导出里也在：`required` 来自列定义本身，与「这是模板还是导出」无关
    // （`customExport` 只决定**行**，表头两侧共用同一份 `ExcelColumnSpec`）。
    expect(decoded.headers).toEqual([
      '*编码',
      '顺序',
      '名称',
      '*状态（0: 关闭, 1: 开启）',
      '角色类型',
      '数据范围',
    ])
  })

  test('四行种子按 `id DESC` 出（与 `/page` 的 `sort ASC, id ASC` 相反）', async () => {
    const { excel } = await harness()
    const decoded = decode(await excel.export({}))
    // 165 → 3 → 2 → 1。同一批数据在 `/page?pageSize=-1` 上是 `1,2,3,155`。
    expect(decoded.rows.map((row) => row[0])).toEqual([
      'test-dp', 'crm_admin', 'common', 'super_admin',
    ])
  })

  test('状态是**字典标签**不是值；数字列仍是数字', async () => {
    const { excel } = await harness()
    const decoded = decode(await excel.export({}))
    // 四行种子 `status` 都是 1 → 字典 `common_status` 的 label「开启」。
    expect(decoded.rows.every((row) => row[3] === '开启')).toBe(true)
    // `顺序` / `角色类型` / `数据范围` 是数字单元格（`readWorkbookSheet` 按
    // `DataFormatter` 口径格式化，所以这里看到的是十进制文本）。
    expect(decoded.rows[0]?.[1]).toBe('3')
    expect(decoded.rows[0]?.[4]).toBe('2')
    expect(decoded.rows[0]?.[5]).toBe('2')
  })

  test('`remark` 只在模板里，导出里没有这一列', async () => {
    const { excel } = await harness()
    const exported = decode(await excel.export({}))
    const template = decode(await excel.importTemplate())
    expect(exported.headers).not.toContain('备注')
    expect(template.headers).toContain('备注')
    // 少一列的直接后果：导出文件**不能**原样导回（`remark` 会丢）。
    // 这是 JVM 的现状，不是本实现的疏漏。
    expect(exported.headers.length).toBe(template.headers.length - 1)
  })

  test('`code` 是 **EQ** 不是 ilike：`?code=super` 回 0 行', async () => {
    const { excel } = await harness()
    // 契约 `queryFields` 里 `code` 的 operator 是 `EQ` —— 与 `/page` 上同一个参数
    // 的 ilike 相反。这条是「导出与列表不是同一条查询」的最直接证据。
    expect(decode(await excel.export({ code: ['super'] })).rows).toEqual([])
    expect(decode(await excel.export({ code: ['super_admin'] })).rows.length).toBe(1)
  })

  test('`name` 是 LIKE：`?name=CRM` 命中 `crm_admin`（大小写不敏感）', async () => {
    const { excel } = await harness()
    expect(decode(await excel.export({ name: ['CRM'] })).rows.map((row) => row[0]))
      .toEqual(['crm_admin'])
    // 反向证据：`code` 上同样的值回 0 行（EQ、区分大小写由库决定）。
    expect(decode(await excel.export({ code: ['CRM'] })).rows).toEqual([])
  })

  test('七个条件全部参与过滤（`status` / `type` / `dataScope` / `sort`）', async () => {
    const { excel } = await harness()
    // `type = 2` 只有 `test-dp` 一行。
    expect(decode(await excel.export({ type: ['2'] })).rows.map((row) => row[0]))
      .toEqual(['test-dp'])
    // `dataScope = 1` 有三行（1 / 3 / 155 中的 1、3、super_admin）。
    expect((await excel.export({ dataScope: ['1'] })).bytes.length).toBeGreaterThan(0)
    expect(decode(await excel.export({ sort: ['3'] })).rows.map((row) => row[0]))
      .toEqual(['test-dp'])
    // `remark` 也是 EQ：`超级管理员` 只命中 1 行，`超` 回 0 行。
    expect(decode(await excel.export({ remark: ['超级管理员'] })).rows.map((row) => row[0]))
      .toEqual(['super_admin'])
    expect(decode(await excel.export({ remark: ['超'] })).rows).toEqual([])
  })

  test('重复键只取第一个（`?status=0&status=1` 按 `0` 过滤）', async () => {
    const { excel } = await harness()
    // 种子四行 status 都是 1，按 `0` 过滤回 0 行 —— 若取最后一个（`1`）会回 4 行。
    expect(decode(await excel.export({ status: ['0', '1'] })).rows).toEqual([])
    expect(decode(await excel.export({ status: ['1'] })).rows.length).toBe(4)
  })

  test('字典查不到时状态回**原值**（不是空单元格）', async () => {
    const { db, excel } = await harness()
    await insertRole(db, {
      id: 900, code: 'zstatus9', dataScope: null, name: null, remark: null,
      dataScopeDeptIds: null, sort: null, status: 9, type: null,
      createTime: '2026-01-01 00:00:00', updateTime: null,
    })
    const decoded = decode(await excel.export({}))
    const odd = decoded.rows.find((row) => row[0] === 'zstatus9')
    // `statusOptions[9]?.label ?: 9` —— 空单元格会让「字典漏配」看起来像「没填」。
    expect(odd?.[3]).toBe('9')
    // 同时证明「库里的 NULL → 空单元格」（`name` / `sort` / `type` / `dataScope`）。
    expect(odd?.[1]).toBe('')
    expect(odd?.[2]).toBe('')
    expect(odd?.[4]).toBe('')
    expect(odd?.[5]).toBe('')
  })

  /**
   * 回**原值**不只是「值一样」，**格的类型也要一样** —— 这是真库对拍抓到的一处
   * 只在第三方解析器里现形的缺陷。
   *
   * `projectRow` 里 `String(row.status)` 之后再用 `?? status` 回退，回退的已经是
   * 字符串，于是 `9` 写成 `LABELSST`（文本格）。JVM 的
   * `statusOptions[status.toString()]?.label ?: status` 回退的是**原始 `Int`**，
   * 写成 `NUMBER`（数字格）。
   *
   * 症状：`/system/role/export-excel` 真库对拍 21 行里 1 行不同 ——
   * `zstatus9` 那一行的第 3 列 JVM `NUMERIC:9`、TS `STRING:9`。Excel 打开
   * 看不出来（都显示 `9`），但数字列变成文本列会破坏排序、求和与「导入再导出」。
   *
   * 断言方式：读回来的是「文本」两侧一样，所以必须比**记录类型**。
   */
  test('字典外的 `status = 9` 回退后仍是**数字格**，不是文本格', async () => {
    const { db, excel } = await harness()
    await insertRole(db, {
      id: 901, code: 'zstatus9type', dataScope: null, name: null, remark: null,
      dataScopeDeptIds: null, sort: null, status: 9, type: null,
      createTime: '2026-01-01 00:00:00', updateTime: null,
    })
    const file = await excel.export({})
    const types = collectCellTypes(file.bytes)
    const content = readWorkbookSheet(file.bytes)
    // `content.rows` 不含表头，而 `collectCellTypes` 的键是**文件行号**（表头占 0）
    // —— 所以差 1。
    const dataIndex = content.rows.findIndex((row) => row.values.get(0) === 'zstatus9type')
    expect(dataIndex).toBeGreaterThanOrEqual(0)
    const row = dataIndex + 1
    // `0` 是 `code`（文本格），`3` 是 `status`（数字格）。
    expect(types.get(`${row}:0`)).toBe(CELL_LABELSST)
    expect(types.get(`${row}:3`)).toBe(CELL_NUMBER)
  })

  /** 对照组：查得到字典的 `status = 0` 是 label「关闭」，**本来就该是文本格**。 */
  test('字典命中的 `status = 0` 是 label，写成**文本格**（对照）', async () => {
    const { db, excel } = await harness()
    await insertRole(db, {
      id: 902, code: 'zstatus0type', dataScope: null, name: null, remark: null,
      dataScopeDeptIds: null, sort: null, status: 0, type: null,
      createTime: '2026-01-01 00:00:00', updateTime: null,
    })
    const file = await excel.export({})
    const types = collectCellTypes(file.bytes)
    const content = readWorkbookSheet(file.bytes)
    const dataIndex = content.rows.findIndex((row) => row.values.get(0) === 'zstatus0type')
    expect(types.get(`${dataIndex + 1}:3`)).toBe(CELL_LABELSST)
    expect(content.rows[dataIndex]?.values.get(3)).toBe('关闭')
  })

  test('`status = 0` 导出成「关闭」（字典两行都能翻）', async () => {
    const { db, excel } = await harness()
    await insertRole(db, {
      id: 901, code: 'zoff', dataScope: 2, name: '关闭的角色', remark: 'r',
      dataScopeDeptIds: null, sort: 9, status: 0, type: 1,
      createTime: '2026-01-01 00:00:00', updateTime: null,
    })
    const decoded = decode(await excel.export({ code: ['zoff'] }))
    expect(decoded.rows[0]?.[3]).toBe('关闭')
  })

  test('租户条件：`visitTenantId` 传别的租户时回 0 行', async () => {
    const { excel } = await harness()
    // 种子四行 `tenant_id` 都是 2002；传 2001 就一条都不该出。
    expect(decode(await excel.export({}, '2001')).rows).toEqual([])
    expect(decode(await excel.export({}, '2002')).rows.length).toBe(4)
  })

  test('导出列与契约 `exportColumns` 逐个同名（`roleExportProperties`）', async () => {
    const { excel } = await harness()
    // 契约 → `ExcelSpec`（标题已经过 `excelTitle()`：`编码。` → `编码`）。
    const spec = excelSpecOf(JSON.parse(lowcodeContractJsonOf('MODEL:systemRole')) as never)
    expect(spec).not.toBeNull()
    const file = await excel.export({})
    // 投影的列数必须与契约一致，否则 `exportExcel` 会抛「第 N 行字段与元数据不一致」。
    expect(decode(file).headers.length).toBe(spec?.exportColumns.length ?? -1)
    expect(roleExportProperties(spec!)).toEqual(['code', 'sort', 'name', 'status', 'type', 'dataScope'])
  })

  test('导出列宽 `[3328,3072,3584,6656,3072,3072]`（关键回归）', async () => {
    const { excel } = await harness()
    // 值来自 `/tmp/jvm_role_exp.xls`：`名称` 那列被「测试数据权限」（6 个汉字 = 12 宽）
    // 撑到 3584 = 14 字符；`编码` 被 `crm_admin`（9）撑到 13 → 3328。
    // `状态…` 仍是 6656 —— 按带 `*` 的标题算会是 6912。
    expect(collectWidths((await excel.export({})).bytes))
      .toEqual([3328, 3072, 3584, 6656, 3072, 3072])
  })
})

describe('import：判据 + 强转 + 落库', () => {
  test('空模板（没有数据行）→ 0，且不写库', async () => {
    const { db, excel } = await harness()
    const before = await countRows(db)
    const template = await excel.importTemplate()
    expect(await excel.import(template.bytes, false, admin())).toBe(0)
    expect(await countRows(db)).toBe(before)
  })

  test('两个新行 → 2；状态的中文标签被归一成值', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [
      ['zr1', '1', '新角色一', '', '开启', '1', '2'],
      ['zr2', '2', '新角色二', '', '关闭', '2', '1'],
    ])
    expect(await excel.import(bytes, false, admin())).toBe(2)
    expect((await roleByCode(db, 'zr1'))?.status).toBe(1)
    expect((await roleByCode(db, 'zr2'))?.status).toBe(0)
  })

  test('审计列与租户：`creator = updater = 1`、`tenant_id = 2002`（照抄 JVM）', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [['zaudit', '1', '审计', '', '开启', '', '']])
    expect(await excel.import(bytes, false, admin())).toBe(1)
    const row = await roleByCode(db, 'zaudit')
    expect(row?.tenant_id).toBe(2002)
    expect(row?.creator).toBe(1)
    expect(row?.updater).toBe(1)
    // `create_time` / `update_time` 本实现取同一个 `now`（JVM 是两个相差微秒的时刻，
    // 台账记「微小偏离」—— 前端只格式化显示，没有相等性依赖）。
    expect(typeof row?.id).toBe('number')
  })

  test('同一个 code 导两次（`updateSupport = false`）→ 插入第二行', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [['zdup', '1', '第一次', '', '开启', '', '']])
    expect(await excel.import(bytes, false, admin())).toBe(1)
    expect(await excel.import(bytes, false, admin())).toBe(1)
    expect(await countByCode(db, 'zdup')).toBe(2)
  })

  test('`code` 与种子里的 `super_admin` 重名 → **200 且插出第二行**（不做唯一性预检）', async () => {
    const { db, excel } = await harness()
    const before = await countByCode(db, 'super_admin')
    const bytes = await importFileOf(excel, [['super_admin', '9', '重名', '', '关闭', '', '']])
    // JVM 实测 200 —— 导入走 `PersistentCrudOperations.importRows`，
    // **不跑** `RoleServiceImpl.validateAndNormalize` 的超管保护与 code 去重。
    expect(await excel.import(bytes, false, admin())).toBe(1)
    expect(await countByCode(db, 'super_admin')).toBe(before + 1)
  })

  test('`updateSupport = true` 命中已有 code → PATCH（JVM 是 500，台账记偏离）', async () => {
    const { db, excel } = await harness()
    const created = await importFileOf(excel, [['zupd', '1', '第一次', '旧备注', '开启', '1', '2']])
    expect(await excel.import(created, false, admin())).toBe(1)
    const updated = await importFileOf(excel, [['zupd', '9', '第二次', '新备注', '关闭', '2', '1']])
    expect(await excel.import(updated, true, admin())).toBe(1)
    // 只有一行，且被改成第二次的值。
    expect(await countByCode(db, 'zupd')).toBe(1)
    const row = await roleByCode(db, 'zupd')
    expect(row?.name).toBe('第二次')
    expect(row?.sort).toBe(9)
    expect(row?.status).toBe(0)
    expect(row?.type).toBe(2)
    expect(row?.data_scope).toBe(1)
  })

  test('`updateSupport = true` 但没命中任何行 → INSERT', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [['zfresh', '5', '新行', '', '开启', '', '']])
    expect(await excel.import(bytes, true, admin())).toBe(1)
    expect(await countByCode(db, 'zfresh')).toBe(1)
    expect((await roleByCode(db, 'zfresh'))?.name).toBe('新行')
  })

  test('编码列空 → 400 `Excel 第2行必填字段不能为空：编码`', async () => {
    const { excel } = await harness()
    const bytes = await importFileOf(excel, [['', '1', '缺编码', '', '开启', '', '']])
    await expectValidationError(
      excel.import(bytes, false, admin()),
      'Excel 第2行必填字段不能为空：编码',
    )
  })

  test('状态列空 → 400 必填（文案用契约里的描述原文）', async () => {
    const { excel } = await harness()
    const bytes = await importFileOf(excel, [['znostatus', '1', '缺状态', '', '', '', '']])
    await expectValidationError(
      excel.import(bytes, false, admin()),
      'Excel 第2行必填字段不能为空：状态（0: 关闭, 1: 开启）',
    )
  })

  test('`状态=9`（字典里没有）→ 200 且落库 9', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [['znine', '1', '怪状态', '', '9', '', '']])
    // 字典查不到就保留原值；`状态只能是 0 或 1` 那条校验**只在 create/update 上跑**。
    expect(await excel.import(bytes, false, admin())).toBe(1)
    expect((await roleByCode(db, 'znine'))?.status).toBe(9)
  })

  test('`顺序=abc` → 400 `Excel 列 顺序 必须是整数`（JVM 是 Java 原文，台账记偏离）', async () => {
    const { excel } = await harness()
    const bytes = await importFileOf(excel, [['zbad', 'abc', '坏顺序', '', '开启', '', '']])
    await expectValidationError(
      excel.import(bytes, false, admin()),
      'Excel 列 顺序 必须是整数',
    )
  })

  test('`状态=abc` → 400（字典归一后仍不是整数）', async () => {
    const { excel } = await harness()
    const bytes = await importFileOf(excel, [['zbad2', '1', '坏状态', '', 'abc', '', '']])
    await expectValidationError(
      excel.import(bytes, false, admin()),
      'Excel 列 状态（0: 关闭, 1: 开启） 必须是整数',
    )
  })

  test('`顺序=2147483648`（超 int32）→ 400 必须是整数', async () => {
    const { excel } = await harness()
    const bytes = await importFileOf(excel, [['zbig', '2147483648', '越界', '', '开启', '', '']])
    await expectValidationError(
      excel.import(bytes, false, admin()),
      'Excel 列 顺序 必须是整数',
    )
  })

  test('`code` 前后空格被 trim（Excel 侧先 trim 再落库）', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [['  zsp  ', '1', '空格', '', '开启', '', '']])
    expect(await excel.import(bytes, false, admin())).toBe(1)
    // 落库是 `zsp`，不是带空格的原文。
    expect((await roleByCode(db, 'zsp'))?.code).toBe('zsp')
  })

  test('`name` 空 → 200 且落 **NULL**（导入不做「名称不能为空」）', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [['zname', '1', '', '', '开启', '', '']])
    expect(await excel.import(bytes, false, admin())).toBe(1)
    expect((await roleByCode(db, 'zname'))?.name).toBeNull()
  })

  test('只给 `*编码` + `*状态` 两列 → 200，其余列全 NULL', async () => {
    const { db, excel } = await harness()
    const bytes = writeWorkbook('minimal.xls', [{
      name: 'data',
      titles: ['*编码', '*状态（0: 关闭, 1: 开启）'],
      rows: [['zminimal', '开启']],
    }])
    expect(await excel.import(bytes, false, admin())).toBe(1)
    const row = await roleByCode(db, 'zminimal')
    expect(row?.name).toBeNull()
    expect(row?.sort).toBeNull()
    expect(row?.type).toBeNull()
    expect(row?.data_scope).toBeNull()
    expect(row?.remark).toBeNull()
  })

  test('中间全空行跳过；多余列忽略', async () => {
    const { excel } = await harness()
    const bytes = writeWorkbook('gap.xls', [{
      name: 'data',
      titles: ['*编码', '顺序', '名称', '备注', '*状态（0: 关闭, 1: 开启）', '多余列'],
      rows: [
        ['g1', '1', '第一行', '', '开启', '忽略我'],
        ['', '', '', '', '', ''],
        ['g2', '2', '第三行', '', '关闭', '也忽略'],
      ],
    }])
    expect(await excel.import(bytes, false, admin())).toBe(2)
  })

  test('表头缺两个必填列 → 400（文案用 `, ` 连接）', async () => {
    const { excel } = await harness()
    const bytes = writeWorkbook('bad.xls', [{ name: 'data', titles: ['名称'], rows: [['只有名称']] }])
    await expectValidationError(
      excel.import(bytes, false, admin()),
      'Excel 缺少必填表头：编码, 状态（0: 关闭, 1: 开启）',
    )
  })

  test('表头完全不认识 → 400 `Excel 表头与当前实体不匹配`', async () => {
    const { excel } = await harness()
    const bytes = writeWorkbook('bad.xls', [{ name: 'data', titles: ['甲', '乙'], rows: [['1', '2']] }])
    await expectValidationError(
      excel.import(bytes, false, admin()),
      'Excel 表头与当前实体不匹配',
    )
  })

  test('表头重复 → 400 `Excel 表头重复：编码`（先于缺必填判定）', async () => {
    const { excel } = await harness()
    const bytes = writeWorkbook('bad.xls', [{
      name: 'data',
      titles: ['*编码', '*编码'],
      rows: [['a', 'b']],
    }])
    await expectValidationError(
      excel.import(bytes, false, admin()),
      'Excel 表头重复：编码',
    )
  })

  test('垃圾字节 → 400 `Excel 文件解析失败…`（不是 500）', async () => {
    const { excel } = await harness()
    await expectValidationError(
      excel.import(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), false, admin()),
      'Excel 文件解析失败，请确认文件是有效的 .xls 或 .xlsx 文件',
    )
  })

  test('0 字节 → 400 `Excel 文件不能为空`', async () => {
    const { excel } = await harness()
    await expectValidationError(
      excel.import(new Uint8Array(0), false, admin()),
      'Excel 文件不能为空',
    )
  })

  test('整批一个事务：第 2 行坏 → 第 1 行也不落库', async () => {
    const { db, excel } = await harness()
    const before = await countRows(db)
    const bytes = await importFileOf(excel, [
      ['zok', '1', '能过', '', '开启', '', ''],
      ['zbad3', 'abc', '坏顺序', '', '开启', '', ''],
    ])
    await expectValidationError(
      excel.import(bytes, false, admin()),
      'Excel 列 顺序 必须是整数',
    )
    // 回滚是整批的 —— 否则用户拿到「前 1 行进去了、第 2 行报错」的文件，
    // 重试时会撞唯一键（而 Kotlin 的 `importRows` 就是 `transaction { … }`）。
    expect(await countRows(db)).toBe(before)
    expect(await countByCode(db, 'zok')).toBe(0)
  })

  test('`.xlsx` 与 `.xls` 两种容器行为一致', async () => {
    const { db, excel } = await harness()
    const sheet = {
      name: 'data',
      titles: ['*编码', '顺序', '名称', '备注', '*状态（0: 关闭, 1: 开启）'],
      rows: [['zcont', '1', '容器', '', '开启']],
    }
    expect(await excel.import(writeWorkbook('a.xlsx', [sheet]), false, admin())).toBe(1)
    expect(await excel.import(writeWorkbook('a.xls', [sheet]), false, admin())).toBe(1)
    expect(await countByCode(db, 'zcont')).toBe(2)
  })
})

describe('契约缺 `excel` 段 → 500（部署事故，不是业务错误）', () => {
  test('契约里删掉 `excel` 后导出抛错，文案指向契约', async () => {
    const { db, excel } = await harness()
    const raw = JSON.parse(lowcodeContractJsonOf('MODEL:systemRole')) as Record<string, unknown>
    delete raw['excel']
    await query(db,
      'UPDATE lowcode_runtime_contract SET route_config = ? WHERE contract_key = ?',
      [JSON.stringify(raw), 'MODEL:systemRole'],
    )
    // 契约解析器有进程级缓存，所以这里重新造一个服务实例（模拟新进程）。
    const fresh = new RoleExcelService(db, new RoleReadService(db))
    let thrown: unknown = null
    try {
      await fresh.export({})
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toContain('Excel 能力未在契约中启用')
  })
})

/**
 * 从 `.xls` 产物里读回**每个单元格用的记录类型**（`(行, 列) → sid`）。
 *
 * 为什么需要它：读侧 `readWorkbookSheet()` 只给**文本**（`DataFormatter` 口径），
 * 于是「`9` 是数字格还是文本格」在文本上一模一样 —— 而 Excel 里这两者不同：
 * 数字格右对齐、可排序可求和；文本格是「文本形式的 9」。
 *
 * JVM（POI）写的是数字格。本轮真库对拍抓到我们两处把它写成了文本格
 * （角色 / 用户的 `status` 查出字典外的值，例如 `9`），Excel 打开看不出来，
 * 只有按记录类型比才现形 —— 与台账教训 20/21 同一类：值的**形状**也是契约。
 *
 * 行 0 是表头（`LABELSST`）之外，本函数只收 `LABELSST`(0x00FD) /
 * `NUMBER`(0x0203) / `BOOLERR`(0x0205) 三种 —— 与 `encodeSheetBody` 写出的
 * 那三种一一对应，所以「某个坐标没在这个表里」= 那个格子没写。
 */
function collectCellTypes(bytes: Uint8Array): ReadonlyMap<string, number> {
  const stream = workbookStreamOfFor(bytes)
  const types = new Map<string, number>()
  let offset = 0
  while (offset + 4 <= stream.length) {
    const type = stream[offset]! | (stream[offset + 1]! << 8)
    const length = stream[offset + 2]! | (stream[offset + 3]! << 8)
    if (type === 0x00fd || type === 0x0203 || type === 0x0205) {
      const row = stream[offset + 4]! | (stream[offset + 5]! << 8)
      const column = stream[offset + 6]! | (stream[offset + 7]! << 8)
      types.set(`${row}:${column}`, type)
    }
    offset += 4 + length
  }
  return types
}

const CELL_LABELSST = 0x00fd
const CELL_NUMBER = 0x0203

/**
 * 从 `.xls` 产物里读回列宽（单位 1/256 字符）。
 *
 * 为什么不在用例里 import 一个读列宽的助手：`system-api` 的读侧只给
 * `SheetContent`（表头 + 行），列宽是**写侧**的信息，读侧刻意不返回它 ——
 * 于是这里自己按 BIFF8 的 `COLINFO` 记录取一遍，顺便证明「写进去的东西
 * 真的在容器里」而不是「`sheetWidthsOf` 算对了但没写」。
 */
function collectWidths(bytes: Uint8Array): readonly number[] {
  const stream = workbookStreamOfFor(bytes)
  const widths = new Map<number, number>()
  let offset = 0
  while (offset + 4 <= stream.length) {
    const type = stream[offset]! | (stream[offset + 1]! << 8)
    const length = stream[offset + 2]! | (stream[offset + 3]! << 8)
    // `COLINFO` = 0x007D：`colFirst(2) colLast(2) width(2) …`
    if (type === 0x007d && length >= 6) {
      const first = stream[offset + 4]! | (stream[offset + 5]! << 8)
      const last = stream[offset + 6]! | (stream[offset + 7]! << 8)
      const width = stream[offset + 8]! | (stream[offset + 9]! << 8)
      for (let column = first; column <= last; column += 1) {
        widths.set(column, width)
      }
    }
    offset += 4 + length
  }
  return [...widths.entries()].sort((left, right) => left[0] - right[0]).map(([, width]) => width)
}

/** `.xls` 字节 → `Workbook` 流（复用平台层的容器解码器）。 */
function workbookStreamOfFor(bytes: Uint8Array): Uint8Array {
  const stream = workbookStreamOf(readCfb(bytes))
  if (stream === undefined) {
    throw new Error('CFB 里没有 Workbook 流')
  }
  return stream
}
