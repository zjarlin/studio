/**
 * BIFF8（`.xls` 的记录流）**写**侧。
 *
 * ## 为什么必须自己写
 *
 * 契约里三个端点的文件名全是 `.xls`（`post.xls` / `Post导入模板.xls` /
 * `操作日志.xls` …），前端拿到字节后**直接落盘**（`download.excel(blob, name)`），
 * 由 Excel 双击打开。所以「文件名 .xls、内容其实是 xlsx」这种折中不成立 ——
 * 那样用户双击会得到「文件格式与扩展名不匹配」。
 *
 * 而 BIFF8 是 OLE2 里的一个记录流（见 `cfb.ts`），记录本身是一串
 * `(rid:u16, len:u16, payload)`。POI 会写四十来种记录（样式、绘图、批注、
 * 数据校验、DBCELL…），**只有下面这十来种是「能被读出来」的最小集合**：
 *
 * ```
 * BOF │ CODEPAGE │ WINDOW1 │ DATEMODE │ FONT×n │ XF×n │ BOUNDSHEET×n │ SST │ EOF
 * 每个 sheet：BOF │ DIMENSIONS │ WINDOW2 │ COLINFO×n │ ROW?+LABELSST/NUMBER×n │ EOF
 * ```
 *
 * ## 不复刻 POI 的那部分（台账记「有意偏离」）
 *
 * | POI 记录的 | 这里 | 理由 |
 * | --- | --- | --- |
 * | 批注（`NOTE` + `MSODRAWING` + `OBJ`）、单元格填充色 | 不写 | 纯视觉，不进契约 |
 * | 数据校验（`DV` / `DVAL` + 隐藏表 `_import_options`） | 不写 | 下拉与必填提示是编辑器辅助 |
 * | 冻结窗格（`PANE`）、自动筛选（`NAME` + 隐藏行） | 不写 | 同上 |
 * | 1000 行空样式单元格（`MULBLANK`×994） | 不写 | 那是上面两项的载体；省掉 47KB → 6KB |
 *
 * 结论是同一个：**读侧行为不变**（空行被跳过、多余列被忽略、表头判据只看文本），
 * 而导出体积小一个数量级。导入侧对这两类文件的判据完全一致，用例逐条钉住。
 *
 * ## `SST` 的 `CONTINUE` 是真需求，不是边角
 *
 * 一条记录最大 8224 字节。一次导出可能带几千个不重复的字符串（备注、编码），
 * 超过就必须切成 `CONTINUE` 记录，而**切点有两条硬规则**：
 *
 * 1. 字符串头（`cch` 2 字节 + `flags` 1 字节）**不能跨界**；
 * 2. 字符数据跨界时，`CONTINUE` 记录的第一个字节是**新的 `flags`**，然后才是剩余的字符。
 *
 * 两条都写错的症状是「小文件正常、大文件打开报损坏」—— 只在数据量上去之后才现形，
 * 所以这里按字符逐个搬，不靠「大概不会超」。
 */
import {
  concat,
  f64,
  u16,
  u32,
  u8,
  utf16le,
  viewOf,
  readU16,
  readU32,
  readF64,
  decodeLatin1,
  decodeUtf16le,
  startsWithBytes,
} from './bytes.ts'
import type { CfbStream } from './cfb.ts'
import {
  columnWidthsOf,
  type SheetContent,
  type SheetRow,
  type SheetSpec,
  type WorkbookSheet,
} from './sheet.ts'

/** BIFF8 记录号（只列这里用到的）。 */
const RID = {
  BOF: 0x0809,
  EOF: 0x000a,
  CODEPAGE: 0x0042,
  DATEMODE: 0x0022,
  FONT: 0x0031,
  XF: 0x00e0,
  WINDOW1: 0x003d,
  BOUNDSHEET: 0x0085,
  SST: 0x00fc,
  DIMENSIONS: 0x0200,
  WINDOW2: 0x023e,
  COLINFO: 0x007d,
  ROW: 0x0208,
  LABELSST: 0x00fd,
  NUMBER: 0x0203,
} as const

/** 一条记录的最大载荷（BIFF8 规范值）。 */
const MAX_RECORD_PAYLOAD = 8224

/**
 * BIFF8 的行号上限（`row:u16`）：一行最多 65536 行，下标 `0..65535`。
 *
 * 超限**必须报错**，不能截断、也不能让 `u16()` 把行号回绕：回绕写出的文件
 * Excel 打开时要么报「文件已损坏」、要么把第 65537 行覆盖到第 1 行上 ——
 * 两种都比一句 400 糟得多，而且**不报错**。
 *
 * 判据来自 JVM 实测：`GET /infra/api-access-log/export-excel`（该租户 111180 行）
 * 回 `{"code":400,"msg":"Invalid row number (65536) outside allowable range (0..65535)"}`
 * —— 文案是 POI 的原文，这里逐字照抄（这条不是「用户输入格式错误」，前端也不展示，
 * 所以不做中文化，与 `Excel 列 X 必须是整数` 那类**有意偏离**不同类）。
 *
 * 为什么用单独的类而不是 `ExcelValidationError`：那是一层 HTTP 语义（400），
 * 而本文件是纯 BIFF8 编码器，`operations.ts` 才是把「语义错」翻成
 * `ExcelValidationError` 的地方 —— 反过来 import 会让编解码层依赖 CRUD 层。
 */
