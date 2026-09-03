package site.addzero.platform.crud

import org.apache.poi.hssf.usermodel.HSSFWorkbook
import org.apache.poi.ss.usermodel.BorderStyle
import org.apache.poi.ss.usermodel.Cell
import org.apache.poi.ss.usermodel.CellStyle
import org.apache.poi.ss.usermodel.DataFormatter
import org.apache.poi.ss.usermodel.DataValidation
import org.apache.poi.ss.usermodel.FillPatternType
import org.apache.poi.ss.usermodel.Font
import org.apache.poi.ss.usermodel.HorizontalAlignment
import org.apache.poi.ss.usermodel.IndexedColors
import org.apache.poi.ss.usermodel.Sheet
import org.apache.poi.ss.usermodel.VerticalAlignment
import org.apache.poi.ss.usermodel.Workbook
import org.apache.poi.ss.usermodel.WorkbookFactory
import org.apache.poi.ss.util.CellRangeAddress
import org.apache.poi.ss.util.CellRangeAddressList
import org.apache.poi.ss.util.CellReference
import org.apache.poi.xssf.usermodel.XSSFWorkbook
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.math.BigDecimal
import java.math.BigInteger
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.util.Locale

internal data class ExcelSheetRow(
    val rowNumber: Int,
    val values: Map<Int, String>,
)

internal data class ExcelSheetContent(
    val headers: Map<Int, String>,
    val rows: List<ExcelSheetRow>,
)

internal fun readExcelSheet(bytes: ByteArray): ExcelSheetContent {
    require(bytes.isNotEmpty()) { "Excel 文件不能为空" }
    return try {
        ByteArrayInputStream(bytes).use { input ->
            WorkbookFactory.create(input).use(Workbook::readFirstSheet)
        }
    } catch (cause: IllegalArgumentException) {
        if (cause.message.orEmpty().startsWith("Excel ")) {
            throw cause
        }
        throw IllegalArgumentException("Excel 文件解析失败，请确认文件是有效的 .xls 或 .xlsx 文件", cause)
    } catch (cause: Exception) {
        throw IllegalArgumentException("Excel 文件解析失败，请确认文件是有效的 .xls 或 .xlsx 文件", cause)
    }
}

internal fun writeExcelWorkbook(
    columns: List<CrudExcelSheetColumn>,
    rows: List<List<Any?>>,
    sheetName: String,
    fileName: String,
    exampleRow: Boolean = false,
): ByteArray = createExcelWorkbook(fileName).use { workbook ->
    val dataSheet = workbook.createSheet(sheetName)
    val lastDataRow = maxOf(EXCEL_DATA_LAST_ROW, rows.size)
    dataSheet.writeRows(workbook, columns, rows, lastDataRow, exampleRow)
    workbook.addValidations(dataSheet, columns, lastDataRow)
    ByteArrayOutputStream().use { output ->
        workbook.write(output)
        output.toByteArray()
    }
}

private fun Workbook.readFirstSheet(): ExcelSheetContent {
    require(numberOfSheets > 0) { "Excel 文件没有工作表" }
    val sheet = getSheetAt(0)
    val formatter = DataFormatter(Locale.ROOT)
    val evaluator = creationHelper.createFormulaEvaluator()
    val headerRow = sheet.getRow(0)
    val columnCount = headerRow?.lastCellNum?.toInt()?.coerceAtLeast(0) ?: 0
    val headers = (0 until columnCount).associateWith { columnIndex ->
        headerRow?.getCell(columnIndex)?.let { cell -> formatter.formatCellValue(cell, evaluator) }.orEmpty()
    }
    val rows = (1..sheet.lastRowNum).map { rowIndex ->
        val row = sheet.getRow(rowIndex)
        val values = (0 until columnCount).associateWith { columnIndex ->
            row?.getCell(columnIndex)?.let { cell -> formatter.formatCellValue(cell, evaluator) }.orEmpty()
        }
        ExcelSheetRow(rowIndex + 1, values)
    }
    return ExcelSheetContent(headers, rows)
}

private fun createExcelWorkbook(fileName: String): Workbook =
    if (fileName.endsWith(".xls", ignoreCase = true)) HSSFWorkbook() else XSSFWorkbook()

