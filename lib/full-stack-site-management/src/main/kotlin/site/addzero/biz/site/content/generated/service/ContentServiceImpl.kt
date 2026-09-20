package site.addzero.biz.site.content.generated.service


import site.addzero.biz.system.file.generated.entity.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.koin.core.annotation.Single
import site.addzero.biz.site.content.RichContentKind
import site.addzero.biz.site.content.generated.dto.RichContentDetailOutput
import site.addzero.biz.site.content.generated.dto.RichContentListOutput
import site.addzero.biz.site.content.generated.entity.RichContent
import site.addzero.biz.site.content.generated.entity.*
import site.addzero.biz.site.content.generated.service.ContentService
import site.addzero.biz.system.file.generated.entity.StoredFile
import site.addzero.platform.core.ValidationException
import site.addzero.platform.core.PageResult
import site.addzero.platform.web.PublicApiUrlResolver

/** 产品与解决方案共用的数据访问、校验和模型转换程序。 */
@Single
class ContentServiceImpl(
    private val sqlClient: KSqlClient,
    private val publicApiUrlResolver: PublicApiUrlResolver,
) : ContentService {

    /** 按条件分页查询记录。 */
    override suspend fun list(
        kind: RichContentKind,
        publicOnly: Boolean,
        category: String?,
        page: Int,
        pageSize: Int,
    ): PageResult<RichContentListOutput> =
        withContext(Dispatchers.IO) {
            val pageIndex = page.coerceAtLeast(1) - 1
            val size = pageSize.coerceIn(1, 100)
            val normalizedCategory = category.clean()
            val result = when (kind) {
                RichContentKind.PRODUCT -> sqlClient.createQuery(SiteProduct::class) {
                    where(table.deletedTime.isNull())
                    if (publicOnly) where(table.enabled eq true)
                    normalizedCategory?.let { where(table.category eq it) }
                    orderBy(table.sortOrder.asc(), table.id.desc())
                    select(table.fetch(SITE_PRODUCT_FILE_FETCHER))
                }.fetchPage(pageIndex, size)
                RichContentKind.SOLUTION -> sqlClient.createQuery(SiteSolution::class) {
                    where(table.deletedTime.isNull())
                    if (publicOnly) where(table.enabled eq true)
                    normalizedCategory?.let { where(table.category eq it) }
                    orderBy(table.sortOrder.asc(), table.id.desc())
                    select(table.fetch(SITE_SOLUTION_FILE_FETCHER))
                }.fetchPage(pageIndex, size)
            }
            PageResult(
                list = result.rows.map { content ->
                    val view = content.toListView()
                    if (publicOnly) view.withAbsoluteCoverUrl() else view
                },
                total = result.totalRowCount,
            )
        }


    /** 按编号查询记录详情。 */
    override suspend fun get(kind: RichContentKind, id: Long, publicOnly: Boolean): RichContentDetailOutput =
        withContext(Dispatchers.IO) {
            val content = find(kind, id, publicOnly) ?: throw ValidationException("内容不存在")
            val view = content.toDetailView()
            if (publicOnly) view.withAbsoluteCoverUrl() else view
        }

    private fun find(kind: RichContentKind, id: Long, publicOnly: Boolean): RichContent? = when (kind) {
        RichContentKind.PRODUCT -> sqlClient.createQuery(SiteProduct::class) {
            where(table.id eq id)
            where(table.deletedTime.isNull())
            if (publicOnly) {
                where(table.enabled eq true)
            }
            select(table.fetch(SITE_PRODUCT_FILE_FETCHER))
        }.execute().firstOrNull()
        RichContentKind.SOLUTION -> sqlClient.createQuery(SiteSolution::class) {
            where(table.id eq id)
            where(table.deletedTime.isNull())
            if (publicOnly) {
                where(table.enabled eq true)
            }
            select(table.fetch(SITE_SOLUTION_FILE_FETCHER))
        }.execute().firstOrNull()
    }

    private fun RichContentListOutput.withAbsoluteCoverUrl(): RichContentListOutput =
        copy(coverUrl = coverUrl?.let(publicApiUrlResolver::resolve))

    private fun RichContentDetailOutput.withAbsoluteCoverUrl(): RichContentDetailOutput =
        copy(coverUrl = coverUrl?.let(publicApiUrlResolver::resolve))
}

/** 清理文本并将空白内容转换为 null。 */
private fun String?.clean(): String? = this?.trim()?.takeIf(String::isNotEmpty)


/** 将实体转换为列表响应模型。 */
private fun RichContent.toListView() = RichContentListOutput(
    id, name, category, summary, coverFile?.url, sortOrder, enabled, updateTime.toString(),
)


/** 将实体转换为详情响应模型。 */
private fun RichContent.toDetailView() = RichContentDetailOutput(
    id, name, category, summary, coverFile?.url, detailHtml, sortOrder, enabled, createTime.toString(), updateTime.toString(),
)

private val RICH_CONTENT_FILE_FETCHER: Fetcher<StoredFile> = FetcherImpl<StoredFile>(StoredFile::class.java)
    .add("id")
    .add("url")
    .add("name")
    .add("type")
private val SITE_PRODUCT_FILE_FETCHER = newFetcher(SiteProduct::class).by {
    allScalarFields()
    coverFile(RICH_CONTENT_FILE_FETCHER)
}
private val SITE_SOLUTION_FILE_FETCHER = newFetcher(SiteSolution::class).by {
    allScalarFields()
    coverFile(RICH_CONTENT_FILE_FETCHER)
}
