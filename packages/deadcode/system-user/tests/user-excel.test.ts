import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import { principal, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  IMPORT_OPTIONS_SHEET,
  isBusinessError,
  readCfb,
  readWorkbookSheet,
  readWorkbookSheets,
  workbookStreamOf,
  writeWorkbook,
  type ExcelFile,
  type SheetSpec,
} from '@zjarlin/system-api/backend'
import type { PasswordHasher } from '@zjarlin/system-auth/backend'
import {
  SYSTEM_USER_IMPORT_COLUMNS,
  UserExcelService,
  UserReadService,
  UserWriteService,
} from '../backend/index.ts'
import { insertLowcodeContract } from './support/lowcode.ts'
import { query } from './support/grm.ts'
import {
  openUserSqlite,
  seedUserDatabase,
  type UserDatabase,
} from './support/user.ts'

/**
 * `/system/user` 的 **Excel 三端点**：`export-excel` / `get-import-template` / `import`。
 *
 * ## 期望值从哪来
 *
 * 全部来自 `wt-jvm-user`（`:48095`，库 `wt_user_probe`）的真机实测，产物留在
 * `/tmp/jvm_user_exp.xls`（102400 字节，216 行数据）与 `/tmp/jvm_user_tpl.xls`
 * （72704 字节），用 `xlrd` 逐格解出来的形状记在 `user-excel.ts` 的文件头。
 *
 * ## 这一份与 `role-excel.test.ts` 的**结构差异**
 *
 * 用户是全仓第一个 `customImport = true` 的模型，所以：
 *
 * | | 角色 | 用户 |
 * | --- | --- | --- |
 * | 模板列来源 | 契约 `importColumns ∪ exportColumns` | 功能包的 13 列常量 |
 * | 导入 0 行 | `data: 0` | 业务码 `1002003004` |
 * | 表头不匹配 | `与当前实体不匹配` | `与当前导入模板不匹配` |
 * | 逐行校验 | 契约 `validateModelValues` | `UserServiceImpl` 的 14 步 |
 *
 * 夹具是 `support/user.ts`（8 行用户 + 4 部门 + 2 角色 + 字典 + 地区），
 * 与 `user-read.test.ts` / `user-write.test.ts` 同一份 —— 三条端点的行来源就是
 * `findExportRows` + `viewsOf`，共用夹具才能让「导出与 `/page` 同源」这条可断言。
 */

const opened: UserDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/**
 * 口令摘要的假实现：`hash` 是 `"hashed:" + 明文`。
 *
 * 用假的而不是 `Bun.password`：bcrypt 每次带新盐，断言「两次导入的密码不同」
 * 会变成断言随机性；这里要断言的是「**逐行**现算」，所以只要「同明文 → 同结果、
 * 且 `hash` 被调用了 n 次」两条判据。
 */
function fakeHasher(): PasswordHasher & { readonly calls: string[] } {
  const calls: string[] = []
  // `PasswordHasher` 只有 `hash` 一位（`matches` 属于旧接口，端口上是
  // `PasswordVerifier.verify`）—— 多写一位在 `exactOptionalPropertyTypes` 下是
  // 类型错误，而不是「多一个方便的方法」。
  return {
    calls,
    async hash(raw: string) {
      calls.push(raw)
      return `hashed:${raw}`
    },
  }
}

interface Harness {
  readonly db: Db
  readonly excel: UserExcelService
  readonly hasher: PasswordHasher & { readonly calls: string[] }
}

async function harness(): Promise<Harness> {
  const database = await openUserSqlite()
  opened.push(database)
  const { db } = database
  await seedUserDatabase(db)
  await insertLowcodeContract(db, 'MODEL:systemUser')
  const read = new UserReadService(db)
  const hasher = fakeHasher()
  const write = new UserWriteService(db, hasher, read)
  return { db, excel: new UserExcelService(db, read, write, hasher), hasher }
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
  /** 列宽（字符数，`BIFF8` 的 `/256`）。**没有** `colinfo` 的列不在表里。 */
  readonly widths: readonly number[]
}

function decode(file: ExcelFile): Decoded {
  const content = readWorkbookSheet(file.bytes)
  return decodedOf(content, collectWidths(file.bytes))
}

/** 一份 `SheetContent` → {@link Decoded}（按列下标升序取表头与每一格）。 */
function decodedOf(
  content: { readonly headers: ReadonlyMap<number, string>; readonly rows: readonly { readonly values: ReadonlyMap<number, string> }[] },
  widths: readonly number[] = [],
): Decoded {
  const headerIndexes = [...content.headers.keys()].sort((left, right) => left - right)
  const headers = headerIndexes.map((index) => content.headers.get(index) ?? '')
  const rows = content.rows.map((row) =>
    headerIndexes.map((index) => row.values.get(index) ?? ''))
  return { headers, rows, widths }
}

/** 抛错的断言：比文案与类型。 */
async function expectValidation(pending: Promise<unknown>, message: string): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  expect((thrown as Error | null)?.message).toBe(message)
}

