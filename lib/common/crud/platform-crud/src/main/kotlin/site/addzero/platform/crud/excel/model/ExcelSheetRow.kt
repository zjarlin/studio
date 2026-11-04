package site.addzero.platform.crud.excel.model

internal data class ExcelSheetRow(
    val rowNumber: Int,
    val values: Map<Int, String>,
)
