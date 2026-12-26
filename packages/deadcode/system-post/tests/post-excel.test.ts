import { afterEach, describe, expect, test } from 'bun:test'
import type { Db } from '@zjarlin/tgm-ext/backend'
import {
  ExcelValidationError,
  readWorkbookSheet,
  type ExcelFile,
} from '@zjarlin/system-api/backend'
import { PostExcelService, PostReadService, PostWriteService } from '../backend/index.ts'
import {
  insertPostContract,
  insertPost,
  lowcodeContractJsonOf,
  openPostSqlite,
  postRow,
  seedPostDatabase,
} from './support/database.ts'
import type { PostDatabase } from './support/database.ts'

/**
 * `/system/post` 的 **Excel 三端点**：`export-excel` / `get-import-template` / `import`。
 *
 * ## 期望值从哪来
 *
 * 全部来自 `wt-jvm-foundation`（`:48096`，库 `wt_foundation_probe`）的真机实测，
 * 产物留在 `/tmp/b3.bin`（导出 47616 字节）与 `/tmp/b4.bin`（模板 49664 字节），
 * 用 `xlrd` 解出来的形状逐条记在 `service/post-excel.ts` 与
 * `system-api/backend/excel/operations.ts` 的文件头里。
 *
 * 关键的几条（都是反直觉的）：
 *
 * | 断言 | JVM 实测 |
 * | --- | --- |
 * | 导出 4 列（`remark` 不在） | `customExport = true` → `PostExcelExportImpl` 只给四列 |
 * | 模板 5 列（含 `remark`） | 模板列只取 `importColumns`（那 5 列就是 importColumns） |
 * | 导出的状态是**中文标签** | `statusOptions[status]?.label` |
 * | 空模板导入回 `0` | `data: 0`，不写库 |
 * | 同一个 `code` 导两次 → 两行 | `INSERT_ONLY`，不做 code 唯一性预检 |
 * | 表头只有「名称」→ 缺必填表头 | 判据顺序：重复 → 不匹配 → 缺必填 → 逐行 |
 * | `状态=99` → 200 且落库 | 字典查不到就保留原值，整数列能塞 99 |
 *
 * ## 与 JVM 的三处**有意偏离**（见 `post-write.ts` 的 `importRows` 注释）
 *
 * 1. `updateSupport=true`：JVM 500（`SaveException$NeitherIdNorKey`，Jimmer 缺 `@Key`），
 *    这里按意图实现「按 code 命中就 PATCH」。
 * 2. 数值强转的 400 文案是中文（JVM 是 `For input string: "abc"` 的 Java 原文）。
 * 3. 表头样式 / 批注 / 下拉 / 冻结 / 筛选不复刻（纯视觉，不进契约）。
 *
 * 分工：本文件证明**语义**，宿主 `backend-ts/tests/contracts/post.test.ts` 证明
 * **协议**（两个响应头、裸字节、401/400 的次序）。
 */

const opened: PostDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

interface Harness {
  readonly db: Db
  readonly excel: PostExcelService
}