/** 业务码的断言（HTTP 200 + `code`）。 */
async function expectBusiness(
  pending: Promise<unknown>,
  code: number,
  message: string,
): Promise<void> {
  let thrown: unknown = null
  try {
    await pending
  } catch (error) {
    thrown = error
  }
  // 业务码住在 `LegacyBusinessError.code` 上（不是 `businessCode` —— 那个名字只出现在
  // 跨包序列化后的载荷里，服务层抛的还是这个类）。
  if (!isBusinessError(thrown)) {
    throw new Error(`期望业务码 ${code}（${message}），实际抛的是 ${String(thrown)}`)
  }
  expect(thrown.code).toBe(code)
  expect(thrown.message).toBe(message)
}

/** 13 列表头（与 JVM 的模板逐字相同）。 */
const TEMPLATE_HEADERS = [
  '*账号', '*姓名', '*联系方式', '*性别', '*身份证号', '工号', '*入职日期',
  '*民族', '*籍贯', '详细地址', '*启用状态', '*所属部门', '*人员角色',
]

/** 一份导入文件：13 列、可指定表头与若干行。 */
function uploadOf(
  rows: readonly (readonly string[])[],
  headers: readonly string[] = TEMPLATE_HEADERS,
): Uint8Array {
  const spec: SheetSpec = { name: '用户列表', titles: headers, rows }
  return writeWorkbook('用户导入模板.xls', [spec])
}

/** 一行合法数据（`uprobe7` 的形状：已有账号 + 一个部门 + 一个角色）。 */
function rowOf(overrides: Partial<Record<number, string>> = {}): readonly string[] {
  const base = [
    'uprobe7', '姓名', '13911110001', '男', '110101199003041234', '',
    '2026-07-25', '汉', '洛阳', '', '开启', '研发部门', '普通角色',
  ]
  return base.map((value, index) => overrides[index] ?? value)
}

/** 列下标（可读性好过裸数字）。 */
const COL = {
  username: 0, realname: 1, mobile: 2, sex: 3, idCard: 4, workNo: 5,
  entryDate: 6, nation: 7, nativePlace: 8, detailAddress: 9,
  status: 10, dept: 11, role: 12,
} as const

describe('模板：13 列 + 示例行 + 隐藏的 _import_options', () => {
  test('表头是 13 个中文标题，必填 11 列带 `*`', async () => {
    const { excel } = await harness()
    const file = await excel.importTemplate()
    expect(file.fileName).toBe('用户导入模板.xls')
    expect(decode(file).headers).toEqual(TEMPLATE_HEADERS)
    // 列宽（1/256 字符）：**逐列**对齐 JVM 实测的 `colinfo_map`（`/tmp/jvm_user_tpl.xls`，
    // 用 `xlrd` 的 `sheet.colinfo_map` 取）。这一位只在「列宽真的是按
    // `max(表头, 示例值) + 2` 钳在 `[12, 40]` 算」时才对得上 —— 按带 `*` 的标题
    // 算会让每一列都宽 1 个字符。
    expect(decode(file).widths).toEqual([
      3072, 3072, 3328, 3072, 5120, 3072, 3072, 3072, 3072, 5888, 3072, 3072, 3072,
    ])
  })

  test('第 2 行是示例值（`SYSTEM_USER_IMPORT_COLUMNS` 的 example 逐格）', async () => {
    const { excel } = await harness()
    const decoded = decode(await excel.importTemplate())
    expect(decoded.rows[0]).toEqual([
      '123***', '张三', '12345678***', '男/女', '410***************', '***',
      '2026/7/25', '汉', '河南洛阳', '河南省洛阳市洛龙区xxx', '开启/关闭',
      '设备部', '[下拉选择]',
    ])
  });

  test('示例行之后不再写空行（与 JVM 的 1000 行空样式**有意偏离**）', async () => {
    const { excel } = await harness()
    // JVM 的模板 `nrows = 1001`（`lastDataRow = max(1000, rows.size)`）。TS 侧只写
    // 有内容的行 —— 那 1000 行空单元格是 POI 的下拉/样式载体，本实现不复刻样式
    // （见 `sheet.ts` 的 `SheetSpec` 注释），写了也只是 1000 个空格子。
    expect(decode(await excel.importTemplate()).rows.length).toBe(1)
  })

  test('`_import_options` 是隐藏表，3 列（启用状态 / 所属部门 / 人员角色）', async () => {
    const { excel } = await harness()
    const file = await excel.importTemplate()
    const sheets = readWorkbookSheets(file.bytes)
    // 两张表、第二张隐藏 —— 「默认不可见」是这一位的**全部**意义，写成可见表
    // 在人类用户眼里就是「模板多了一张莫名其妙的表」。
    expect(sheets.map((sheet) => [sheet.name, sheet.hidden])).toEqual([
      ['用户列表', false],
      [IMPORT_OPTIONS_SHEET, true],
    ])
    const columns = optionColumns(file.bytes)
    // 第 1 列 = `启用状态` 的字典（`common_status` 的 0/1，按 sort asc, id asc）。
    expect(columns[0]).toEqual(['开启', '关闭'])
    // 第 2 列 = 部门（`name ASC`）：夹具四个**不同**名字。`深圳总公司` 在夹具里
    // 有两行（100 是根、101 是它的孩子，名字相同），而下拉的列是**名字集合**
    // （`toIdsByName` 的 key），所以只出现一次 —— 重名在导入侧的含义是
    // 「这个部门名对应两个 id → 名称不唯一」，不是「下拉里出现两次」。
    expect(columns[1]).toEqual(['市场部门', '测试部门', '深圳总公司', '研发部门'])
    // 第 3 列 = 角色（`name ASC`）：`普通角色` < `超级管理员`（按 code point）。
    expect(columns[2]).toEqual(['普通角色', '超级管理员'])
  })

  test('`_import_options` 里**没有性别**：真库那一行 status = 0，被 `status = 1` 过滤掉', async () => {
    const { excel } = await harness()
    const columns = optionColumns((await excel.importTemplate()).bytes)
    // 三列而不是四列 —— 「四列字典/目录都该有下拉」的直觉在这一格是错的。
    expect(columns.length).toBe(3)
    expect(columns.flat().filter((value) => value === '男' || value === '女')).toEqual([])
  })
})

