package site.addzero.platform.crud.excel.service

import site.addzero.platform.crud.excel.model.CrudExcelFile
import site.addzero.platform.crud.excel.model.CrudExcelSpec

/** 低代码 Excel 路由操作。 */
interface CrudExcelOperations {
    val spec: CrudExcelSpec

    suspend fun importTemplate(): CrudExcelFile

    suspend fun export(conditions: Map<String, List<String>>): CrudExcelFile

    suspend fun import(
        bytes: ByteArray,
        updateSupport: Boolean,
    ): Int
}
