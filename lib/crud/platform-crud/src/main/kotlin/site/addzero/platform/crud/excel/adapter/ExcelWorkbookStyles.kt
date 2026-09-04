package site.addzero.platform.crud.excel.adapter

import org.apache.poi.ss.usermodel.BorderStyle
import org.apache.poi.ss.usermodel.CellStyle
import org.apache.poi.ss.usermodel.FillPatternType
import org.apache.poi.ss.usermodel.Font
import org.apache.poi.ss.usermodel.HorizontalAlignment
import org.apache.poi.ss.usermodel.IndexedColors
import org.apache.poi.ss.usermodel.VerticalAlignment
import org.apache.poi.ss.usermodel.Workbook

internal class ExcelWorkbookStyles(workbook: Workbook) {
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
