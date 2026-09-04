package site.addzero.platform.crud.excel.model

/** 待响应的 Excel 文件。 */
data class CrudExcelFile(
    val fileName: String,
    val bytes: ByteArray,
)
