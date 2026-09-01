package site.addzero.biz.system.post

import site.addzero.biz.system.generated.constants.FoundationConstants.COMMON_STATUS_DICTIONARY_CODE
import site.addzero.biz.system.post.generated.entity.*
import org.koin.core.annotation.Single
import site.addzero.platform.crud.CrudExcelDictionaryOption
import site.addzero.platform.crud.CrudExcelDictionaryProvider
import site.addzero.platform.crud.CrudExcelExportData
import site.addzero.platform.crud.CrudExcelExportProvider
import site.addzero.platform.crud.CrudPageQuery

/** 保留旧岗位导出的过滤、排序和字段投影。 */
@Single
class PostExcelExportProvider(
    private val dictionaryProvider: CrudExcelDictionaryProvider,
) : CrudExcelExportProvider<Post> {
    override val entityClass = Post::class

    override suspend fun load(
        query: CrudPageQuery<Post>,
        conditions: Map<String, List<String>>,
    ): CrudExcelExportData {
        val rows = query.page(1, -1, conditions).list
        val statusOptions = dictionaryProvider.findOptions(
            setOf(COMMON_STATUS_DICTIONARY_CODE),
        )[COMMON_STATUS_DICTIONARY_CODE]
            .orEmpty()
            .associateBy(CrudExcelDictionaryOption::value)
        return CrudExcelExportData(
            rows = rows.map { post -> post.toPostExportRow(statusOptions) },
        )
    }
}

internal fun Post.toPostExportRow(
    statusOptions: Map<String, CrudExcelDictionaryOption>,
): Map<String, Any?> = mapOf(
    "code" to code,
    "name" to name,
    "sort" to sort,
    "status" to (statusOptions[status.toString()]?.label ?: status),
)
