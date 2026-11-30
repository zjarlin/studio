import { describe, expect, test } from 'bun:test'
import {
  EXCEL_EMPTY_MESSAGE,
  EXCEL_NO_SHEET_MESSAGE,
  EXCEL_PARSE_MESSAGE,
  ExcelRowLimitError,
  columnWidthsOf,
  excelSpecOf,
  writeCfb,
  excelTitleOf,
  readWorkbookSheet,
  readWorkbookSheets,
  toExcelFileName,
  writeWorkbook,
  excelFileResponse,
  type SheetSpec,
} from '../backend/index.ts'

/**
 * `excelFileResponse` 的 `content-length`。
 *
 * ## 这个头为什么必须由生产者写
 *
 * 导出走 `rawRouteResponse`，适配器的 `HEAD` 分支会跑一遍 `GET`、把正文丢掉，
 * 再 `new Response(null, { headers })` 交出去。那之后运行时量不到长度 ——
 * 实测（`Bun.serve` + 裸 socket）`body: null` 一律发 `Content-Length: 0`。
 *
 * 修前对拍（2026-11-30，`/system/user/export-excel`）：
 *
 * | | JVM | 本仓（修前） |
 * | --- | --- | --- |
 * | `GET` | `102912` | `26112` |
 * | `HEAD` | `102912` | **`0`** |
 *
 * `HEAD` 那个 `0` 是本轮修的（`GET` 那 26112 vs 102912 是行列投影的既有差异，
 * 与这个头无关）。前端拿 `content-length` 算下载进度，`0` 会让进度条永远是 0%。
 */
describe('excelFileResponse 的 content-length：HEAD 的长度只有生产者知道', () => {
  const FILE = {
    fileName: '配电柜.xlsx',
    // 内容是什么不重要：这条用例只钉「长度等于字节数」这一件事。
    bytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5]),
  }

  test('等于字节数（不是文件名字节数、不是字符数）', () => {
    const response = excelFileResponse(FILE).response
    expect(response.headers.get('content-length')).toBe(String(FILE.bytes.byteLength))
    expect(response.headers.get('content-length')).not.toBe(String(FILE.fileName.length))
  })

  test('`.xls` 与 `.xlsx` 都带（改后缀不能把长度弄丢）', () => {
    for (const fileName of ['a.xls', 'a.xlsx', 'a']) {
      const response = excelFileResponse({ ...FILE, fileName }).response
      expect(response.headers.get('content-length')).toBe(String(FILE.bytes.byteLength))
    }
  })

  test('空文件是 0（这条是「真的 0」，不能因为「补 0」而变得不可区分）', async () => {
    const response = excelFileResponse({ fileName: 'a.xlsx', bytes: new Uint8Array(0) }).response
    expect(response.headers.get('content-length')).toBe('0')
    expect((await response.arrayBuffer()).byteLength).toBe(0)
  })

  test('长度与实际字节数一致（没有把 `byteLength` 写成 `length`）', async () => {
    const response = excelFileResponse(FILE).response
    const body = await response.arrayBuffer()
    expect(Number(response.headers.get('content-length'))).toBe(body.byteLength)
  })
})


/**
 * `backend/excel/` 的**格式层**用例。
 *
 * ## 为什么要单独一份，而不是只靠 `system-post/tests/post-excel.test.ts`
 *
 * 那一份验的是**语义**（表头合并、四条判据、字典归一、强转）—— 它经
 * `PostExcelService` 走完整条链路，一旦格式层坏了会先在那里红，而排查时必须先分清
 * 「语义错了」还是「字节写坏了」。这一份把格式层单独钉住：容器、编码、往返、
 * 错误文案。分工与 `system-file` 对 `platform-http/multipart.ts` 的关系相同。
 *
 * ## 断言口径
 *
 * 全部是**自往返**（`writeWorkbook` → `readWorkbookSheet`）加**魔术字节**检查。
 * 不自往返而只断言字节的话，读写两侧同一个错误会互相掩盖（早先 CFB 的目录项
 * `size` 写错时就是这样：自读一直通，只有 `xlrd` 才报
 * `sector allocation table invalid entry`）—— 所以另有三条**外部解码器**证据记在
 * 台账里（`xlrd` / `openpyxl` 都读过本实现的产物，见「2026-12-07 之二」）。
 */