export class ExcelRowLimitError extends Error {
  constructor(row: number) {
    super(`Invalid row number (${row}) outside allowable range (0..65535)`)
    this.name = 'ExcelRowLimitError'
  }
}

/** BIFF8 能容纳的最大行号（0 起）。 */
const MAX_BIFF8_ROW = 65535

/** 工作表 BOF 的类型；globals 是 0x0005。 */
const BOF_GLOBALS = 0x0005
const BOF_WORKSHEET = 0x0010

/** 默认单元格 XF（`COLINFO.ixfe` 也用它，与 POI 一致）。 */
const XF_DEFAULT_CELL = 15
const XF_HEADER_CELL = 16
const XF_CELL_COUNT = 2

/** `(rid, payload)` → 一条记录。 */
function record(id: number, payload: Uint8Array): Uint8Array {
  return concat([u16(id), u16(payload.length), payload])
}

/** `XLUnicodeString`：`cch(2) + flags(1) + 字符`。这里只用非压缩（UTF-16）形态。 */
function xlUnicodeString(text: string): Uint8Array {
  // 用 UTF-16 而非压缩形态：压缩形态只能表示 U+0000..U+00FF，而中文字段名
  // （「编码」「状态」）与中文单元格值到处都是。多占一倍字节，换「不用逐字符判压缩」。
  return concat([u16(text.length), u8(0x01), utf16le(text)])
}

/** `ShortXLUnicodeString`：`cch(1) + flags(1) + 字符`（工作表名用它）。 */
function shortUnicodeString(text: string): Uint8Array {
  return concat([u8(text.length), u8(0x01), utf16le(text)])
}

/**
 * `SST` 的分块写入器。
 *
 * 顺序：先把每一条字符串按「头不跨界、字符可跨界」堆进若干 8224 字节的块，
 * 再把块依次包成 `SST` + `CONTINUE` 记录。块里第一个是 `SST` 的载荷
 * （前面 8 字节是 `total` / `unique` 计数）。
 */
class SharedStrings {
  private readonly indexByText = new Map<string, number>()
  private readonly texts: string[] = []
  private references = 0

  add(text: string): number {
    this.references += 1
    const existing = this.indexByText.get(text)
    if (existing !== undefined) {
      return existing
    }
    const index = this.texts.length
    this.indexByText.set(text, index)
    this.texts.push(text)
    return index
  }

  /** 产出 `SST` + 若干 `CONTINUE`。 */
  records(): readonly Uint8Array[] {
    const chunks: number[][] = []
    let current: number[] = []
    const startChunk = (bytes: readonly number[]): void => {
      chunks.push(current)
      current = [...bytes]
    }
    const remaining = (): number => MAX_RECORD_PAYLOAD - current.length
    const pushAll = (bytes: Uint8Array): void => {
      for (const byte of bytes) {
        current.push(byte)
      }
    }
    // 8 字节计数：`total`（含重复）+ `unique`。先占位，最后回填。
    pushAll(concat([u32(0), u32(this.texts.length)]))
    for (const text of this.texts) {
      const header = concat([u16(text.length), u8(0x01)])
      // 规则 1：字符串头不跨界。剩余空间不够就开新块。
      if (remaining() < header.length) {
        startChunk([])
      }
      pushAll(header)
      // 规则 2：字符数据可以跨界，但换块后要先写一个新的 flags 字节。
      const body = utf16le(text)
      let offset = 0
      while (offset < body.length) {
        const space = remaining()
        if (space < 2) {
          startChunk([0x01])
          continue
        }
        // 每次至少搬 2 字节（一个 UTF-16 码元），且按偶数对齐，避免半个字符跨界。
        const take = Math.min(space - (space % 2), body.length - offset)
        if (take <= 0) {
          startChunk([0x01])
          continue
        }
        pushAll(body.subarray(offset, offset + take))
        offset += take
        if (offset < body.length) {
          startChunk([0x01])
        }
      }
    }
    chunks.push(current)

    const result: Uint8Array[] = []
    chunks.forEach((chunk, index) => {
      const payload = Uint8Array.from(chunk)
      if (index === 0) {
        // 回填 total
        const fixed = new Uint8Array(payload.length)
        fixed.set(payload)
        const view = viewOf(fixed)
        view.setUint32(0, this.references, true)
        view.setUint32(4, this.texts.length, true)
        result.push(record(RID.SST, fixed))
      } else {
        result.push(record(0x003c, payload)) // CONTINUE
      }
    })
    return result
  }
}

