package site.addzero.biz.system.user

import site.addzero.biz.system.user.generated.constants.UserConstants.COMMON_STATUS_DICT
import site.addzero.biz.system.user.generated.entity.*
import org.koin.core.annotation.Single
import site.addzero.platform.crud.CrudExcelDictionaryOption
import site.addzero.platform.crud.CrudExcelDictionaryProvider
import site.addzero.platform.crud.CrudExcelExportData
import site.addzero.platform.crud.CrudExcelExportProvider
import site.addzero.platform.crud.CrudPageQuery

/** 生成与旧角色接口一致的排序和字段投影。 */
@Single
class SystemRoleExcelExportProvider(
    private val dictionaryProvider: CrudExcelDictionaryProvider,
) : CrudExcelExportProvider<SystemRole> {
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