describe('导出：15 列，行来源是通用 page', () => {
  test('15 列标题（`用户状态` 与 `现住址` 与模板不同名），10 列带 `*`', async () => {
    const { excel } = await harness()
    const file = await excel.export({}, '2002')
    expect(file.fileName).toBe('用户数据.xls')
    expect(decode(file).headers).toEqual([
      '*账号', '*姓名', '*联系方式', '*性别', '*身份证号', '工号', '*入职日期',
      '*民族', '*籍贯', '现住址', '用户状态', '*所属部门', '*人员角色', '创建时间', '备注',
    ])
    // 夹具 7 行的列宽（`max(表头, 前 200 行) + 2` 钳 `[12, 40]`）。
    // 与 JVM 真库那 15 个数不同是**必然**的：列宽取决于内容，而夹具只有 7 行。
    // 这里钉的是「按不带 `*` 的标题算」这条判据：`*所属部门` 若按带 `*` 算会是 12
    // 字符（3072）—— 与「所属部门」的 4 字 + 最短 2 字内容 → 也是 3072，看不出差别；
    // 但 `*人员角色` 那一格的内容是「普通角色, 超级管理员」= 22 字符 → 5632。
    expect(decode(file).widths).toEqual([
      3072, 3072, 3328, 3072, 5120, 3072, 3072, 3072, 3072, 4608, 3072, 8192, 5632, 5376, 3072,
    ])
  })

  test('8 行全出（租户 2002 的 7 行 + 租户 2001 的 1 行被滤掉），`id DESC`', async () => {
    const { excel } = await harness()
    const decoded = decode(await excel.export({}, '2002'))
    // 夹具里 `othertenant` 的 tenant_id = 2001，所以导出只有 7 行。
    expect(decoded.rows.length).toBe(7)
    // `id DESC`（= `USER_ORDER_BY_ID_DESC`，与 `/page` 同一个排序）：
    // 2125210967978233856(wt10) > 2125191568940552192(multi02) > 2125190299664470016(zz910)
    // > 2125187632598831104(multi01) > 2125184658887626752(flat02) > 2125184657297985536(flat01) > 1(admin)
    expect(decoded.rows.map((row) => row[COL.username]))
      .toEqual(['wt10', 'multi02', 'zz910', 'multi01', 'flat02', 'flat01', 'admin'])
    // `othertenant`（tenant 2001）不在里面 —— 租户过滤在最外层。
    expect(decoded.rows.some((row) => row[COL.username] === 'othertenant')).toBe(false)
  })

  test('性别/状态用**库里的字典**（status = 1）：`sex = 1` 翻不成「男」', async () => {
    const { excel } = await harness()
    const decoded = decode(await excel.export({}, '2002'))
    const flat02 = decoded.rows.find((row) => row[COL.username] === 'flat02')
    // 夹具里 `system_user_sex` 那唯一一行的 status 是 0 → 查不到 label → 回原值。
    // 而 `/get` 的 `sex_dictText` 是「男」（静态目录 ∪ deleted = 0）—— 两处不同源。
    expect(flat02?.[COL.sex]).toBe('1')
    // `status = 1` → `common_status` 的 label「开启」（这一行真的在字典里）。
    expect(flat02?.[COL.status]).toBe('开启')
  })

  test('字典外的 `sex = zzz` 回原值（不是空单元格）', async () => {
    const { excel } = await harness()
    const decoded = decode(await excel.export({}, '2002'))
    expect(decoded.rows.find((row) => row[COL.username] === 'zz910')?.[COL.sex]).toBe('zzz')
  })

  /**
   * 回**原值**还要保住**格的类型**：`status` 是 `Int`，字典外时 JVM 写数字格。
   *
   * `projectRow` 里 `String(row.status)` 之后再 `?? status` 回的是字符串，于是
   * 字典外的 `status = 9` 写成 `LABELSST`（文本格）。JVM 的
   * `statusOptions[status.toString()]?.label ?: status` 回的是**原始 `Int`**。
   *
   * 真库对拍：`/system/user/export-excel` 216 行里 1 行因此不同
   * （探针 `zprobe_status9`，第 10 列 JVM `NUMERIC:9`、TS `STRING:9`）。Excel
   * 打开看不出来，但数字列变文本列会破坏排序/求和/「导出再导入」。
   */
  test('字典外的 `status = 9` 回退后仍是**数字格**（不是文本格）', async () => {
    const { db, excel } = await harness()
    await query(db, "UPDATE system_users SET status = 9 WHERE username = 'zz910'")
    const file = await excel.export({}, '2002')
    const types = collectCellTypes(file.bytes)
    const content = readWorkbookSheet(file.bytes)
    const dataIndex = content.rows.findIndex((row) => row.values.get(COL.username) === 'zz910')
    expect(dataIndex).toBeGreaterThanOrEqual(0)
    // 文件行号 = `content.rows` 下标 + 1（表头是第 0 行）。
    expect(types.get(`${dataIndex + 1}:${COL.status}`)).toBe(CELL_NUMBER)
    // 文本列在同一行仍是文本格 —— 防止「整行都被写成数字格」也能过。
    expect(types.get(`${dataIndex + 1}:${COL.username}`)).toBe(CELL_LABELSST)
  })

  /** 对照组：字典命中的 `status = 1` 是 label「开启」，**本来就该是文本格**。 */
  test('字典命中的 `status = 1` 是 label，写成**文本格**（对照）', async () => {
    const { excel } = await harness()
    const file = await excel.export({}, '2002')
    const types = collectCellTypes(file.bytes)
    const content = readWorkbookSheet(file.bytes)
    const dataIndex = content.rows.findIndex((row) => row.values.get(COL.username) === 'admin')
    expect(content.rows[dataIndex]?.values.get(COL.status)).toBe('开启')
    expect(types.get(`${dataIndex + 1}:${COL.status}`)).toBe(CELL_LABELSST)
  })

  test('现住址 = `currentArea.name` + `detailAddress` 用**空串**相连', async () => {
    const { excel } = await harness()
    const decoded = decode(await excel.export({}, '2002'))
    const flat02 = decoded.rows.find((row) => row[COL.username] === 'flat02')
    // 夹具 `system_area.id = 1` 的 name 是「中国」，库里 `flat02.detail_address` 是
    // 「深圳市南山区」→ 直接拼接（**不是** `", "`）。
    expect(flat02?.[COL.detailAddress]).toBe('中国深圳市南山区')
    // `flat01` 的 `current_area_id = 99999` 是悬挂 id → 只有 detailAddress（也是 NULL）。
    expect(decoded.rows.find((row) => row[COL.username] === 'flat01')?.[COL.detailAddress])
      .toBe('')
  })

  test('所属部门 / 人员角色用 `", "` 连接，名字为 NULL 的跳过', async () => {
    const { excel } = await harness()
    const decoded = decode(await excel.export({}, '2002'))
    const multi01 = decoded.rows.find((row) => row[COL.username] === 'multi01')
    // 夹具：部门 101/105/103（名字都非空）、角色 1/2。
    // 边表顺序是 101,105,103 —— 导出走的是 `viewsOf` 的 `IN` 返回序（不排序），
    // 而 101 的名字是「深圳总公司」（夹具照真库的部门树，100 才是根）。
    expect((multi01?.[COL.dept] ?? '').split(', ').sort())
      .toEqual(['深圳总公司', '测试部门', '研发部门'].sort())
    expect((multi01?.[COL.role] ?? '').split(', ').sort())
      .toEqual(['普通角色', '超级管理员'].sort())
  })

  test('`_import_options` 只有 2 列（部门 + 角色），`用户状态` 匹配不上模板的 `启用状态`', async () => {
    const { excel } = await harness()
    const file = await excel.export({}, '2002')
    // 这一格是 `withTemplateOptions()` 按 `normalizedTitle` 匹配的直接结果：
    // `*所属部门` / `*人员角色` 匹配得上模板列（带 options），`用户状态` 匹配不上
    // `启用状态` → 导出这一列没有下拉。
    expect(sheetNamed(file.bytes, IMPORT_OPTIONS_SHEET).hidden).toBe(true)
    const columns = optionColumns(file.bytes)
    // **2 列**（部门、角色）—— 模板是 3 列（多了 `启用状态`）。差的就是
    // `用户状态` ↔ `启用状态` 这一对标题对不上。
    expect(columns.length).toBe(2)
    expect(columns[0]).toEqual(['市场部门', '测试部门', '深圳总公司', '研发部门'])
    expect(columns[1]).toEqual(['普通角色', '超级管理员'])
  })

  test('条件走契约 `queryFields`：`sex=1` 命中 1 行（EQ）', async () => {
    const { excel } = await harness()
    expect(decode(await excel.export({ sex: ['1'] }, '2002')).rows.map((row) => row[COL.username]))
      .toEqual(['flat02'])
    // `username` 是 LIKE：`?username=flat` 命中 flat01/flat02。
    expect(decode(await excel.export({ username: ['flat'] }, '2002')).rows.length).toBe(2)
    // `deptId` 不在契约里 → 忽略（回全表，不是过滤后）。
    expect(decode(await excel.export({ deptId: ['101'] }, '2002')).rows.length).toBe(7)
  })
})

