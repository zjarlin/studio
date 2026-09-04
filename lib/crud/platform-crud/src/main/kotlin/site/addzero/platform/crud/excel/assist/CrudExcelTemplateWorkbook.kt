package site.addzero.platform.crud.excel.assist

import site.addzero.platform.crud.excel.adapter.writeExcelWorkbook
import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.model.CrudExcelTemplate
import site.addzero.platform.crud.excel.model.CrudExcelTemplateColumn

internal fun CrudExcelTemplate.writeWorkbook(
    sheetName: String,
    fileName: String,
    metadataColumns: List<CrudExcelColumn> = emptyList(),
): ByteArray {
    val exampleRow = columns.map(CrudExcelTemplateColumn::example)
    val rows = if (exampleRow.any { value -> value != null }) listOf(exampleRow) else emptyList()
    return writeExcelWorkbook(
        columns = toImportSheetColumns(metadataColumns),
        rows = rows,
        sheetName = sheetName,
        fileName = fileName,
        exampleRow = rows.isNotEmpty(),
    )
}
