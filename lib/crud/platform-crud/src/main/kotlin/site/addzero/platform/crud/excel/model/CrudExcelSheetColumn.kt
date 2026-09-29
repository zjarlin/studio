package site.addzero.platform.crud.excel.model

/** CRUD Excel 管线内部的工作表列定义。 */
internal data class CrudExcelSheetColumn(
    val title: String,
    val required: Boolean,
    val description: String? = null,
    val example: Any? = null,
    val options: List<String> = emptyList(),
)
