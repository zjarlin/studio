package site.addzero.biz.system.user

import site.addzero.biz.system.user.generated.constants.UserConstants.COMMON_STATUS_DICT
import site.addzero.biz.system.user.generated.entity.*
import org.koin.core.annotation.Single
import site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption
import site.addzero.platform.crud.excel.service.CrudExcelDictionarySpi
import site.addzero.platform.crud.excel.model.CrudExcelExportData
import site.addzero.platform.crud.excel.service.CrudExcelExportSpi
import site.addzero.platform.crud.entity.service.CrudPageQuery

/** 生成与旧角色接口一致的排序和字段投影。 */
@Single
class SystemRoleExcelExportImpl(
    private val dictionaryProvider: CrudExcelDictionarySpi,
) : CrudExcelExportSpi<SystemRole> {
    override val entityClass = SystemRole::class

    override suspend fun load(
        query: CrudPageQuery<SystemRole>,
        conditions: Map<String, List<String>>,
    ): CrudExcelExportData {
        val roles = query.page(1, -1, conditions).list
        val statusOptions = dictionaryProvider.findOptions(setOf(COMMON_STATUS_DICT))[COMMON_STATUS_DICT]
            .orEmpty()
            .associateBy(CrudExcelDictionaryOption::value)
        return CrudExcelExportData(
            rows = roles.map { role -> role.toExportRow(statusOptions) },
        )
    }
}

private fun SystemRole.toExportRow(
    statusOptions: Map<String, CrudExcelDictionaryOption>,
): Map<String, Any?> = mapOf(
    "code" to code,
    "sort" to sort,
    "name" to name,
    "status" to (statusOptions[status.toString()]?.label ?: status),
    "type" to type,
    "dataScope" to dataScope,
)