async function harness(): Promise<Harness> {
  const database = await openPostSqlite()
  opened.push(database)
  const { db } = database
  await seedPostDatabase(db)
  await insertPostContract(db)
  const read = new PostReadService(db)
  const write = new PostWriteService(db)
  return { db, excel: new PostExcelService(db, read, write) }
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
  const rows = content.rows.map((row) => {
    // 按表头的列序展开；缺的列给空串（与「单元格为空」同义）。
    return headerIndexes.map((index) => row.values.get(index) ?? '')
  })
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

describe('get-import-template：五列模板（= importColumns）', () => {
  test('文件名、工作表名、表头逐字对齐契约；必填列带 `*` 前缀', async () => {
    const { excel } = await harness()
    const file = await excel.importTemplate()
    // `Post导入模板.xls`：契约 `templateFileName`，后缀是 `.xls`，
    // 于是容器必须是 BIFF8（OLE2），不是 ZIP。
    expect(file.fileName).toBe('Post导入模板.xls')
    expect(file.bytes.slice(0, 8)).toEqual(
      new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    )
    const decoded = decode(file)
    // 五列：`编码` `名称` `顺序` `备注` `状态…`。`remark` 只在 importColumns 里
    // （exportColumns 是 4 列、不含它），而模板列**只取** importColumns，
    // 所以 `备注` 在模板里出现、在导出里不出现 —— 与 JVM `/tmp/b4.bin` 的 ncols = 5 一致。
    expect(decoded.headers).toEqual([
      '*编码',
      '名称',
      '顺序',
      '备注',
      '*状态（0: 关闭, 1: 开启）',
    ])
    // 模板**没有数据行**（`rows = emptyList()`）。
    expect(decoded.rows).toEqual([])
  })

  test('工作表名取 `templateSheetName`（岗位是 `data`）', async () => {
    const { excel } = await harness()
    const file = await excel.importTemplate()
    const content = readWorkbookSheet(file.bytes)
    expect(content.headers.size).toBeGreaterThan(0)
    // `readWorkbookSheet` 只读第一张表；岗位模板只有一张，名字在契约里是 `data`。
    // 断言名字要靠容器层（`.xls` 的 BOUNDSHEET / `.xlsx` 的 workbook.xml），
    // 这里用「能读出来 + 列表名」间接证明。
    const contract = JSON.parse(lowcodeContractJsonOf('MODEL:post')) as {
      excel: { templateSheetName: string }
    }
    expect(contract.excel.templateSheetName).toBe('data')
  })
})

describe('export-excel：四列数据（customExport 的投影）', () => {
  test('文件名 `post.xls`；表头四列（没有 `备注`），必填列同样带 `*`', async () => {
    const { excel } = await harness()
    const file = await excel.export({})
    expect(file.fileName).toBe('post.xls')
    const decoded = decode(file)
    // 导出列 = 契约 `exportColumns`（4 列），与模板（5 列）不同。
    // 这是 `customExport = true` + `PostExcelExportImpl.toPostExportRow` 的联合结果。
    //
    // **`*` 前缀在导出里也在**：JVM `/tmp/b3.bin` 的第一行就是
    // `['*编码', '名称', '顺序', '*状态（0: 关闭, 1: 开启）']` ——
    // `required` 标记来自列定义本身，与「这份文件是模板还是导出」无关
    // （`toPostExportRow` 只决定**行**，表头两侧共用同一份 `ExcelColumnSpec`）。
    expect(decoded.headers).toEqual([
      '*编码',
      '名称',
      '顺序',
      '*状态（0: 关闭, 1: 开启）',
    ])
  })

  test('四行种子全出；状态是**字典标签**不是值', async () => {
    const { excel } = await harness()
    const decoded = decode(await excel.export({}))
    // `page(1, -1, {})` 的顺序是 `id DESC`（`POST_ORDERS`），于是 7,5,4,2
    // → `test / HR / user / se`。与 JVM `/tmp/b3.bin` 的 4 行**同序**（同一个排序）。
    expect(decoded.rows.map((row) => row[0])).toEqual(['test', 'HR', 'user', 'se'])
    // 状态列：全部是「关闭」（种子里 status 都是 0）。
    expect(decoded.rows.every((row) => row[3] === '关闭')).toBe(true)
  })

  test('条件透传：`?code=e` 出三行（与 `page` 同一条查询路径）', async () => {
    const { excel } = await harness()
    const decoded = decode(await excel.export({ code: ['e'] }))
    // 种子里 `code` 含 `e` 的是 `se` / `user` / `test`（LIKE 任意位置包含，
    // 与 `read.test.ts` 的同一条断言同源）；`HR` 没有 `e`。
    expect(decoded.rows.map((row) => row[0])).toEqual(['test', 'user', 'se'])
  })

  test('字典查不到时的状态回**原值**（不是空单元格）', async () => {
    const { db, excel } = await harness()
    // 插一行 status = 99：字典里没有这一项。
    await insertPost(db, {
      id: 99,
      createTime: '2021-01-05 17:03:48',
      updateTime: null,
      updater: null,
      creator: null,
      code: 'odd',
      name: '奇怪状态',
      sort: null,
      remark: null,
      status: 99,
    })
    const decoded = decode(await excel.export({}))
    const odd = decoded.rows.find((row) => row[0] === 'odd')
    expect(odd?.[3]).toBe('99')
  })
})

describe('import：判据四条 + 强转 + 落库', () => {
  /** 用模板 + 覆盖写好的行造一份导入文件（绕开「怎么造 xls」的细节）。 */
  async function importFileOf(
    excel: PostExcelService,
    rows: readonly (readonly string[])[],
  ): Promise<Uint8Array> {
    // 从真模板起步，然后用 `writeWorkbook` 重写一份带数据的 —— 但测试里不该
    // 依赖「写」的实现细节，所以直接用 `system-api` 的容器 API 造。
    const template = await excel.importTemplate()
    const content = readWorkbookSheet(template.bytes)
    const titles = [...content.headers.entries()]
      .sort((left, right) => left[0] - right[0])
      .map(([, title]) => title)
    const { writeWorkbook } = await import('@zjarlin/system-api/backend')
    return writeWorkbook('import.xls', [{ name: 'data', titles, rows }])
  }

  test('空模板（没有数据行）→ 0，且不写库', async () => {
    const { db, excel } = await harness()
    const before = await countRows(db)
    const template = await excel.importTemplate()
    expect(await excel.import(template.bytes, false)).toBe(0)
    expect(await countRows(db)).toBe(before)
  })

  test('两个新行 → 2；状态的中文标签被归一成值', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [
      ['x1', '新岗位一', '1', '', '开启'],
      ['x2', '新岗位二', '2', '', '关闭'],
    ])
    expect(await excel.import(bytes, false)).toBe(2)
    const first = await postByCode(db, 'x1')
    const second = await postByCode(db, 'x2')
    expect(first?.status).toBe(1)
    expect(second?.status).toBe(0)
  })

  test('同一个 code 导两次（`updateSupport = false`）→ 插入第二行，不更新', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [['dup', '第一次', '1', '', '开启']])
    expect(await excel.import(bytes, false)).toBe(1)
    expect(await excel.import(bytes, false)).toBe(1)
    expect(await countByCode(db, 'dup')).toBe(2)
  })

  test('`updateSupport = true` 命中已有 code → PATCH（JVM 是 500，台账记偏离）', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [['dup', '第一次', '1', '', '开启']])
    expect(await excel.import(bytes, false)).toBe(1)
    const updated = await importFileOf(excel, [['dup', '第二次', '9', '', '关闭']])
    expect(await excel.import(updated, true)).toBe(1)
    // 只有一行，且被改成第二次的值。
    expect(await countByCode(db, 'dup')).toBe(1)
    const row = await postByCode(db, 'dup')
    expect(row?.name).toBe('第二次')
    expect(row?.status).toBe(0)
  })

  test('编码列空 → 400 `Excel 第N行必填字段不能为空：编码`', async () => {
    const { excel } = await harness()
    const bytes = await importFileOf(excel, [['', '缺编码', '1', '', '开启']])
    await expectValidationError(excel.import(bytes, false), 'Excel 第2行必填字段不能为空：编码')
  })

  test('字典里没有的整数照常落库（`状态=99` 是 200）', async () => {
    const { db, excel } = await harness()
    const bytes = await importFileOf(excel, [['odd2', '怪状态', '1', '', '99']])
    expect(await excel.import(bytes, false)).toBe(1)
    expect((await postByCode(db, 'odd2'))?.status).toBe(99)
  })

  test('顺序=abc → 400 `Excel 列 顺序 必须是整数`（JVM 是 Java 原文，台账记偏离）', async () => {
    const { excel } = await harness()
    const bytes = await importFileOf(excel, [['n1', '坏顺序', 'abc', '', '开启']])
    await expectValidationError(excel.import(bytes, false), 'Excel 列 顺序 必须是整数')
  })

  test('表头缺两个必填列 → 400 缺必填表头（文案带 `、`-分隔的两列）', async () => {
    const { excel } = await harness()
    const { writeWorkbook } = await import('@zjarlin/system-api/backend')
    const bytes = writeWorkbook('bad.xls', [
      { name: 'data', titles: ['名称'], rows: [['只有名称']] },
    ])
    await expectValidationError(
      excel.import(bytes, false),
      'Excel 缺少必填表头：编码, 状态（0: 关闭, 1: 开启）',
    )
  })

  test('表头完全不认识 → 400 `Excel 表头与当前实体不匹配`', async () => {
    const { excel } = await harness()
    const { writeWorkbook } = await import('@zjarlin/system-api/backend')
    const bytes = writeWorkbook('bad.xls', [{ name: 'data', titles: ['甲', '乙'], rows: [['1', '2']] }])
    await expectValidationError(excel.import(bytes, false), 'Excel 表头与当前实体不匹配')
  })

  test('表头重复 → 400 `Excel 表头重复：名称`（先于缺必填判定）', async () => {
    const { excel } = await harness()
    const { writeWorkbook } = await import('@zjarlin/system-api/backend')
    const bytes = writeWorkbook('bad.xls', [
      { name: 'data', titles: ['*编码', '名称', '名称'], rows: [['a', 'b', 'c']] },
    ])
    await expectValidationError(excel.import(bytes, false), 'Excel 表头重复：名称')
  })

  test('`*名称` 与 `名称` 混用都认（去 `*` 后比较）', async () => {
    const { db, excel } = await harness()
    const { writeWorkbook } = await import('@zjarlin/system-api/backend')
    const bytes = writeWorkbook('mix.xls', [
      {
        name: 'data',
        titles: ['*编码', '*名称', '*状态（0: 关闭, 1: 开启）'],
        rows: [['mix1', '混用星号', '开启']],
      },
    ])
    expect(await excel.import(bytes, false)).toBe(1)
    expect((await postByCode(db, 'mix1'))?.name).toBe('混用星号')
  })

  test('中间全空行跳过；多余列忽略', async () => {
    const { excel } = await harness()
    const { writeWorkbook } = await import('@zjarlin/system-api/backend')
    const bytes = writeWorkbook('gap.xls', [
      {
        name: 'data',
        titles: ['*编码', '名称', '顺序', '备注', '*状态（0: 关闭, 1: 开启）', '多余列'],
        rows: [
          ['g1', '第一行', '1', '', '开启', '忽略我'],
          ['', '', '', '', '', ''],
          ['g2', '第三行', '2', '', '关闭', '也忽略'],
        ],
      },
    ])
    expect(await excel.import(bytes, false)).toBe(2)
  })

  test('垃圾字节 → 400 `Excel 文件解析失败…`（不是 500）', async () => {
    const { excel } = await harness()
    await expectValidationError(
      excel.import(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), false),
      'Excel 文件解析失败，请确认文件是有效的 .xls 或 .xlsx 文件',
    )
  })

  test('0 字节 → 400 `Excel 文件不能为空`', async () => {
    const { excel } = await harness()
    await expectValidationError(excel.import(new Uint8Array(0), false), 'Excel 文件不能为空')
  })

  test('.xlsx 与 .xls 两种容器行为一致（同一份数据、同一次导入）', async () => {
    const { db, excel } = await harness()
    const { writeWorkbook } = await import('@zjarlin/system-api/backend')
    const sheet = {
      name: 'data',
      titles: ['*编码', '名称', '顺序', '备注', '*状态（0: 关闭, 1: 开启）'],
      rows: [['z1', 'xlsx 行', '1', '', '开启']],
    }
    expect(await excel.import(writeWorkbook('a.xlsx', [sheet]), false)).toBe(1)
    expect(await excel.import(writeWorkbook('a.xls', [sheet]), false)).toBe(1)
    expect(await countByCode(db, 'z1')).toBe(2)
  })
})

/** 表里一共多少行（含种子的四行）。 */
async function countRows(db: Db): Promise<number> {
  const result = await db.connection().query<{ n: unknown }>('SELECT COUNT(*) AS n FROM system_post')
  return Number(result.rows[0]?.n ?? 0)
}

/** `code` 相同的行数。 */
async function countByCode(db: Db, code: string): Promise<number> {
  const result = await db.connection().query<{ n: unknown }>(
    'SELECT COUNT(*) AS n FROM system_post WHERE code = ?',
    [code],
  )
  return Number(result.rows[0]?.n ?? 0)
}

/** 按 `code` 找一行（导入断言落库值用）。 */
async function postByCode(db: Db, code: string): Promise<{ name: unknown; status: unknown } | null> {
  const result = await db.connection().query<{ name: unknown; status: unknown }>(
    'SELECT name, status FROM system_post WHERE code = ? ORDER BY id DESC',
    [code],
  )
  return result.rows[0] ?? null
}
