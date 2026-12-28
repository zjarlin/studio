/**
 * **Excel 能力**（平台级，与 Kotlin `platform-crud/excel` 同名同位）。
 *
 * 三个旧协议端点（`export-excel` / `get-import-template` / `import`）的实现底座：
 *
 * ```
 * 契约 excel 段（spec.ts）
 *   ↓
 * 工作表形状（sheet.ts） ←→ 容器与编码（cfb / biff / zip / xlsx / xml）
 *   ↓
 * CRUD 语义（operations.ts：模板 / 导出 / 导入）
 *   ↓
 * 协议翻译（route.ts：两个响应头 / 6 步上传判据 / 导出条件 / 错误翻 400）
 * ```
 *
 * ## 为什么在 `system-api` 而不是某个功能包
 *
 * 与 `lowcode-contract.ts` / `legacy-body.ts` 同一条理由：这套能力服务**任何**
 * 低代码模型（岗位、角色、用户、四张日志表、IoT 设备…），它的输入是契约表的
 * `excel` 段，不是某张表的业务。放进 `system-post` 会让 `system-logger` 为了导出
 * 日志去依赖岗位包，而 `system-logger` 与 `system-post` 之间不允许互相依赖
 * （`feature-package-check`）。
 *
 * ## 依赖方向
 *
 * 本目录**不** import `@zjarlin/tgm-ext`：导出/导入要访问库，但那是通过
 * {@link ExcelRowSource} / {@link ExcelRowSink} 两个回调从外面传进来的。
 * 于是这一层可以被任何宿主复用（将来的运行期报表、命令行导出工具）。
 *
 * 唯一的运行时依赖是 `node:zlib`（`.xlsx` 的 deflate），那是 Bun / Node 自带能力。
 */
export {
  bytes,
  concat,
  decodeLatin1,
  decodeUtf16le,
  decodeUtf8,
  indexOfBytes,
  readF64,
  readU16,
  readU32,
  startsWithBytes,
  utf8,
  utf16le,
  viewOf,
} from './bytes.ts'
export { readCfb, workbookStreamOf, writeCfb, type CfbStream } from './cfb.ts'
export { crc32, readZip, writeZip, zipEntryOf, type ZipEntry } from './zip.ts'
export { cellReferenceOf, columnNameOf, readXlsx, readXlsxSheets, writeXlsx } from './xlsx.ts'
export {
  childOf,
  childrenOf,
  encodeXmlAttribute,
  encodeXmlText,
  findDescendant,
  localNameOf,
  parseXml,
  type XmlElement,
} from './xml.ts'
export {
  ExcelRowLimitError,
  looksLikeBiff,
  readBiffSheet,
  readBiffSheets,
  sanitizeSheetName,
  writeBiffStream,
} from './biff.ts'
export {
  columnWidthsOf,
  displayWidthOf,
  XLS_EXTENSION,
  XLSX_EXTENSION,
  type SheetCell,
  type SheetContent,
  type SheetRow,
  type SheetSpec,
  type WorkbookSheet,
} from './sheet.ts'
export {
  EXCEL_EMPTY_MESSAGE,
  EXCEL_NO_SHEET_MESSAGE,
  EXCEL_PARSE_MESSAGE,
  readWorkbookSheet,
  readWorkbookSheets,
  writeWorkbook,
} from './workbook.ts'
export {
  excelSpecOf,
  excelTitleOf,
  toExcelFileName,
  type ExcelColumnSpec,
  type ExcelSpec,
} from './spec.ts'
export {
  excelExportConditionsOf,
  excelFileResponse,
  excelUploadOf,
  lenientQueryBooleanOf,
  MAX_EXCEL_FILE_BYTES,
  strictFormBooleanOf,
  withExcelValidation,
  type ExcelUpload,
} from './route.ts'
export {
  convertRow,
  convertValue,
  CUSTOM_IMPORT_MISMATCH_MESSAGE,
  dateTimeTextOf,
  dictionaryCellOf,
  ExcelDictionarySnapshot,
  ExcelValidationError,
  exportCellOf,
  exportExcel,
  IMPORT_OPTIONS_SHEET,
  importExcel,
  importTemplate,
  mergeByTitle as mergePlanColumnsByTitle,
  normalizedTitle,
  planColumnToTemplate,
  plainCellOf,
  planOf,
  readValidatedRows,
  templateWidthsOf,
  type DictionaryOption,
  type ExcelDictionarySource,
  type ExcelFile,
  type ExcelPlan,
  type ExcelRowSink,
  type ExcelRowSource,
  type PlanColumn,
  type TemplateColumn,
} from './operations.ts'
