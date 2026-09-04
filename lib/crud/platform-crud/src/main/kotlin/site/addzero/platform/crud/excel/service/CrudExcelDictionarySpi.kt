package site.addzero.platform.crud.excel.service

import site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption

/** 按请求提供 Excel 导入、导出所需的实时字典快照。 */
interface CrudExcelDictionarySpi {
    suspend fun findOptions(codes: Set<String>): Map<String, List<CrudExcelDictionaryOption>>
}
