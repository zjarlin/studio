package site.addzero.platform.crud.excel.assist

import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.excel.adapter.readExcelSheet
import site.addzero.platform.crud.excel.model.CrudExcelRawRow
import site.addzero.platform.crud.excel.model.CrudExcelTemplate
import site.addzero.platform.crud.excel.model.CrudExcelTemplateColumn
import site.addzero.platform.crud.excel.model.ExcelSheetContent

/** 按自定义模板读取 Excel 原始行。 */
fun readCrudExcelRows(bytes: ByteArray, template: CrudExcelTemplate): List<CrudExcelRawRow> {
    if (bytes.isEmpty()) {
        throw ValidationException("Excel 文件不能为空")
    }
    return try {
        readValidatedRows(
            content = readExcelSheet(bytes),
            knownTitles = template.columns.mapTo(linkedSetOf(), CrudExcelTemplateColumn::title),
            requiredTitles = template.columns.filter(CrudExcelTemplateColumn::required)
                .mapTo(linkedSetOf(), CrudExcelTemplateColumn::title),
            mismatchMessage = "Excel 表头与当前导入模板不匹配",
        )
    } catch (cause: IllegalArgumentException) {
        throw ValidationException(cause.message ?: "Excel 数据格式错误")
    }
}

internal fun readValidatedRows(
    content: ExcelSheetContent,
    knownTitles: Set<String>,
    requiredTitles: Set<String>,
    mismatchMessage: String,
): List<CrudExcelRawRow> {
    val headers = content.headers.mapValues { (_, value) ->
        value.trim().removePrefix(REQUIRED_HEADER_PREFIX)
    }
    val duplicateHeaders = headers.values.filter(String::isNotEmpty)
        .groupingBy { title -> title }
        .eachCount()
        .filterValues { count -> count > 1 }
        .keys
    require(duplicateHeaders.isEmpty()) {
        "Excel 表头重复：${duplicateHeaders.joinToString()}"
    }
    val titlesByIndex = headers.mapNotNull { (index, title) ->
        title.takeIf(knownTitles::contains)?.let { knownTitle -> index to knownTitle }
    }.toMap()
    require(titlesByIndex.isNotEmpty()) { mismatchMessage }
    val missingHeaders = requiredTitles - headers.values.toSet()
    require(missingHeaders.isEmpty()) {
        "Excel 缺少必填表头：${missingHeaders.joinToString()}"
    }
    return content.rows.mapNotNull { row ->
        val values = row.values.mapNotNull { (index, rawValue) ->
            val value = rawValue.trim().takeIf(String::isNotEmpty) ?: return@mapNotNull null
            titlesByIndex[index]?.let { title -> title to value }
        }.toMap()
        if (values.isEmpty()) {
            return@mapNotNull null
        }
        val missingValues = requiredTitles - values.keys
        require(missingValues.isEmpty()) {
            "Excel 第${row.rowNumber}行必填字段不能为空：${missingValues.joinToString()}"
        }
        CrudExcelRawRow(row.rowNumber, values)
    }
}

internal const val REQUIRED_HEADER_PREFIX = "*"
