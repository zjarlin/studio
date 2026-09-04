package site.addzero.platform.crud.excel.service

import site.addzero.platform.crud.entity.service.CrudPageQuery
import site.addzero.platform.crud.excel.model.CrudExcelExportData
import kotlin.reflect.KClass

/** 按实体类型提供关联字段或派生字段的 Excel 导出投影。 */
interface CrudExcelExportSpi<E : Any> {
    val entityClass: KClass<E>

    suspend fun load(
        query: CrudPageQuery<E>,
        conditions: Map<String, List<String>>,
    ): CrudExcelExportData
}