/** 写一个 workbook：`{ streams }` 交给 `writeCfb`。 */
export function writeBiffStream(sheets: readonly SheetSpec[]): CfbStream[] {
  if (sheets.length === 0) {
    throw new Error('Excel 至少要有一张工作表')
  }
  const sst = new SharedStrings()

  // ① 先编好每张表的记录：SST 是**工作簿级**的，全部字符串必须先登记完才能切块。
  const sheetBodies = sheets.map((sheet) => encodeSheetBody(sheet, sst))
  const tail = sst.records()
  const eof = record(RID.EOF, new Uint8Array(0))

  // ② globals 段的长度决定 BOUNDSHEET 里 `streamPos` 的首个取值。
  //
  // 这个位置是**wb 流内**的绝对偏移，而 BOUNDSHEET 自己就在 globals 里 ——
  // 于是有一个不动点：`positions[0] = |prologue| + |boundsheets| + |tail| + |eof|`。
  // `|boundsheets|` 只依赖工作表名，与位置无关，所以先按 0 占位算出总长，
  // 再回填即可，不需要迭代。
  const prologue = globalsPrologue()
  const names = sheets.map((sheet) => shortUnicodeString(sanitizeSheetName(sheet.name)))
  const boundsheetOf = (position: number, index: number): Uint8Array =>
    record(RID.BOUNDSHEET, concat([
      u32(position),
      // `hsState`（可见性）：0 = visible / 1 = hidden / 2 = very hidden。
      // 位置是「4 字节 `streamPos` 之后的那一个字节」—— 写成第 1 字节会让
      // `streamPos` 变成 `pos | 0x100`，症状是「工作表整张消失」而不是「没隐藏」。
      u8(sheets[index]?.hidden === true ? 1 : 0),
      u8(0),
      names[index] ?? new Uint8Array(0),
    ]))
  const boundsheetsLength = names.reduce((total, _, index) => total + boundsheetOf(0, index).length, 0)
  const globalsLength = prologue.length
    + boundsheetsLength
    + tail.reduce((total, bytes) => total + bytes.length, 0)
    + eof.length

  const positions: number[] = []
  let cursor = globalsLength
  for (const body of sheetBodies) {
    positions.push(cursor)
    cursor += body.length
  }
  const boundsheets = concat(names.map((_, index) => boundsheetOf(positions[index] ?? 0, index)))

  const stream = concat([prologue, boundsheets, ...tail, eof, ...sheetBodies])
  return [{ name: 'Workbook', data: stream }]
}

/** globals 段（BOF 到 XF 表）。 */
function globalsPrologue(): Uint8Array {
  return concat([
    record(RID.BOF, concat([u16(0x0600), u16(BOF_GLOBALS), u16(0x0dbb), u16(0x07cc), u32(0), u32(6)])),
    record(RID.CODEPAGE, u16(1200)),
    // WINDOW1：位置/尺寸/标志照抄 POI 的输出，`activeSheet = 0`、`selectedTabs = 1`。
    record(
      RID.WINDOW1,
      concat([u16(360), u16(270), u16(14940), u16(9150), u16(0x0038), u16(0), u16(0), u16(1), u16(600)]),
    ),
    record(RID.DATEMODE, u16(0)),
    // 两个字体：0 = 常规、1 = 粗体（表头）。
    record(RID.FONT, concat([u16(200), u16(0), u16(0x7fff), u16(400), u16(0), u8(0), u8(0), u8(0), u8(0), shortUnicodeString('Arial')])),
    record(RID.FONT, concat([u16(200), u16(0), u16(0x7fff), u16(700), u16(0), u8(0), u8(0), u8(0), u8(0), shortUnicodeString('Arial')])),
    ...xfRecords(),
  ])
}

/**
 * XF 表：15 个 style XF + 2 个 cell XF（默认 / 表头）。
 *
 * BIFF8 约定 `XF[0..14]` 是样式记录（`parent = 0xFFF`、`usedAttr = 0xF4`），
 * 单元格能引用的从 `XF[15]` 起（`usedAttr = 0xF8`）。`COLINFO.ixfe` 与
 * 没有显式 XF 的单元格都指向 15 —— 与 POI 一致。
 */