private fun Sheet.writeRows(
    workbook: Workbook,
    columns: List<CrudExcelSheetColumn>,
    rows: List<List<Any?>>,
    lastDataRow: Int,
    exampleRow: Boolean,
) {
    val styles = ExcelWorkbookStyles(workbook)
    val headerRow = createRow(0)
    headerRow.heightInPoints = HEADER_ROW_HEIGHT
    columns.forEachIndexed { columnIndex, column ->
        val cell = headerRow.createCell(columnIndex)
        val header = if (column.required) REQUIRED_HEADER_PREFIX + column.title else column.title
        val richText = workbook.creationHelper.createRichTextString(header)
        richText.applyFont(0, header.length, styles.headerFont)
        if (column.required) {
            richText.applyFont(0, REQUIRED_HEADER_PREFIX.length, styles.requiredHeaderFont)
        }
        cell.setCellValue(richText)
        cell.cellStyle = styles.header
        cell.addComment(workbook, columnIndex, column)
    }
    (1..lastDataRow).forEach { rowIndex ->
        val row = createRow(rowIndex)
        val values = rows.getOrNull(rowIndex - 1).orEmpty()
        columns.forEachIndexed { columnIndex, column ->
            val cell = row.createCell(columnIndex)
            cell.cellStyle = when {
                exampleRow && rowIndex == 1 -> styles.example
                column.required -> styles.requiredData
                column.options.isNotEmpty() -> styles.optionalDropdownData
                else -> styles.optionalData
            }
            values.getOrNull(columnIndex)?.let(cell::writeValue)
        }
    }
    createFreezePane(0, 1)
    if (columns.isNotEmpty()) {
        setAutoFilter(CellRangeAddress(0, 0, 0, columns.lastIndex))
    }
    columns.forEachIndexed { columnIndex, column ->
        setColumnWidth(columnIndex, calculateColumnWidth(column, rows, columnIndex))
    }
}

private fun Cell.writeValue(value: Any) {
    when (value) {
        is Boolean -> setCellValue(value)
        is Long -> setCellValue(value.toString())
        is BigInteger -> setCellValue(value.toString())
        is BigDecimal -> setCellValue(value.toPlainString())
        is Number -> setCellValue(value.toDouble())
        is LocalDateTime -> setCellValue(value.toString())
        is LocalDate -> setCellValue(value.toString())
        is LocalTime -> setCellValue(value.toString())
        is Enum<*> -> setCellValue(value.name)
        else -> setCellValue(value.toString())
    }
}

private fun Workbook.addValidations(
    dataSheet: Sheet,
    columns: List<CrudExcelSheetColumn>,
    lastDataRow: Int,
) {
    val dropdowns = columns.mapIndexedNotNull { columnIndex, column ->
        column.options.normalizedOptions()
            .takeIf { options -> options.isNotEmpty() }
            ?.let { options -> Triple(columnIndex, column, options) }
    }
    val optionSheet = dropdowns.takeIf { values -> values.isNotEmpty() }
        ?.let { createSheet(IMPORT_DROPDOWN_OPTION_SHEET) }
    dropdowns.forEachIndexed { optionColumnIndex, (dataColumnIndex, column, options) ->
        val targetSheet = checkNotNull(optionSheet)
        options.forEachIndexed { rowIndex, option ->
            val row = targetSheet.getRow(rowIndex) ?: targetSheet.createRow(rowIndex)
            row.createCell(optionColumnIndex).setCellValue(option)
        }
        val optionColumnName = CellReference.convertNumToColString(optionColumnIndex)
        val rangeName = createName().apply {
            nameName = "excel_options_$optionColumnIndex"
            refersToFormula = "'$IMPORT_DROPDOWN_OPTION_SHEET'!\$$optionColumnName\$1:\$$optionColumnName\$${options.size}"
        }
        val validation = dataSheet.dataValidationHelper.createValidation(
            dataSheet.dataValidationHelper.createFormulaListConstraint(rangeName.nameName),
            CellRangeAddressList(EXCEL_DATA_FIRST_ROW, lastDataRow, dataColumnIndex, dataColumnIndex),
        )
        validation.errorStyle = DataValidation.ErrorStyle.STOP
        validation.emptyCellAllowed = !column.required
        validation.createErrorBox(VALIDATION_ERROR_TITLE, "请选择下拉列表中的值")
        validation.showErrorBox = true
        validation.createPromptBox(VALIDATION_PROMPT_TITLE, column.validationPrompt())
        validation.showPromptBox = true
        validation.suppressDropDownArrow = false
        dataSheet.addValidationData(validation)
    }
    columns.forEachIndexed { columnIndex, column ->
        if (!column.required || column.options.isNotEmpty()) {
            return@forEachIndexed
        }
        val columnName = CellReference.convertNumToColString(columnIndex)
        val validation = dataSheet.dataValidationHelper.createValidation(
            dataSheet.dataValidationHelper.createCustomConstraint("LEN(TRIM(${columnName}2))>0"),
            CellRangeAddressList(EXCEL_DATA_FIRST_ROW, lastDataRow, columnIndex, columnIndex),
        )
        validation.errorStyle = DataValidation.ErrorStyle.STOP
        validation.emptyCellAllowed = false
        validation.createErrorBox(VALIDATION_ERROR_TITLE, "必填单元格不能为空")
        validation.showErrorBox = true
        validation.createPromptBox(VALIDATION_PROMPT_TITLE, column.validationPrompt())
        validation.showPromptBox = true
        dataSheet.addValidationData(validation)
    }
    optionSheet?.let { sheet -> setSheetHidden(getSheetIndex(sheet), true) }
}