describe('导入：11 个标量 + 两组边 + `data` 的公式', () => {
  test('全新账号：`data = 1 + 0 + 0 + |depts| + |roles|`，落库补 userType = 2', async () => {
    const { db, excel } = await harness()
    // `data = 3`（1 个部门 + 1 个角色）—— 与 JVM 在「边为空 + 新行」时同一公式。
    expect(await excel.import(uploadOf([rowOf({ [COL.username]: 'newuser1' })]), false, admin()))
      .toBe(3)
    const rows = await selectUserRows(db, 'newuser1')
    expect(rows.length).toBe(1)
    // JVM 上这一格是 500 `null value in column "user_type"`（文件头第五节偏离 1）。
    expect(Number(rows[0]?.['user_type'])).toBe(2)
    expect(String(rows[0]?.['password'])).toBe('hashed:123456')
    expect(String(rows[0]?.['tenant_id'])).toBe('2002')
  })

  test('已有账号 + updateSupport=true：11 个标量全覆盖，`password`/`creator`/`updater` 不动', async () => {
    const { db, excel } = await harness()
    await query(db,
      "UPDATE system_users SET password = 'OLD', creator = 7, updater = 9, nickname = 'N', email = 'e@t.c' WHERE username = 'flat02'")
    // 已有边：flat02 挂 101 部门 + 1 角色 → `data = 1 + 1 + 1 + 1 + 1 = 5`。
    expect(await excel.import(
      uploadOf([rowOf({ [COL.username]: 'flat02', [COL.realname]: '新名' })]),
      true,
      admin(),
    )).toBe(5)
    const [row] = await selectUserRows(db, 'flat02')
    expect(String(row?.['realname'])).toBe('新名')
    // 这三列**不进草稿**（Kotlin `SystemUser(row) { … }` 没写它们）→ 原值保留。
    expect(String(row?.['password'])).toBe('OLD')
    expect(String(row?.['creator'])).toBe('7')
    expect(String(row?.['updater'])).toBe('9')
    expect(String(row?.['nickname'])).toBe('N')
    expect(String(row?.['email'])).toBe('e@t.c')
  })

  test('`data` 的公式：10 组实测（VIOLENTLY_REPLACE = 全删 + 全插）', async () => {
    const { db, excel } = await harness()
    // 用 103/104/105 三个部门：夹具里 **101 与 100 同名**（都是「深圳总公司」，
    // 照真库的部门树），而「名称不唯一」是导入侧的硬错误 —— 拿 101 当目标会先炸。
    const cases: readonly (readonly [readonly number[], readonly number[], readonly number[], readonly number[], number])[] = [
      // [现有 dept, 现有 role, 目标 dept, 目标 role, 期望 data]
      [[], [], [103], [1], 3],
      [[103], [1], [103], [1], 5],
      [[103], [1], [103, 104], [1], 6],
      [[103], [1], [103], [1, 2], 6],
      [[103], [1], [103], [2], 5],
      [[103, 104], [1], [103, 104], [1, 2], 8],
      [[103, 104], [1, 2], [103, 104], [2], 8],
      [[103, 104], [1, 2], [103, 104], [1], 8],
      [[103, 104], [2], [105, 103, 104], [2], 8],
      [[105, 103, 104], [2], [105, 103, 104], [2], 9],
    ]
    const deptName: Record<number, string> = { 103: '研发部门', 104: '市场部门', 105: '测试部门' }
    const roleName: Record<number, string> = { 1: '超级管理员', 2: '普通角色' }
    for (const [depts, roles, targetDepts, targetRoles, expected] of cases) {
      await query(db, "DELETE FROM system_user_dept WHERE user_id = 2125184658887626752")
      await query(db, "DELETE FROM system_user_role WHERE user_id = 2125184658887626752")
      for (const dept of depts) {
        await query(db, 'INSERT INTO system_user_dept (user_id, dept_id) VALUES (?, ?)',
          [2125184658887626752, dept])
      }
      for (const role of roles) {
        await query(db, 'INSERT INTO system_user_role (user_id, role_id) VALUES (?, ?)',
          [2125184658887626752, role])
      }
      const data = await excel.import(uploadOf([rowOf({
        [COL.username]: 'flat02',
        [COL.dept]: targetDepts.map((id) => deptName[id]).join(','),
        [COL.role]: targetRoles.map((id) => roleName[id]).join(','),
      })]), true, admin())
      const label = `现有 ${JSON.stringify(depts)}/${JSON.stringify(roles)}`
        + ` → 目标 ${JSON.stringify(targetDepts)}/${JSON.stringify(targetRoles)}`
      expect(`${data} @ ${label}`).toBe(`${expected} @ ${label}`)
    }
  })

  test('`工号` / `详细地址` 留空 → 落 NULL（显式清空，不是「不动」）', async () => {
    const { db, excel } = await harness()
    await query(db,
      "UPDATE system_users SET work_no = 'W1', detail_address = 'ABC' WHERE username = 'flat02'")
    await excel.import(uploadOf([rowOf({
      [COL.username]: 'flat02', [COL.workNo]: '', [COL.detailAddress]: '',
    })]), true, admin())
    const [row] = await selectUserRows(db, 'flat02')
    expect(row?.['work_no']).toBeNull()
    expect(row?.['detail_address']).toBeNull()
  })

  test('`updateSupport=false` + 账号已存在 → 业务码 1002003000', async () => {
    const { excel } = await harness()
    await expectBusiness(
      excel.import(uploadOf([rowOf({ [COL.username]: 'flat02' })]), false, admin()),
      1002003000,
      '用户账号已经存在',
    )
  })

  test('0 数据行 → 业务码 1002003004（不是 `data: 0`）', async () => {
    const { excel } = await harness()
    await expectBusiness(
      excel.import(uploadOf([]), false, admin()),
      1002003004,
      '导入用户数据不能为空！',
    )
  })

  test('表头全不认识 → `Excel 表头与当前导入模板不匹配`（**导入**二字，与角色不同）', async () => {
    const { excel } = await harness()
    await expectValidation(
      excel.import(uploadOf([['x', 'y']], ['甲', '乙']), false, admin()),
      'Excel 表头与当前导入模板不匹配',
    )
  })

  test('表头重复 → `Excel 表头重复：账号`（先去 `*`）', async () => {
    const { excel } = await harness()
    await expectValidation(
      excel.import(uploadOf([], ['*账号', '*账号', ...TEMPLATE_HEADERS.slice(1)]), false, admin()),
      'Excel 表头重复：账号',
    )
  })

  test('缺必填表头 → `Excel 缺少必填表头：…`（顺序 = 模板列序）', async () => {
    const { excel } = await harness()
    await expectValidation(
      excel.import(uploadOf([], ['*账号', '*姓名']), false, admin()),
      'Excel 缺少必填表头：联系方式, 性别, 身份证号, 入职日期, 民族, 籍贯, 启用状态, 所属部门, 人员角色',
    )
  })

  test('行里缺姓名 → `Excel 第2行必填字段不能为空：姓名`（**Excel 后有空格**）', async () => {
    const { excel } = await harness()
    await expectValidation(
      excel.import(uploadOf([rowOf({ [COL.realname]: '' })]), false, admin()),
      'Excel 第2行必填字段不能为空：姓名',
    )
  })

  test('`入职日期` 坏掉 → `Excel第2行：入职日期 格式错误`（**Excel 后无空格**）', async () => {
    const { excel } = await harness()
    // 同一份错误在平台层（必填 / 表头）与业务层（逐行解析）是两句不同的话，
    // 空格位置也不同 —— 前端有按文案做的提示分支。
    for (const bad of ['2026-7-5', '2026-02-30', '2026/13/1', '2026/2/0', '26/1/1', '2026/1/1/1']) {
      await expectValidation(
        excel.import(uploadOf([rowOf({ [COL.entryDate]: bad })]), false, admin()),
        'Excel第2行：入职日期 格式错误',
      )
    }
  })

  test('`入职日期` 的两种合法写法 + `yyyy/M/d` 的 SMART 钳位', async () => {
    const { db, excel } = await harness()
    await excel.import(uploadOf([rowOf({ [COL.entryDate]: '2026/2/30' })]), true, admin())
    // `/` 那条是 SMART 解析：2026-02-30 钳到 2026-02-28（**不是** 400）。
    expect(String((await selectUserRows(db, 'uprobe7'))[0]?.['entry_date'])).toBe('2026-02-28')
    await excel.import(uploadOf([rowOf({ [COL.entryDate]: '2021-05-06' })]), true, admin())
    expect(String((await selectUserRows(db, 'uprobe7'))[0]?.['entry_date'])).toBe('2021-05-06')
  })

  test('`启用状态=2` → 只能 0/1；`启用状态=zzz` → 必须是有效字典值（两句三层）', async () => {
    const { excel } = await harness()
    await expectValidation(
      excel.import(uploadOf([rowOf({ [COL.status]: '2' })]), false, admin()),
      'Excel第2行：启用状态只能填写 0 或 1',
    )
    await expectValidation(
      excel.import(uploadOf([rowOf({ [COL.status]: 'zzz' })]), false, admin()),
      'Excel第2行：启用状态 必须是有效字典值',
    )
  })

  test('`所属部门` / `人员角色` 名字不存在或重名 → `不存在或名称不唯一`', async () => {
    const { excel } = await harness()
    await expectValidation(
      excel.import(uploadOf([rowOf({ [COL.dept]: '不存在' })]), false, admin()),
      'Excel第2行：所属部门 不存在或名称不唯一：不存在',
    )
    await expectValidation(
      excel.import(uploadOf([rowOf({ [COL.role]: '不存在' })]), false, admin()),
      'Excel第2行：人员角色 不存在或名称不唯一：不存在',
    )
  })

  test('关联列全是分隔符 → `<title>不能为空`', async () => {
    const { excel } = await harness()
    await expectValidation(
      excel.import(uploadOf([rowOf({ [COL.dept]: ' , ，' })]), false, admin()),
      'Excel第2行：所属部门不能为空',
    )
  })

  test('多个部门/角色用 `,` 或 `，` 切分（全角半角都行）', async () => {
    const { db, excel } = await harness()
    await excel.import(uploadOf([rowOf({
      [COL.dept]: '研发部门，测试部门',
      [COL.role]: '普通角色,超级管理员',
    })]), true, admin())
    // 按**用户名**取边（不是写死主键）：`rowOf()` 的账号是 `uprobe7`，它不在夹具里，
    // 于是这一行走的是 INSERT 分支、主键是 `legacyIdGenerator.next()` 现生成的。
    // 两条计数而不是 `FROM system_user_dept, system_user_role` 的笛卡尔积：
    // 那会得到 2×2 = 4，而 4 恰好也是「一条 dept + 一条 role」的和 —— 判据失效。
    const deptEdges = await query<{ name: unknown }>(db,
      `SELECT d.name AS name FROM system_user_dept e
         JOIN system_users u ON u.id = e.user_id
         JOIN system_dept d ON d.id = e.dept_id
        WHERE u.username = 'uprobe7' ORDER BY d.name`)
    const roleEdges = await query<{ name: unknown }>(db,
      `SELECT r.name AS name FROM system_user_role e
         JOIN system_users u ON u.id = e.user_id
         JOIN system_role r ON r.id = e.role_id
        WHERE u.username = 'uprobe7' ORDER BY r.name`)
    // 全角 `，` 与半角 `,` 都真的切开了 —— 两个名字各一条边，不是「一整串当一个名字」。
    expect(deptEdges.rows.map((row) => String(row['name']))).toEqual(['测试部门', '研发部门'])
    expect(roleEdges.rows.map((row) => String(row['name']))).toEqual(['普通角色', '超级管理员'])
  })

  test('账号重复两行 → `Excel 中用户账号重复：X`（平台 400，不是业务码）', async () => {
    const { excel } = await harness()
    await expectValidation(
      excel.import(uploadOf([rowOf(), rowOf()]), false, admin()),
      'Excel 中用户账号重复：uprobe7',
    )
  })

  test('`validateForSave` 与 create/update 同一套：手机号已存在 → 1002003001', async () => {
    const { excel } = await harness()
    await expectBusiness(
      excel.import(uploadOf([rowOf({
        [COL.username]: 'newuser2', [COL.mobile]: '13900002222',
      })]), false, admin()),
      1002003001,
      '手机号已经存在',
    )
  })

  test('姓名超 30 → `真实姓名长度不能超过30个字符`', async () => {
    const { excel } = await harness()
    await expectValidation(
      excel.import(uploadOf([rowOf({ [COL.realname]: '名'.repeat(31) })]), false, admin()),
      '真实姓名长度不能超过30个字符',
    )
  })

  test('初始密码配置缺失 → 业务码 1002003009', async () => {
    const { db, excel } = await harness()
    await query(db, "DELETE FROM infra_config WHERE config_key = 'system.user.init-password'")
    await expectBusiness(
      excel.import(uploadOf([rowOf({ [COL.username]: 'newuser3' })]), false, admin()),
      1002003009,
      '初始密码不能为空',
    )
  })

  test('逐行现算密码摘要：两行新账号 → `hash` 被调 2 次', async () => {
    const { hasher, excel } = await harness()
    await excel.import(uploadOf([
      rowOf({ [COL.username]: 'newuser4' }),
      rowOf({ [COL.username]: 'newuser5' }),
    ]), false, admin())
    // Kotlin 的 `withPreparedPassword` 每行都调一次 `hash()`（bcrypt 每次带新盐）。
    // 复用同一份摘要会让整批导入的用户同密码同盐 —— 那是一次静默加盐退化。
    expect(hasher.calls).toEqual(['123456', '123456'])
  })

  test('整批一个事务：第 2 行失败时第 1 行不落库', async () => {
    const { db, excel } = await harness()
    await expectValidation(
      excel.import(uploadOf([
        rowOf({ [COL.username]: 'newuser6' }),
        rowOf({ [COL.username]: 'newuser7', [COL.entryDate]: 'xxx' }),
      ]), false, admin()),
      // 第 1 条数据行是 Excel 第 2 行（第 1 行是表头）→ 第 2 条是第 3 行。
      'Excel第3行：入职日期 格式错误',
    )
    expect((await selectUserRows(db, 'newuser6')).length).toBe(0)
  })
})