function xfRecords(): Uint8Array[] {
  const styleXf = (): Uint8Array =>
    record(
      RID.XF,
      concat([
        u16(0), u16(0),
        u16(0xfff5),          // type/prot：style XF
        u8(0x20), u8(0), u8(0),
        u8(0xf4),             // usedAttr
        u32(0), u32(0),
        u16(0),
      ]),
    )
  const cellXf = (fontIndex: number, wrap: boolean, align: number): Uint8Array =>
    record(
      RID.XF,
      concat([
        u16(fontIndex), u16(0),
        u16(0),               // 单元格 XF
        // align: horz(3 位) | wrap(第 3 位) | vert(第 4-6 位)
        u8((align & 0x07) | (wrap ? 0x08 : 0) | (0x01 << 4)),
        u8(0),                // rotation
        u8(0),                // indent
        u8(0xf8),             // usedAttr
        u32(0), u32(0),
        u16(0),
      ]),
    )
  const styles = Array.from({ length: XF_DEFAULT_CELL }, styleXf)
  return [...styles, cellXf(0, true, 0x00), cellXf(1, true, 0x02)]
}

/** 一张表的主体（BOF → … → EOF），单元格记录已用 SST 索引。 */
function encodeSheetBody(sheet: SheetSpec, sst: SharedStrings): Uint8Array {
  const widths = sheet.widths ?? columnWidthsOf(sheet)
  const columnCount = sheet.titles.length
  // 表头占一行；`titles` 为空是「没有表头行」，数据从第 1 行开始（见 `SheetSpec`）。
  const firstDataRow = sheet.titles.length === 0 ? 0 : 1
  const dimensionEnd = Math.max(1, sheet.rows.length + firstDataRow)

  // 行数上限先判：`u16(excelRow)` 越界会**静默回绕**（第 65537 行落到第 1 行上），
  // 写出来的文件既没有合法结构也不报错。判据用「最后一个数据行」而不是运行时
  // 逐行判，理由只是省一遍扫描 —— 报出来的行号都是 65536（第一个越界行）。
  const lastRow = firstDataRow + sheet.rows.length - 1
  if (lastRow > MAX_BIFF8_ROW) {
    throw new ExcelRowLimitError(MAX_BIFF8_ROW + 1)
  }

  const headerCells = sheet.titles.map((title, column) =>
    record(RID.LABELSST, concat([u16(0), u16(column), u16(XF_HEADER_CELL), u32(sst.add(title))])),
  )
  const dataCells: Uint8Array[] = []
  sheet.rows.forEach((row, rowIndex) => {
    const excelRow = rowIndex + firstDataRow
    row.forEach((cell, column) => {
      /**
       * `null` 与 `''` **不是同一件事**，不能合并成一条 `return`。
       *
       * POI（JVM 侧）对 `null` 不写单元格、对空串写一个 `LABELSST` 指向 SST 里的
       * 空串。原先这里两者一起跳过，症状分两种，都只在导出里现形：
       *
       * 1. **整行消失**。真实数据里存在「七个可导出列全是空串、只有 `product_key`
       *    是 `''`」的产品行（`iot_product.id=2126643574314061824` 就是），
       *    七个空串全被跳过之后，这一行一个单元格都没有 —— 读侧按「有没有单元格」
       *    判行，于是整行从导出里消失。实测产品导出 JVM 137 行 vs TS 136 行。
       * 2. **同一列在两边形状不同**。`remark=''` 在 JVM 导出的那一格是空串，
       *    在 TS 里没有那一格。用 Excel 打开看不出差别，但「导出再导入」和
       *    「逐格对拍」都读得出来 —— 空串与缺格的判据不同。
       *
       * 保留 `LABELSST` 指向空串（而不是写 `BLANK`）：与 POI 逐字节一致，
       * 读回来也是 `''` 而不是「缺键」（读侧 `put()` 收到空串会建一个键）。
       */
      if (cell === null || cell === undefined) {
        return
      }
      if (typeof cell === 'number' && Number.isFinite(cell)) {
        dataCells.push(record(RID.NUMBER, concat([u16(excelRow), u16(column), u16(XF_DEFAULT_CELL), f64(cell)])))
        return
      }
      if (typeof cell === 'boolean') {
        // BIFF 的布尔走 `BOOLERR`；这里统一成字符串「true/false」，
        // 因为契约侧的布尔列一律按文本比较（`Excel 列 X 必须是 true、false、1 或 0`）。
        dataCells.push(
          record(RID.LABELSST, concat([u16(excelRow), u16(column), u16(XF_DEFAULT_CELL), u32(sst.add(String(cell)))])),
        )
        return
      }
      dataCells.push(
        record(RID.LABELSST, concat([u16(excelRow), u16(column), u16(XF_DEFAULT_CELL), u32(sst.add(String(cell)))])),
      )
    })
  })

  const colInfos = widths.map((width, column) =>
    record(
      RID.COLINFO,
      concat([
        u16(column), u16(column),
        u16(Math.round(width * 256)),
        u16(XF_DEFAULT_CELL),
        u16(0x0002),          // fUserSet
        u16(0),
      ]),
    ),
  )

  /**
   * 记录顺序**必须**照 POI 的来，不能按「读起来顺」排：
   *
   * ```
   * BOF │ COLINFO×n │ DIMENSIONS │ [ROW + 该行单元格]×n │ WINDOW2 │ EOF
   * ```
   *
   * 原先这里是 `BOF → DIMENSIONS → WINDOW2 → COLINFO → 单元格 → EOF`，
   * 于是 POI 一读就抛：
   *
   * ```
   * IllegalArgumentException: Found EOFRecord before WindowTwoRecord was encountered
   *   at RecordOrderer.isEndOfRowBlock(RecordOrderer.java:430)
   *   at RowBlocksReader.<init>(RowBlocksReader.java:58)
   * ```
   *
   * 判据来自 POI 自己的 `RecordOrderer.isEndOfRowBlock(sid)`（反射调用实测）：
   *
   * | 记录 | sid | isEndOfRowBlock |
   * | --- | --- | --- |
   * | `BOF` | 0x0809 | false |
   * | `DIMENSIONS` | 0x0200 | false |
   * | `COLINFO` | 0x007D | **true** |
   * | `WINDOW2` | 0x023E | **true** |
   * | `LABELSST` | 0x00FD | false |
   * | `NUMBER` | 0x0203 | false |
   *
   * `RowBlocksReader` 一边扫记录一边问「这条是不是行块结束」，**是**就把行块封口。
   * `WINDOW2` 出现在行数据之前 → 行块在第一个单元格之前就被封口 → 之后的行数据
   * 变成「没有归属的尾部」，再撞上 `EOF` 就抛上面那句。
   *
   * 这条同样**只有第三方解析器看得出来**：我们自己的 `parseSheetRecords()`
   * 是按 sid 匹配、与位置无关的，顺序怎么排都读得出（见台账教训 20）。
   */
  const sheetPrefix = [
    record(RID.BOF, concat([u16(0x0600), u16(BOF_WORKSHEET), u16(0x0dbb), u16(0x07cc), u32(0), u32(6)])),
    ...colInfos,
    record(RID.DIMENSIONS, concat([u32(0), u32(dimensionEnd), u16(0), u16(Math.max(1, columnCount)), u16(0)])),
  ]
  // 先不加 `ROW(0x0208)`：POI 对「只有单元格、没有行头」的 sheet 是接受的
  // （行号在每条单元格记录里自带），加行头是行块缓存优化，不是语法要求。
  const rowRecords = [...headerCells, ...dataCells]
  const sheetSuffix = [
    /**
     * `WINDOW2` 的载荷是 **18 字节**，不是 24。
     *
     * 原来这里是 `u16(0x07be), u16(0), u16(0), u16(0x0040), u32(0), u32(0),
     * u32(0), u16(0), u16(0)` —— 24 字节。**多出的 6 个零**让 POI 直接抛
     * `LeftoverDataException: Initialisation of record 0x23E(WindowTwoRecord)
     * left 6 bytes remaining still to be read`，也就是说**我们写出的每一个
     * `.xls` 都读不回来**。
     *
     * 取证（`poi-5.4.1`，与 JVM 侧同版本，直接从它的 `application.jar` 里抽）：
     *
     * ```
     * POI 自己的模板    WINDOW2 len=18 payload=be0700000000400000000000000000000000
     * 本实现（修前）    WINDOW2 len=24 payload=be0700000000004000000000000000000000000000...(多 6 字节)
     * ```
     *
     * 18 字节就是 **9 个 `u16`**（`be07 0000 0000 4000` 之后全是零），与 POI 的
     * 模板逐字节相同。权威判据用 POI 自己的 `getRecordSize()`：它含 4 字节记录头，
     * `new WindowTwoRecord().getRecordSize() == 22` → 载荷 22 − 4 = **18**。
     * （同法核对其余记录：`BOF` 20−4=16、`DIMENSIONS` 18−4=14，与这里一致。）
     *
     * 为什么自己的读侧一直没发现：`readBiffSheet()` 按「声明长度」跳记录，
     * 多出来的 6 字节被当成这条记录的一部分跳掉了，读出来的内容一个字节不差。
     * **自洽的读写器发现不了自己的长度写错** —— 只有第三方解析器会撞上。
     */
    record(RID.WINDOW2, concat([u16(0x07be), u16(0), u16(0), u16(0x0040), u16(0), u16(0), u16(0), u16(0), u16(0)])),
    record(RID.EOF, new Uint8Array(0)),
  ]
  return concat([...sheetPrefix, ...rowRecords, ...sheetSuffix])
}