private fun Cell.addComment(workbook: Workbook, columnIndex: Int, column: CrudExcelSheetColumn) {
    val helper = workbook.creationHelper
    val anchor = helper.createClientAnchor().apply {
        setCol1(columnIndex)
        setCol2(columnIndex + COMMENT_WIDTH_COLUMNS)
        row1 = 0
        row2 = COMMENT_HEIGHT_ROWS
    }
    cellComment = sheet.createDrawingPatriarch().createCellComment(anchor).apply {
        string = helper.createRichTextString(column.commentText())
        author = COMMENT_AUTHOR
    }
}

private fun CrudExcelSheetColumn.commentText(): String = buildList {
    add(if (required) "必填" else "选填")
    description?.trim()?.takeIf(String::isNotEmpty)?.let { add("字段说明：$it") }
    example?.toString()?.trim()?.takeIf(String::isNotEmpty)?.let { add("填写示例：$it") }
    if (options.isNotEmpty()) add("该列支持下拉选择")
}.joinToString("\n")

private fun CrudExcelSheetColumn.validationPrompt(): String = commentText().take(MAX_VALIDATION_PROMPT_LENGTH)

private fun List<String>.normalizedOptions(): List<String> =
    map(String::trim).filter(String::isNotEmpty).distinct()

private fun calculateColumnWidth(
    column: CrudExcelSheetColumn,
    rows: List<List<Any?>>,
    columnIndex: Int,
): Int {
    val contentWidth = rows.asSequence()
        .take(COLUMN_WIDTH_SAMPLE_SIZE)
        .mapNotNull { row -> row.getOrNull(columnIndex)?.toString() }
        .fold(column.title.displayWidth()) { current, value -> maxOf(current, value.displayWidth()) }
    val characters = (contentWidth + COLUMN_WIDTH_PADDING).coerceIn(MIN_COLUMN_WIDTH, MAX_COLUMN_WIDTH)
    return characters * EXCEL_COLUMN_WIDTH_UNIT
}

private fun String.displayWidth(): Int = sumOf { character -> if (character.code > ASCII_LAST_CODE_POINT) 2 else 1 }

private class ExcelWorkbookStyles(workbook: Workbook) {
    val headerFont = workbook.createFont().apply {
        bold = true
        color = IndexedColors.WHITE.index
    }
    val requiredHeaderFont: Font = workbook.createFont().apply {
        bold = true
        color = IndexedColors.RED.index
    }
    val header: CellStyle = workbook.createCellStyle().apply {
        setFont(headerFont)
        fillForegroundColor = IndexedColors.DARK_BLUE.index
        fillPattern = FillPatternType.SOLID_FOREGROUND
        alignment = HorizontalAlignment.CENTER
        verticalAlignment = VerticalAlignment.CENTER
        wrapText = true
        setThinBorders()
    }
    val requiredData: CellStyle = workbook.createDataStyle(IndexedColors.LIGHT_YELLOW, IndexedColors.BLACK)
    val optionalDropdownData: CellStyle = workbook.createDataStyle(IndexedColors.LIGHT_GREEN, IndexedColors.BLACK)
    val optionalData: CellStyle = workbook.createDataStyle(IndexedColors.WHITE, IndexedColors.BLACK)
    val example: CellStyle = workbook.createDataStyle(IndexedColors.GREY_25_PERCENT, IndexedColors.BLUE)
}

private fun Workbook.createDataStyle(fillColor: IndexedColors, fontColor: IndexedColors): CellStyle {
    val dataFont = createFont().apply { color = fontColor.index }
    return createCellStyle().apply {
        setFont(dataFont)
        fillForegroundColor = fillColor.index
        fillPattern = FillPatternType.SOLID_FOREGROUND
        verticalAlignment = VerticalAlignment.CENTER
        wrapText = true
        setThinBorders(IndexedColors.GREY_25_PERCENT.index)
    }
}

private fun CellStyle.setThinBorders(color: Short? = null) {
    borderTop = BorderStyle.THIN
    borderRight = BorderStyle.THIN
    borderBottom = BorderStyle.THIN
    borderLeft = BorderStyle.THIN
    color?.let { borderColor ->
        topBorderColor = borderColor
        rightBorderColor = borderColor
        bottomBorderColor = borderColor
        leftBorderColor = borderColor
    }
}

internal const val IMPORT_DROPDOWN_OPTION_SHEET = "_import_options"
private const val EXCEL_DATA_FIRST_ROW = 1
private const val EXCEL_DATA_LAST_ROW = 1000
private const val EXCEL_COLUMN_WIDTH_UNIT = 256
private const val MIN_COLUMN_WIDTH = 12
private const val MAX_COLUMN_WIDTH = 40
private const val COLUMN_WIDTH_PADDING = 2
private const val COLUMN_WIDTH_SAMPLE_SIZE = 200
private const val ASCII_LAST_CODE_POINT = 127
private const val COMMENT_WIDTH_COLUMNS = 3
private const val COMMENT_HEIGHT_ROWS = 5
private const val COMMENT_AUTHOR = "系统"
private const val VALIDATION_ERROR_TITLE = "输入错误"
private const val VALIDATION_PROMPT_TITLE = "填写提示"
private const val MAX_VALIDATION_PROMPT_LENGTH = 255
private const val HEADER_ROW_HEIGHT = 28f