/**
 * 按工作表名解一份工作簿（`readWorkbookSheet` 只读**第一张**，而
 * `_import_options` 是隐藏的第二张）。
 *
 * 两个判据在这里一起拿：内容（表头 + 行）与**隐藏位** —— 后者是「这张表
 * 不该让人看见」的唯一证据，读的时候必须一起断言，否则「写成了可见表」
 * 也会绿。
 */
function sheetNamed(bytes: Uint8Array, name: string): Decoded & { readonly hidden: boolean } {
  const sheets = readWorkbookSheets(bytes)
  const found = sheets.find((sheet) => sheet.name === name)
  if (found === undefined) {
    throw new Error(`工作簿里没有工作表 ${name}（有 ${sheets.map((sheet) => sheet.name).join(', ')}）`)
  }
  return { ...decodedOf(found.content), hidden: found.hidden }
}

/**
 * `_import_options` 的**按列**读法。
 *
 * 那张表**没有表头行**（选项从第 1 行写起，见平台层 `writeSheetWorkbook`），
 * 而 `SheetContent` 的口径是「第 0 行是表头」—— 于是平台读侧会把第一条选项
 * 当成表头。这里把「表头 + 行」重新折回一张表再竖切，得到每列的完整值序列。
 */
function optionColumns(bytes: Uint8Array): readonly (readonly string[])[] {
  const sheet = sheetNamed(bytes, IMPORT_OPTIONS_SHEET)
  const columns = new Map<number, string[]>()
  const push = (index: number, value: string): void => {
    const bucket = columns.get(index) ?? []
    bucket.push(value)
    columns.set(index, bucket)
  }
  sheet.headers.forEach((value, index) => {
    if (value !== '') {
      push(index, value)
    }
  })
  const content = readWorkbookSheets(bytes).find((item) => item.name === IMPORT_OPTIONS_SHEET)
  for (const row of content?.content.rows ?? []) {
    row.values.forEach((value, index) => {
      if (value !== '') {
        push(index, value)
      }
    })
  }
  return [...columns.entries()].sort((left, right) => left[0] - right[0]).map(([, values]) => values)
}