/**
 * Excel 的工作表名限制：≤31 字符，不能含 `[]:*?/\\`。
 *
 * 不 sanize 的症状是「契约里的表名带斜杠 → 文件能生成但 Excel 打开时报修复」。
 */
export function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[[\]:*?/\\]/g, '_').trim()
  const trimmed = cleaned.length === 0 ? 'Sheet1' : cleaned
  return trimmed.length > 31 ? trimmed.slice(0, 31) : trimmed
}

/**
 * 读一个 BIFF8 记录流的第一张工作表。
 *
 * 只认**值**：`LABELSST` / `LABEL` / `NUMBER` / `RK` / `MULRK` / `BOOLERR` / `FORMULA`
 * （只取缓存里的数字结果）。单元格文本按 `DataFormatter` 的口径给（整数不带小数点、
 * 小数保留 15 位有效数字），因为上层判据（必填、字典归一、类型强转）要的是
 * 「用户在单元格里看到的字符串」。
 */
export function readBiffSheet(stream: Uint8Array): SheetContent {
  const view = viewOf(stream)
  const sstChunks: Uint8Array[] = []
  let collectingSst = false
  let offset = 0
  let sheetStart = -1
  let sheetEnd = -1
  while (offset + 4 <= stream.length) {
    const rid = readU16(view, offset)
    const length = readU16(view, offset + 2)
    const payloadStart = offset + 4
    const payloadEnd = Math.min(stream.length, payloadStart + length)
    const payload = stream.subarray(payloadStart, payloadEnd)
    if (rid === RID.BOF) {
      // globals 段的 BOF（type = 5）之后才是 sheet 的 BOF（type = 0x10）。
      if (sheetStart < 0 && readU16(view, payloadStart + 2) === BOF_WORKSHEET) {
        sheetStart = offset
      }
    } else if (rid === RID.SST) {
      collectingSst = true
      sstChunks.push(payload)
    } else if (rid === 0x003c && collectingSst) {
      sstChunks.push(payload)
    } else {
      collectingSst = false
      if (rid === RID.EOF && sheetStart >= 0) {
        sheetEnd = payloadEnd
        break
      }
    }
    offset = payloadStart + length
  }
  if (sheetStart < 0) {
    throw new Error('Excel 文件没有工作表')
  }
  const sst = parseSst(sstChunks)
  return parseSheetRecords(stream, sheetStart, sheetEnd < 0 ? stream.length : sheetEnd, sst)
}

