package site.addzero.platform.crud.excel.model

/** 自定义 Excel 导出数据。 */
data class CrudExcelExportData(
    val rows: List<Map<String, Any?>>,
)
