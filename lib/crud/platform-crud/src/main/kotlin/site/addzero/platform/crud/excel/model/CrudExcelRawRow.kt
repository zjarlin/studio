package site.addzero.platform.crud.excel.model

/** 自定义 Excel 导入的原始数据行。 */
data class CrudExcelRawRow(
    val rowNumber: Int,
    val values: Map<String, String>,
)