/** 一张表：3 列 + 三行（含中文、数字、布尔、空单元格）。 */
const SHEET: SheetSpec = {
  name: 'data',
  titles: ['编码', '名称', '顺序'],
  rows: [
    ['se', '项目经理', 2],
    ['HR', '人力资源', 5],
    ['x', null, true],
  ],
}

describe('容器分发：按**魔术字节**，不按文件名', () => {
  test('.xls 是 OLE2（d0cf11e0…），不是 ZIP', () => {
    const bytes = writeWorkbook('a.xls', [SHEET])
    expect([...bytes.slice(0, 8)]).toEqual([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  })

  test('.xlsx 是 ZIP（pk\\x03\\x04）', () => {
    const bytes = writeWorkbook('a.xlsx', [SHEET])
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
  })

  test('后缀大小写不敏感：`.XLS` 也走 BIFF8', () => {
    expect([...writeWorkbook('a.XLS', [SHEET]).slice(0, 4)]).toEqual([0xd0, 0xcf, 0x11, 0xe0])
  })

  test('没有后缀 → `.xlsx`（ZIP）', () => {
    expect([...writeWorkbook('a', [SHEET]).slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
  })

  test('把 .xlsx 的字节当成 .xls 改名上传仍然能读（内容优先）', () => {
    const xlsx = writeWorkbook('a.xlsx', [SHEET])
    // 读侧只看字节：文件名根本没参与 `readWorkbookSheet` 的签名。
    const content = readWorkbookSheet(xlsx)
    expect(content.rows).toHaveLength(3)
  })
})

describe('自往返：两种容器产出同一个 SheetContent', () => {
  test('表头与行逐格相同（中文 / 数字 / 布尔 / null）', () => {
    for (const fileName of ['a.xls', 'a.xlsx']) {
      const content = readWorkbookSheet(writeWorkbook(fileName, [SHEET]))
      expect([...content.headers.entries()].sort((l, r) => l[0] - r[0]))
        .toEqual([[0, '编码'], [1, '名称'], [2, '顺序']] as const)
      expect(content.rows).toHaveLength(3)
      // 数字按显示值读回（`2` 而不是 `2.0`）；布尔同理；`null` 是缺键。
      expect(content.rows[0]?.values.get(0)).toBe('se')
      expect(content.rows[0]?.values.get(2)).toBe('2')
      expect(content.rows[1]?.values.get(2)).toBe('5')
      // 空单元格在 BIFF8 里是 BLANK，读回来是**没有这个键**（不是空串）。
      expect(content.rows[2]?.values.has(1)).toBe(false)
    }
  })

  test('行号是 1 起，表头是第 1 行、第一条数据是第 2 行', () => {
    const content = readWorkbookSheet(writeWorkbook('a.xlsx', [SHEET]))
    expect(content.rows.map((row) => row.rowNumber)).toEqual([2, 3, 4])
  })

  test('零行（模板）：只有表头', () => {
    for (const fileName of ['a.xls', 'a.xlsx']) {
      const content = readWorkbookSheet(writeWorkbook(fileName, [{ ...SHEET, rows: [] }]))
      expect(content.headers.size).toBe(3)
      expect(content.rows).toEqual([])
    }
  })

  test('多张表只读第一张（调用方决定哪张是数据表）', () => {
    const bytes = writeWorkbook('a.xlsx', [
      { name: 'first', titles: ['A'], rows: [['1']] },
      { name: 'second', titles: ['B'], rows: [['2']] },
    ])
    const content = readWorkbookSheet(bytes)
    expect([...content.headers.values()]).toEqual(['A'])
  })
})

describe('readWorkbookSheets：全部工作表 + 隐藏位（两种容器同一套判据）', () => {
  /**
   * 两张表：可见的数据表 + 隐藏的 `_import_options` 形状（无表头、值从第 1 行起）。
   *
   * 这个形状就是模板/导出的真实产物，见 `system-api` 的
   * `writeSheetWorkbook()`：`_import_options` 没有标题行，所以读回来时
   * `SheetContent` 会把第一行当成「表头」—— 那是读侧口径，不是写错了。
   */
  const TWO_SHEETS: readonly SheetSpec[] = [
    { name: '数据', titles: ['*账号', '开启状态'], rows: [['a1', '开启']] },
    { name: '_import_options', titles: [], rows: [['开启'], ['关闭']], hidden: true },
  ]

  for (const extension of ['.xls', '.xlsx'] as const) {
    test(`${extension}：两张表按序返回，第二张 hidden`, () => {
      const sheets = readWorkbookSheets(writeWorkbook(`a${extension}`, TWO_SHEETS))
      expect(sheets.map((sheet) => [sheet.name, sheet.hidden])).toEqual([
        ['数据', false],
        ['_import_options', true],
      ])
      // 第一张：表头 + 一行数据（与 `readWorkbookSheet` 完全同形）。
      expect([...sheets[0]?.content.headers.values() ?? []]).toEqual(['*账号', '开启状态'])
      expect(sheets[0]?.content.rows.map((row) => [...row.values.values()]))
        .toEqual([['a1', '开启']])
    })

    test(`${extension}：没有表头行的表，值从「表头」位开始（读侧口径）`, () => {
      const sheets = readWorkbookSheets(writeWorkbook(`a${extension}`, TWO_SHEETS))
      const options = sheets[1]?.content
      // `titles: []` → 第一条数据落在 rowIndex 0 → 读侧当表头。
      expect([...options?.headers.values() ?? []]).toEqual(['开启'])
      expect(options?.rows.map((row) => [...row.values.values()])).toEqual([['关闭']])
    })
  }

  test('单张表时也只回一张（不是「回两张、第二张空」）', () => {
    const sheets = readWorkbookSheets(writeWorkbook('a.xls', [
      { name: 'only', titles: ['A'], rows: [['1']] },
    ]))
    expect(sheets.map((sheet) => sheet.name)).toEqual(['only'])
  })

  test('错误：0 字节 / 非 Excel 也走同一文案', () => {
    expect(() => readWorkbookSheets(new Uint8Array(0))).toThrow(EXCEL_EMPTY_MESSAGE)
    expect(() => readWorkbookSheets(new TextEncoder().encode('nil')))
      .toThrow(EXCEL_PARSE_MESSAGE)
  })

  test('OLE2 里没有 Workbook 流 → `Excel 文件没有工作表`', () => {
    const bytes = writeCfb([{ name: 'WordDocument', data: new Uint8Array([1, 2, 3, 4]) }])
    expect(() => readWorkbookSheets(bytes)).toThrow(EXCEL_NO_SHEET_MESSAGE)
  })
})

describe('长内容：SST + CONTINUE 分块（BIFF8 的 8224 字节上限）', () => {
  test('3000 行不重复的长串往返一致（否则 CONTINUE 分块会截断）', () => {
    // 每行一个 64 字符的**唯一**串：唯一的含义是 SST 无法去重，条目数 = 3000，
    // 必然跨过 `SST` → `CONTINUE` 的边界。
    const rows = Array.from({ length: 3000 }, (_, index) => [
      `id-${String(index).padStart(5, '0')}-${'字'.repeat(40)}`,
    ])
    const bytes = writeWorkbook('big.xls', [{ name: 'data', titles: ['列'], rows }])
    const content = readWorkbookSheet(bytes)
    expect(content.rows).toHaveLength(3000)
    expect(content.rows[0]?.values.get(0)).toBe(rows[0]?.[0] as string)
    expect(content.rows[2999]?.values.get(0)).toBe(rows[2999]?.[0] as string)
  })
})

describe('BIFF8 的行数上限：超限必须报错，不能静默回绕', () => {
  // JVM 实测（`GET /infra/api-access-log/export-excel`，该租户 111180 行）：
  // `{"code":400,"msg":"Invalid row number (65536) outside allowable range (0..65535)"}`。
  // 这条不是「用户输入格式错」，而是「这个模型的行数超过 .xls 能表达的上限」——
  // 但它在协议上同样是 400，所以由 `exportExcel` 翻成 `ExcelValidationError`。
  const message = 'Invalid row number (65536) outside allowable range (0..65535)'

  test('数据行 65535（+ 表头 = 65536 行）刚好装下', () => {
    // 最后一个合法行号是 65535（0 起），也就是「表头 1 行 + 数据 65535 行」。
    // 这一条**必须**过：否则上限判据会把最大的合法导出也挡掉。
    const rows = Array.from({ length: 65535 }, (_, index) => [String(index)])
    const bytes = writeWorkbook('max.xls', [{ name: 'data', titles: ['列'], rows }])
    // 不自往返（65535 行读回来要几秒）：只断言「写成功了、是 OLE2」。
    expect([...bytes.slice(0, 8)]).toEqual([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  })

  test('数据行 65536 → 抛 `ExcelRowLimitError`，文案逐字照抄 POI', () => {
    // 关键在「抛」而不在「截断」：`u16(65536)` 会回绕成 0，那一行的内容会被
    // 写到表头上，Excel 打开时报「文件已损坏」，而写入侧一个字都不说。
    const rows = Array.from({ length: 65536 }, (_, index) => [String(index)])
    expect(() => writeWorkbook('over.xls', [{ name: 'data', titles: ['列'], rows }]))
      .toThrow(new ExcelRowLimitError(65536))
    let thrown: unknown = null
    try {
      writeWorkbook('over.xls', [{ name: 'data', titles: ['列'], rows }])
    } catch (error) {
      thrown = error
    }
    expect((thrown as Error).message).toBe(message)
  })

  test('没有表头的表：65536 行刚好装下、65537 行才越界', () => {
    // `_import_options` 那种隐藏表没有表头行，数据从**第 1 行**（下标 0）起。
    // 判据不能写成「数据行 ≤ 65534」（带表头时会少放一行），也不能写成
    // 「数据行 ≤ 65536」——那一条在无表头时刚好合法、在有表头时越界一行。
    const exact = Array.from({ length: 65536 }, (_, index) => [String(index)])
    expect([...writeWorkbook('exact.xls', [{ name: 'data', titles: [], rows: exact }]).slice(0, 4)])
      .toEqual([0xd0, 0xcf, 0x11, 0xe0])
    const over = Array.from({ length: 65537 }, (_, index) => [String(index)])
    expect(() => writeWorkbook('over.xls', [{ name: 'data', titles: [], rows: over }]))
      .toThrow(new ExcelRowLimitError(65536))
  })

  test('`.xlsx` 不受这条限制（上限是 1048576 行）', () => {
    // 判据只在 BIFF8 里 —— `.xlsx` 走 SpreadsheetML，行号是任意整数。
    const rows = Array.from({ length: 65536 }, (_, index) => [String(index)])
    const bytes = writeWorkbook('over.xlsx', [{ name: 'data', titles: ['列'], rows }])
    // ZIP 魔术字节。
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
  })
})

describe('错误文案是契约（逐字对齐 ExcelWorkbook.kt）', () => {
  test('0 字节 → `Excel 文件不能为空`', () => {
    expect(() => readWorkbookSheet(new Uint8Array(0))).toThrow(EXCEL_EMPTY_MESSAGE)
  })

  test('不是 OLE2 也不是 ZIP → 解析失败（吞掉底层原因）', () => {
    expect(() => readWorkbookSheet(new TextEncoder().encode('not-an-excel')))
      .toThrow(EXCEL_PARSE_MESSAGE)
  })

  test('OLE2 但没有 Workbook 流 → `Excel 文件没有工作表`', () => {
    // 容器合法、但里面只有别的流（真实的 `.doc` 改名成 `.xls` 就是这种形状）。
    // 用 `writeCfb` 直接造：`writeBiffStream([])` 在**写**侧就先拒了
    // （`Excel 至少要有一张工作表`），所以只能从容器层构造这个条件。
    const bytes = writeCfb([{ name: 'WordDocument', data: new Uint8Array([1, 2, 3, 4]) }])
    expect(() => readWorkbookSheet(bytes)).toThrow(EXCEL_NO_SHEET_MESSAGE)
  })

  test('解析失败的文案不含底层原因的原文（不给探测者格式指纹）', () => {
    const garbage = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2, 3])
    let message = ''
    try {
      readWorkbookSheet(garbage)
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toBe(EXCEL_PARSE_MESSAGE)
  })
})

describe('列宽与文件名：两条纯函数判据', () => {
  test('列宽是 `max(表头, 前 200 行) + 2`，钳在 [12, 40]', () => {
    const widths = columnWidthsOf({
      name: 'data',
      titles: ['a', '这是一个非常非常非常非常非常非常长的表头文本用来测试上界'],
      rows: [['12345', ''], ['1234567', '']],
    })
    // `a` 的 max 是第 2 行的 7 个字符 → 7+2 = 9，钳到 12。
    expect(widths[0]).toBe(12)
    // 长表头超过 40 → 钳到 40；中文按 2 个宽度算。
    expect(widths[1]).toBe(40)
  })

  test('`toExcelFileName` 补默认后缀，已有 .xls/.xlsx 原样（大小写不敏感）', () => {
    expect(toExcelFileName('post')).toBe('post.xlsx')
    expect(toExcelFileName('post.xls')).toBe('post.xls')
    expect(toExcelFileName('post.XLSX')).toBe('post.XLSX')
    expect(toExcelFileName('  ')).toBe('download.xlsx')
    // 中文文件名原样保留（编码在响应头那一层做）。
    expect(toExcelFileName('Post导入模板')).toBe('Post导入模板.xlsx')
  })
})

describe('契约 `excel` 段 → ExcelSpec', () => {
  const route = {
    excel: {
      importEnabled: true,
      exportEnabled: true,
      fileName: 'post.xls',
      templateFileName: 'Post导入模板.xls',
      sheetName: 'data',
      customExport: true,
      importColumns: [{ name: 'code', type: 'string', required: true, description: '编码。' }],
      exportColumns: [{ name: 'code', type: 'string', required: true, description: '编码。' }],
    },
  }

  test('`excelTitleOf` 只去**一个**句号、只取首行', () => {
    expect(excelTitleOf('编码。', 'code')).toBe('编码')
    expect(excelTitleOf('编码。。', 'code')).toBe('编码。')
    expect(excelTitleOf('第一行\n第二行。', 'code')).toBe('第一行')
    expect(excelTitleOf('', 'code')).toBe('code')
    expect(excelTitleOf(null, 'code')).toBe('code')
  })

  test('两开关都关 → `null`（= 这个模型没有 Excel 能力）', () => {
    expect(excelSpecOf({ excel: null })).toBeNull()
    expect(excelSpecOf({})).toBeNull()
    expect(excelSpecOf({ excel: { importEnabled: false, exportEnabled: false } })).toBeNull()
  })

  test('`templateSheetName` 缺省继承 `sheetName`', () => {
    const spec = excelSpecOf(route)
    expect(spec?.sheetName).toBe('data')
    expect(spec?.templateSheetName).toBe('data')
    expect(spec?.customExport).toBe(true)
    expect(spec?.importColumns[0]?.title).toBe('编码')
  })
})