/**
 * 读**全部**工作表（含名字与隐藏位）。
 *
 * 为什么需要它：`_import_options` 这张表是**隐藏的、第二张**，而
 * {@link readBiffSheet} 只回第一张。模板/导出的契约断言有一半落在那张表上
 * （下拉选项是「第 i 个带 options 的列」），不读它就等于不验。
 *
 * ## 三处与 `readBiffSheet` 共享、一处不同
 *
 * 共享：`SST` 解析（工作簿级，只有一份）、`parseSheetRecords`、错误文案。
 * 不同：表的位置来自 `BOUNDSHEET.lbPlyPos`（**wb 流内绝对偏移**），不是
 * 「扫到第一个 sheet BOF」。用绝对偏移是唯一可靠的做法 —— `SST` 也可以出现在
 * 第一张表 BOF 之后（分块 `CONTINUE`），靠「扫到 BOF 就停」会把表头算错。
 */
export function readBiffSheets(stream: Uint8Array): WorkbookSheet[] {
  const view = viewOf(stream)
  const entries: { name: string; hidden: boolean; position: number }[] = []
  const sstChunks: Uint8Array[] = []
  let collectingSst = false
  let offset = 0
  while (offset + 4 <= stream.length) {
    const rid = readU16(view, offset)
    const length = readU16(view, offset + 2)
    const payloadStart = offset + 4
    const payloadEnd = Math.min(stream.length, payloadStart + length)
    const payload = stream.subarray(payloadStart, payloadEnd)
    if (rid === RID.BOF) {
      // globals 段的 BOF（type = 5）之后紧跟第一张表的 BOF（type = 0x10）：
      // 到那里 globals 就结束了，`BOUNDSHEET` 全部收齐。
      if (readU16(view, payloadStart + 2) === BOF_WORKSHEET) {
        break
      }
    } else if (rid === RID.BOUNDSHEET) {
      entries.push({
        position: readU32(view, payloadStart),
        hidden: (payload[4] ?? 0) !== 0,
        name: readShortUnicodeString(view, payloadStart + 6),
      })
    } else if (rid === RID.SST) {
      collectingSst = true
      sstChunks.push(payload)
    } else if (rid === 0x003c && collectingSst) {
      sstChunks.push(payload)
    } else {
      collectingSst = false
    }
    offset = payloadStart + length
  }
  if (entries.length === 0) {
    throw new Error('Excel 文件没有工作表')
  }
  const sst = parseSst(sstChunks)
  return entries.map((entry, index) => {
    // 下一张表的起点就是这一张的终点（`lbPlyPos` 单调递增）；最后一张到流尾。
    const end = entries[index + 1]?.position ?? stream.length
    return {
      name: entry.name,
      hidden: entry.hidden,
      content: parseSheetRecords(stream, entry.position, end, sst),
    }
  })
}

