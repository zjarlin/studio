package site.addzero.platform.crud.routing.model

/** 解析后的 CRUD Excel 上传内容。 */
internal data class CrudExcelUpload(
    val bytes: ByteArray,
    val updateSupport: Boolean,
)
