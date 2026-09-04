package site.addzero.platform.crud.excel.service

import site.addzero.platform.crud.excel.model.CrudExcelRawRow
import site.addzero.platform.crud.excel.model.CrudExcelTemplate
import kotlin.reflect.KClass

/** 为关联字段或复合业务字段提供自定义 Excel 导入。 */
interface CrudExcelImportSpi<E : Any> {
    val entityClass: KClass<E>

    suspend fun template(): CrudExcelTemplate

    suspend fun import(
        rows: List<CrudExcelRawRow>,
        updateSupport: Boolean,
    ): Int
}