/** `ShortXLUnicodeString`：`cch(1) + flags(1) + 字符`（`BOUNDSHEET` 的表名）。 */
function readShortUnicodeString(view: DataView, offset: number): string {
  const chars = view.getUint8(offset)
  const flags = view.getUint8(offset + 1)
  const wide = (flags & 0x01) !== 0
  const source = new Uint8Array(
    view.buffer,
    view.byteOffset + offset + 2,
    chars * (wide ? 2 : 1),
  )
  return wide ? decodeUtf16le(source) : decodeLatin1(source)
}

/**
 * 解析 `SST`：把 `SST` + `CONTINUE` 的**分块**还原成字符串表。
 *
 * ## 为什么要分块而不是先拼成一整块
 *
 * BIFF8 规定：字符数据可以跨越记录边界，但跨越之后 `CONTINUE` 的**第一个字节**
 * 是新的 `flags`（压缩标志会变 —— Excel 在块尾可能切开一个 UTF-16 串，然后
 * 用压缩形态继续写）。先拼再解会把那个 flags 字节当成数据，症状是
 * 「字符串末尾多一个字符」或者干脆整体错位。
 *
 * 所以这里按「当前块还剩几个字节」推进：头不跨界（规范保证），字符数据跨界时
 * 从下一块的第 1 字节读新 flags，再从第 2 字节继续。
 */
function parseSst(chunks: readonly Uint8Array[]): string[] {
  const first = chunks[0]
  if (first === undefined || first.length < 8) {
    return []
  }
  const unique = readU32(viewOf(first), 4)
  const texts: string[] = []
  let chunkIndex = 0
  let offset = 8
  const current = (): Uint8Array | undefined => chunks[chunkIndex]
  const bytesLeft = (): number => (current()?.length ?? 0) - offset
  const advanceChunk = (): boolean => {
    chunkIndex += 1
    offset = 0
    return chunkIndex < chunks.length
  }
  const readByte = (): number => {
    const chunk = current()
    if (chunk === undefined) {
      return 0
    }
    const value = chunk[offset] ?? 0
    offset += 1
    return value
  }
  const readUint16 = (): number => {
    const low = readByte()
    const high = readByte()
    return low | (high << 8)
  }
  const readUint32 = (): number => {
    const a = readByte()
    const b = readByte()
    const c = readByte()
    const d = readByte()
    return ((d << 24) | (c << 16) | (b << 8) | a) >>> 0
  }

  for (let index = 0; index < unique; index += 1) {
    if (bytesLeft() < 3 && !advanceChunk()) {
      break
    }
    const chars = readUint16()
    const flags = readByte()
    const rich = (flags & 0x08) !== 0
    const farEast = (flags & 0x04) !== 0
    const runs = rich ? readUint16() : 0
    if (farEast) {
      readUint32()
    }
    let compressed = (flags & 0x01) === 0
    let text = ''
    let remaining = chars
    while (remaining > 0) {
      const available = bytesLeft()
      if (available <= 0) {
        // 跨界：下一块的第 1 字节是新的 flags。
        if (!advanceChunk()) {
          return texts
        }
        compressed = (readByte() & 0x01) === 0
        continue
      }
      const bytesPerChar = compressed ? 1 : 2
      const take = Math.min(remaining, Math.floor(available / bytesPerChar))
      if (take <= 0) {
        // 只剩 1 字节而当前是 UTF-16：跨界点在半个码元上，理论上不该出现。
        if (!advanceChunk()) {
          return texts
        }
        compressed = (readByte() & 0x01) === 0
        continue
      }
      const chunk = current()
      if (chunk === undefined) {
        return texts
      }
      const body = chunk.subarray(offset, offset + take * bytesPerChar)
      text += compressed ? decodeLatin1(body) : decodeUtf16le(body)
      offset += take * bytesPerChar
      remaining -= take
    }
    // 富文本的 run 表与远东的扩展数据都是定长尾部，越过它们。
    if (runs > 0) {
      skip(runs * 4)
    }
    texts.push(text)
  }
  return texts

  function skip(count: number): void {
    let left = count
    while (left > 0) {
      const available = bytesLeft()
      if (available <= 0) {
        if (!advanceChunk()) {
          return
        }
        continue
      }
      const take = Math.min(left, available)
      offset += take
      left -= take
    }
  }
}

