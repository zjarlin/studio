package site.addzero.platform.crud.excel.model

/** Excel 列元数据。 */
data class CrudExcelColumn(
    val propertyName: String,
    val title: String,
    val required: Boolean,
    val type: String,
    val format: String? = null,
    val dictionaryCode: String? = null,
    val description: String? = null,
)
