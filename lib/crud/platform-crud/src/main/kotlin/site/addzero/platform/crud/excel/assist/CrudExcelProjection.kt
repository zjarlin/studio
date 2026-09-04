package site.addzero.platform.crud.excel.assist

import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.model.CrudExcelExportData

internal fun CrudExcelExportData.resolveRows(columns: List<CrudExcelColumn>): List<List<Any?>> {
    val propertyNames = columns.mapTo(linkedSetOf(), CrudExcelColumn::propertyName)
    return rows.mapIndexed { index, row ->
        val missing = propertyNames - row.keys
        val extra = row.keys - propertyNames
        require(missing.isEmpty() && extra.isEmpty()) {
            buildString {
                append("Excel 自定义导出第 ${index + 1} 行字段与元数据不一致")
                if (missing.isNotEmpty()) {
                    append("，缺少：${missing.joinToString()}")
                }
                if (extra.isNotEmpty()) {
                    append("，多余：${extra.joinToString()}")
                }
            }
        }
        columns.map { column -> row[column.propertyName] }
    }
}
