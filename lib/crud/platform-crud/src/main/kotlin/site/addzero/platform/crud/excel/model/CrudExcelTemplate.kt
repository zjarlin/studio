package site.addzero.platform.crud.excel.model

/** 自定义 Excel 导入模板。 */
data class CrudExcelTemplate(
    val columns: List<CrudExcelTemplateColumn>,
) {
    init {
        require(columns.isNotEmpty()) { "Excel 导入模板列不能为空" }
        require(columns.all { column -> column.title.isNotBlank() }) { "Excel 导入模板列标题不能为空" }
        require(columns.map(CrudExcelTemplateColumn::title).distinct().size == columns.size) {
            "Excel 导入模板列标题不能重复"
        }
    }
}
