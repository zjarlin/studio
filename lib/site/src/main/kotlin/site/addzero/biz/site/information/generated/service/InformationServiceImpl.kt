package site.addzero.biz.site.information.generated.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.isNotNull
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.site.information.generated.service.ListFeaturedInformationResponse
import site.addzero.biz.site.information.generated.service.ListPublicInformationResponse
import site.addzero.biz.site.information.generated.dto.InformationDetailView
import site.addzero.biz.site.information.generated.dto.InformationFeaturedView
import site.addzero.biz.site.information.generated.dto.InformationListView
import site.addzero.biz.site.information.generated.dto.toInformationDetailView
import site.addzero.biz.site.information.generated.dto.toInformationFeaturedView
import site.addzero.biz.site.information.generated.dto.toInformationListView
import site.addzero.biz.site.information.generated.entity.*
import site.addzero.biz.site.information.generated.service.InformationQueryService
import site.addzero.biz.system.file.generated.entity.StoredFile
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.PublicApiUrlResolver

/** 公开行业动态查询，只保留生成 CRUD 无法表达的发布与推荐规则。 */
@Single
class InformationServiceImpl(
    private val sqlClient: KSqlClient,
    private val publicApiUrlResolver: PublicApiUrlResolver,
) : InformationQueryService {
    override suspend fun listPublicInformation(
        category: String?,
        page: Int?,
        pageSize: Int?,
    ): ListPublicInformationResponse = withContext(Dispatchers.IO) {
        val normalizedCategory = category.clean()
        val result = sqlClient.createQuery(SiteIndustryInformation::class) {
            where(table.deletedTime.isNull())
            where(table.enabled eq true)
            where(table.status eq PUBLISHED)
            normalizedCategory?.let { value -> where(table.category eq value) }
            orderBy(table.sortOrder.asc(), table.publishedAt.desc(), table.id.desc())
            select(table.fetch(INFORMATION_FILE_FETCHER))
        }.fetchPage(
            (page ?: DEFAULT_PAGE).coerceAtLeast(1) - 1,
            (pageSize ?: DEFAULT_PAGE_SIZE).coerceIn(1, MAX_PAGE_SIZE),
        )
        ListPublicInformationResponse(
            total = result.totalRowCount,
            list = result.rows.map(SiteIndustryInformation::toInformationListView),
        )
    }

    override suspend fun listFeaturedInformation(limit: Int?): ListFeaturedInformationResponse =
        withContext(Dispatchers.IO) {
            val rows = sqlClient.createQuery(SiteIndustryInformation::class) {
                where(table.deletedTime.isNull())
                where(table.enabled eq true)
                where(table.status eq PUBLISHED)
                where(table.featured eq true)
                where(table.coverFileId.isNotNull())
                orderBy(table.featuredOrder.asc(), table.publishedAt.desc(), table.id.desc())
                select(table.fetch(INFORMATION_FILE_FETCHER))
            }.execute().take((limit ?: DEFAULT_FEATURED_LIMIT).coerceIn(1, MAX_FEATURED_LIMIT))
            ListFeaturedInformationResponse(
                list = rows.map { entity -> entity.toInformationFeaturedView().withAbsoluteCoverUrl() },
            )
        }

    override suspend fun getLatestInformation(): InformationDetailView? = withContext(Dispatchers.IO) {
        sqlClient.createQuery(SiteIndustryInformation::class) {
            where(table.deletedTime.isNull())
            where(table.enabled eq true)
            where(table.status eq PUBLISHED)
            orderBy(table.id.desc())
            select(table.fetch(INFORMATION_FILE_FETCHER))
        }.execute().firstOrNull()
            ?.toInformationDetailView()
            ?.withAbsoluteCoverUrl()
    }

    override suspend fun getPublicInformation(id: Long): InformationDetailView = withContext(Dispatchers.IO) {
        sqlClient.createQuery(SiteIndustryInformation::class) {
            where(table.deletedTime.isNull())
            where(table.enabled eq true)
            where(table.status eq PUBLISHED)
            where(table.id eq id)
            select(table.fetch(INFORMATION_FILE_FETCHER))
        }.execute().firstOrNull()
            ?.toInformationDetailView()
            ?.withAbsoluteCoverUrl()
            ?: throw ValidationException(INFORMATION_NOT_FOUND)
    }

    private fun InformationFeaturedView.withAbsoluteCoverUrl(): InformationFeaturedView =
        copy(coverUrl = coverUrl?.let(publicApiUrlResolver::resolve))

    private fun InformationDetailView.withAbsoluteCoverUrl(): InformationDetailView =
        copy(coverUrl = coverUrl?.let(publicApiUrlResolver::resolve))
}

private fun String?.clean(): String? = this?.trim()?.takeIf(String::isNotEmpty)

private const val PUBLISHED = "PUBLISHED"
private const val INFORMATION_NOT_FOUND = "行业动态不存在"
private const val DEFAULT_PAGE = 1
private const val DEFAULT_PAGE_SIZE = 10
private const val MAX_PAGE_SIZE = 100
private const val DEFAULT_FEATURED_LIMIT = 5
private const val MAX_FEATURED_LIMIT = 20

private val INFORMATION_STORED_FILE_FETCHER: Fetcher<StoredFile> =
    FetcherImpl<StoredFile>(StoredFile::class.java)
        .add("id")
        .add("url")
        .add("name")
        .add("type")
private val INFORMATION_FILE_FETCHER = newFetcher(SiteIndustryInformation::class).by {
    allScalarFields()
    coverFile(INFORMATION_STORED_FILE_FETCHER)
}
