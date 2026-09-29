package site.addzero.platform.crud.excel.model

internal data class ExcelSheetContent(
    val headers: Map<Int, String>,
    val rows: List<ExcelSheetRow>,
)