/** 一张表的记录 → {@link SheetContent}。 */
function parseSheetRecords(
  stream: Uint8Array,
  start: number,
  end: number,
  sst: readonly string[],
): SheetContent {
  const view = viewOf(stream)
  const headers = new Map<number, string>()
  const rowsByIndex = new Map<number, Map<number, string>>()
  let offset = start
  while (offset + 4 <= end) {
    const rid = readU16(view, offset)
    const length = readU16(view, offset + 2)
    const at = offset + 4
    if (at + length > end) {
      break
    }
    const put = (row: number, column: number, text: string): void => {
      if (row === 0) {
        headers.set(column, text)
        return
      }
      const existing = rowsByIndex.get(row)
      if (existing === undefined) {
        rowsByIndex.set(row, new Map([[column, text]]))
        return
      }
      existing.set(column, text)
    }
    switch (rid) {
      case RID.LABELSST: {
        const row = readU16(view, at)
        const column = readU16(view, at + 2)
        const index = readU32(view, at + 6)
        put(row, column, sst[index] ?? '')
        break
      }
      case 0x0204: { // LABEL（BIFF5 形态的内联字符串）
        const row = readU16(view, at)
        const column = readU16(view, at + 2)
        put(row, column, readInlineString(view, at + 6))
        break
      }
      case RID.NUMBER: {
        const row = readU16(view, at)
        const column = readU16(view, at + 2)
        put(row, column, formatNumber(readF64(view, at + 6)))
        break
      }
      case 0x027e: { // RK：压缩的数字
        const row = readU16(view, at)
        const column = readU16(view, at + 2)
        put(row, column, formatNumber(decodeRk(readU32(view, at + 6))))
        break
      }
      case 0x00bd: { // MULRK：一行多个 RK
        const row = readU16(view, at)
        const firstColumn = readU16(view, at + 2)
        const count = Math.max(0, (length - 6) / 6)
        for (let index = 0; index < count; index += 1) {
          const base = at + 4 + index * 6
          const rk = readU32(view, base + 2)
          put(row, firstColumn + index, formatNumber(decodeRk(rk)))
        }
        break
      }
      case 0x0205: { // BOOLERR
        const row = readU16(view, at)
        const column = readU16(view, at + 2)
        const value = stream[at + 6] ?? 0
        const isError = (stream[at + 7] ?? 0) !== 0
        put(row, column, isError ? `#ERROR${value}` : value !== 0 ? 'true' : 'false')
        break
      }
      case 0x0006: { // FORMULA：只取缓存结果
        const row = readU16(view, at)
        const column = readU16(view, at + 2)
        const result = readF64(view, at + 6)
        // 字符串结果的公式在 BIFF8 里结果区是 0 + 一个 STRING 记录，这里不追；
        // 数字与布尔能直接取（NaN 表示「不是数字结果」）。
        if (!Number.isNaN(result)) {
          put(row, column, formatNumber(result))
        }
        break
      }
      default:
        break
    }
    offset = at + length
  }
  const rows: SheetRow[] = [...rowsByIndex.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([row, values]) => ({ rowNumber: row + 1, values }))
  return { headers, rows }
}

/** 内联 `XLUnicodeString`（`LABEL` 的形态）。 */
function readInlineString(view: DataView, offset: number): string {
  const chars = readU16(view, offset)
  const flags = view.getUint8(offset + 2)
  const source = new Uint8Array(view.buffer, view.byteOffset + offset + 3, chars * ((flags & 0x01) === 0 ? 1 : 2))
  return (flags & 0x01) === 0 ? decodeLatin1(source) : decodeUtf16le(source)
}

/** `RK` 的四种编码。 */
function decodeRk(raw: number): number {
  const isMultiplyBy100 = (raw & 0x01) !== 0
  const isInteger = (raw & 0x02) !== 0
  let value: number
  if (isInteger) {
    // 高 30 位是有符号整数
    value = raw >> 2
  } else {
    const out = new Uint8Array(8)
    const outView = new DataView(out.buffer)
    // 低 30 位是高 30 位双精度的低位：把它放到 double 的位 34..62
    outView.setUint32(4, (raw & 0xfffffffc) << 0, true)
    value = outView.getFloat64(0, true)
  }
  return isMultiplyBy100 ? value / 100 : value
}

/**
 * 数字 → 文本：`DataFormatter` 的口径。
 *
 * 三条：整数不带小数点（`10` 而不是 `10.0`）、小数原样、日期序列号**不**翻译
 * （没有 `FORMAT` 记录时无法判断格式；契约里的日期列由上层按字符串处理）。
 */
function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return ''
  }
  if (Number.isInteger(value)) {
    return String(value)
  }
  // 去掉 `0.1 + 0.2` 那类二进制尾差，保留 15 位有效数字（double 的十进制回环长度）。
  return String(Number.parseFloat(value.toPrecision(15)))
}

/** BIFF8 魔术字节（`BOF` 记录里 `version = 0x0600`、`type = 0x0005`）。 */
export function looksLikeBiff(source: Uint8Array): boolean {
  return startsWithBytes(source, [0x09, 0x08])
}