/** 只取内容（隐藏位另有用例专门断言）。 */
function decodeSheetNamed(bytes: Uint8Array, name: string): Decoded {
  const { hidden: _hidden, ...decoded } = sheetNamed(bytes, name)
  return decoded
}

/**
 * 从 `.xls` 产物里读回**每个单元格用的记录类型**（`文件行号:列 → sid`）。
 *
 * `readWorkbookSheet()` 只给文本，看不出「`9` 是数字格还是文本格」。本轮真库
 * 对拍抓到我们把字典外的 `status` / `sex` 写成了文本格（JVM 写数字格）——
 * 与 `role-excel.test.ts` 里同一份助手，抄一份而不是跨包共享（本仓既有约定）。
 *
 * 行号是**文件行号**（表头占第 0 行），而 `SheetContent.rows` 不含表头 —— 差 1。
 */
function collectCellTypes(bytes: Uint8Array): ReadonlyMap<string, number> {
  const stream = workbookStreamOf(readCfb(bytes))
  if (stream === undefined) {
    throw new Error('CFB 里没有 Workbook 流')
  }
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
 * 与 `role-excel.test.ts` 同一手法（那份的注释解释了为什么不在平台层露它：
 * 列宽是**写侧**的信息，读侧刻意不返回）。这里抄一份而不是跨包 import ——
 * 测试助手不跨包共享是本仓的既有约定（`user-read.test.ts` 与
 * `user-write.test.ts` 也各自持有自己的夹具断言工具）。
 */
function collectWidths(bytes: Uint8Array): readonly number[] {
  const stream = workbookStreamOf(readCfb(bytes))
  if (stream === undefined) {
    throw new Error('CFB 里没有 Workbook 流')
  }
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

/** 一行 `system_users`（按 `username` 取，只挑断言要用的列）。 */
async function selectUserRows(
  db: Db,
  username: string,
): Promise<readonly Record<string, unknown>[]> {
  const result = await query<Record<string, unknown>>(db,
    'SELECT id, username, realname, status, user_type, tenant_id, password, creator, updater,'
    + ' nickname, email, work_no, detail_address, entry_date FROM system_users WHERE username = ?',
    [username])
  return result.rows
}
