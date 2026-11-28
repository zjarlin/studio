/**
 * **工作簿总入口**：按扩展名 / 魔术字节分发到 `.xls` 或 `.xlsx` 编解码器。
 *
 * ## 为什么判据是「魔术字节优先，扩展名兜底」
 *
 * 用户上传的文件名**不可信**：把 `.xlsx` 改名成 `.xls` 再上传是常见操作
 * （从浏览器下载回来后改名），而 JVM 侧走的是 POI 的 `WorkbookFactory.create(InputStream)`——
 * 它**只看内容**，不看文件名。所以这里也只看内容：
 *
 * | 开头字节 | 判定 |
 * | --- | --- |
 * | `D0 CF 11 E0 A1 B1 1A E1` | OLE2 → `.xls`（BIFF8） |
 * | `50 4B 03 04` | ZIP → `.xlsx` |
 * | 其它 / 太短 | 抛 `Excel 文件解析失败，请确认文件是有效的 .xls 或 .xlsx 文件` |
 *
 * 扩展名只在「写」侧用（决定产出哪种容器），因为写侧没有内容可看。
 *
 * ## 错误文案是契约（逐字照抄 `ExcelWorkbook.kt`）
 *
 * | 场景 | 文案 |
 * | --- | --- |
 * | 0 字节 | `Excel 文件不能为空` |
 * | 解析失败 | `Excel 文件解析失败，请确认文件是有效的 .xls 或 .xlsx 文件` |
 * | 没有工作表 | `Excel 文件没有工作表` |
 *
 * 第二条**吞掉**底层的具体原因（POI 那边也是 `catch (Exception)` 一把抓）：
 * 把 `Invalid header signature` 这种东西透出去等于给探测者一份格式指纹。
 * 但底层原因不能丢 —— 它进 `cause`，由 `console.error` 落到服务日志。
 */
import { readCfb, workbookStreamOf, writeCfb } from './cfb.ts'
import { readBiffSheet, readBiffSheets, writeBiffStream } from './biff.ts'
import { readXlsx, readXlsxSheets, writeXlsx } from './xlsx.ts'
import { startsWithBytes } from './bytes.ts'
import type { SheetContent, SheetSpec, WorkbookSheet } from './sheet.ts'

/** 空文件。 */
export const EXCEL_EMPTY_MESSAGE = 'Excel 文件不能为空'
/** 解析失败（吞掉具体原因）。 */
export const EXCEL_PARSE_MESSAGE = 'Excel 文件解析失败，请确认文件是有效的 .xls 或 .xlsx 文件'
/** 没有工作表。 */
export const EXCEL_NO_SHEET_MESSAGE = 'Excel 文件没有工作表'

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]

/**
 * 读一张工作表（第一张）。
 *
 * 抛错时的行为照抄 Kotlin：`IllegalArgumentException` 的文案**原样**上抛，
 * 其它异常统一成 {@link EXCEL_PARSE_MESSAGE}。这里的实现等价：`Excel 文件…`
 * 开头的消息原样抛，其余包成 {@link EXCEL_PARSE_MESSAGE}。
 */
export function readWorkbookSheet(bytes: Uint8Array): SheetContent {
  if (bytes.length === 0) {
    throw new Error(EXCEL_EMPTY_MESSAGE)
  }
  try {
    if (startsWithBytes(bytes, OLE2_MAGIC)) {
      const streams = readCfb(bytes)
      const stream = workbookStreamOf(streams)
      if (stream === undefined) {
        throw new Error(EXCEL_NO_SHEET_MESSAGE)
      }
      return readBiffSheet(stream)
    }
    if (startsWithBytes(bytes, ZIP_MAGIC)) {
      return readXlsx(bytes)
    }
    throw new Error(EXCEL_PARSE_MESSAGE)
  } catch (cause) {
    // 已经是契约文案的错（空文件 / 没有工作表）原样上抛；其余统一成「解析失败」。
    if (cause instanceof Error && cause.message.startsWith('Excel ')) {
      throw cause
    }
    throw new Error(EXCEL_PARSE_MESSAGE, { cause })
  }
}

/**
 * 读**全部**工作表（名字 + 隐藏位 + 内容）。
 *
 * 与 {@link readWorkbookSheet} 的关系：那一个是**导入判据**的入口（只认第一张，
 * 因为用户上传的文件只需要第一张），这一个给「验证产物形状」的调用方用 ——
 * 模板/导出附带的 `_import_options` 是**隐藏的第二张**，不读它就等于没验
 * 「下拉选项落在哪一列」。
 *
 * 错误**不**统一成 {@link EXCEL_PARSE_MESSAGE}：调用方都是自家测试或一次性
 * 核对工具，底层原因（缺 `xl/workbook.xml`、`BOUNDSHEET` 越界）比一句
 * 「解析失败」有用得多。对外协议那条路径仍然走 {@link readWorkbookSheet}。
 */
export function readWorkbookSheets(bytes: Uint8Array): WorkbookSheet[] {
  if (bytes.length === 0) {
    throw new Error(EXCEL_EMPTY_MESSAGE)
  }
  if (startsWithBytes(bytes, OLE2_MAGIC)) {
    const stream = workbookStreamOf(readCfb(bytes))
    if (stream === undefined) {
      throw new Error(EXCEL_NO_SHEET_MESSAGE)
    }
    return readBiffSheets(stream)
  }
  if (startsWithBytes(bytes, ZIP_MAGIC)) {
    return readXlsxSheets(bytes)
  }
  throw new Error(EXCEL_PARSE_MESSAGE)
}

/**
 * 写一个工作簿：按 `fileName` 的后缀决定容器。
 *
 * 后缀判据与 Kotlin `createExcelWorkbook(fileName)` 一致：`.xls` → BIFF8，
 * 其余（含无后缀）→ `.xlsx`。**大小写不敏感**（契约里两个后缀都存在：
 * `post.xls` 与将来的 `.xlsx`）。
 */
export function writeWorkbook(fileName: string, sheets: readonly SheetSpec[]): Uint8Array {
  if (fileName.toLowerCase().endsWith('.xls')) {
    const streams = writeBiffStream(sheets)
    return writeCfb(streams)
  }
  return writeXlsx(sheets)
}
