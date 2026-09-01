package site.addzero.platform.crud

/** CRUD Excel 管线内部的工作表列定义。 */
internal data class CrudExcelSheetColumn(
    val title: String,
    val required: Boolean,
    val description: String? = null,
    val example: Any? = null,
    val options: List<String> = emptyList(),
)

internal fun List<CrudExcelColumn>.toImportSheetColumns(
    dictionarySnapshot: CrudExcelDictionarySnapshot,
): List<CrudExcelSheetColumn> = map { column ->
    CrudExcelSheetColumn(
        title = column.title,
        required = column.required,
        description = column.description,
        options = column.dictionaryCode?.let(dictionarySnapshot::labels).orEmpty(),
    )
}

internal fun CrudExcelTemplate.toImportSheetColumns(
    metadataColumns: List<CrudExcelColumn> = emptyList(),
): List<CrudExcelSheetColumn> {
    val metadataByTitle = buildMap {
        metadataColumns.forEach { column -> putIfAbsent(column.title.normalizedExcelTitle(), column) }
    }
    return columns.map { column ->
        val metadata = metadataByTitle[column.title.normalizedExcelTitle()]
        CrudExcelSheetColumn(
            title = column.title,
            required = column.required,
            description = metadata?.description,
            example = column.example,
            options = column.options.normalizedExcelOptions(),
        )
    }
}

internal fun List<CrudExcelColumn>.toExportSheetColumns(
    importColumns: List<CrudExcelSheetColumn>,
): List<CrudExcelSheetColumn> {
    val importByTitle = importColumns.associateBy { column -> column.title.normalizedExcelTitle() }
    return map { column ->
        val importColumn = importByTitle[column.title.normalizedExcelTitle()]
        CrudExcelSheetColumn(
            title = column.title,
            required = importColumn?.required ?: column.required,
            description = column.description ?: importColumn?.description,
            example = importColumn?.example,
            options = importColumn?.options.orEmpty(),
        )
    }
}

internal fun String.normalizedExcelTitle(): String = trim().removePrefix(REQUIRED_HEADER_PREFIX).trim()

private fun List<String>.normalizedExcelOptions(): List<String> =
    map(String::trim).filter(String::isNotEmpty).distinct()
