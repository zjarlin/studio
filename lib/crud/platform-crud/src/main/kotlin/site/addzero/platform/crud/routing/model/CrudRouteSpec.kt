package site.addzero.platform.crud.routing.model

import tools.jackson.databind.ObjectMapper
import site.addzero.platform.crud.entity.service.CrudOperations
import site.addzero.platform.crud.excel.service.CrudExcelOperations
import site.addzero.platform.crud.routing.enums.CrudRouteOperation
import kotlin.reflect.KClass

data class CrudRouteSpec<E : Any>(
    val path: String,
    val entityClass: KClass<E>,
    val operations: CrudOperations<E>,
    val objectMapper: ObjectMapper,
    val enabledOperations: Set<CrudRouteOperation> = CrudRouteOperation.entries.toSet(),
    val excelOperations: CrudExcelOperations? = null,
    val authenticated: Boolean = true,
)
