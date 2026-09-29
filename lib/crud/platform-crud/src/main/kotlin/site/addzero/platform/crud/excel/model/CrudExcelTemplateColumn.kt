package site.addzero.platform.crud.excel.model

/** 自定义 Excel 导入模板列。 */
data class CrudExcelTemplateColumn(
    val title: String,
    val required: Boolean = false,
    val example: Any? = null,
    val options: List<String> = emptyList(),
)
