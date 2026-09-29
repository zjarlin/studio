package site.addzero.platform.crud.excel.model

/** 低代码 Excel 路由配置。 */
data class CrudExcelSpec(
    val importEnabled: Boolean,
    val exportEnabled: Boolean,
    val fileName: String,
    val templateFileName: String,
    val sheetName: String,
    val templateSheetName: String = sheetName,
    val importColumns: List<CrudExcelColumn>,
    val exportColumns: List<CrudExcelColumn>,
    val customImport: Boolean = false,
    val customExport: Boolean = false,
) {
    init {
        require(importEnabled || exportEnabled) { "Excel 至少需要启用导入或导出" }
        require(!customExport || exportEnabled) { "Excel 自定义导出需要启用导出接口" }
        require(!customImport || importEnabled) { "Excel 自定义导入需要启用导入接口" }
        require(sheetName.isNotBlank()) { "Excel 工作表名称不能为空" }
        require(templateSheetName.isNotBlank()) { "Excel 导入模板工作表名称不能为空" }
        require(!importEnabled || importColumns.isNotEmpty()) { "Excel 导入字段不能为空" }
        require(!exportEnabled || exportColumns.isNotEmpty()) { "Excel 导出字段不能为空" }
        importColumns.requireValidColumns("导入")
        exportColumns.requireValidColumns("导出")
    }
}

private fun List<CrudExcelColumn>.requireValidColumns(direction: String) {
    require(map(CrudExcelColumn::propertyName).distinct().size == size) {
        "Excel ${direction}字段不能重复"
    }
    require(map(CrudExcelColumn::title).distinct().size == size) {
        "Excel ${direction}列标题不能重复"
    }
}
