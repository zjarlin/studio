package site.addzero.biz.site.news.generated.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.koin.core.annotation.Single
import site.addzero.biz.site.content.sanitizeHtml
import site.addzero.biz.site.news.generated.service.ListPublicNewsResponse
import site.addzero.biz.site.news.generated.dto.NewsDetailView
import site.addzero.biz.site.news.generated.dto.NewsInput
import site.addzero.biz.site.news.generated.dto.NewsListView
import site.addzero.biz.site.news.generated.dto.toNewsDetailView
import site.addzero.biz.site.news.generated.dto.toNewsListView
import site.addzero.biz.site.news.generated.entity.*
import site.addzero.biz.site.news.generated.service.AdminNewsService
import site.addzero.biz.site.news.generated.service.PublicNewsService
import site.addzero.biz.system.file.generated.entity.StoredFile
import site.addzero.platform.core.ValidationException
import site.addzero.platform.core.PageResult
import site.addzero.platform.web.PublicApiUrlResolver
import java.time.LocalDateTime

/** 新闻契约的业务实现，仅保留无法从元数据安全推导的领域规则。 */
@Single
class NewsServiceImpl(
    private val sqlClient: KSqlClient,
    private val publicApiUrlResolver: PublicApiUrlResolver,
) : AdminNewsService, PublicNewsService {
    override suspend fun listPublicNews(
        category: String?,
        page: Int?,
        pageSize: Int?,
    ): ListPublicNewsResponse = list(
        publicOnly = true,
        category = category,
        status = null,
        page = page,
        pageSize = pageSize,
    ).let { result ->
        ListPublicNewsResponse(
            list = result.list.map { view -> view.withAbsoluteCoverUrl() },
            total = result.total,
        )
    }

    override suspend fun getPublicNews(id: Long): NewsDetailView =
        get(id, publicOnly = true).withAbsoluteCoverUrl()

    override suspend fun createNews(request: NewsInput): NewsDetailView = withContext(Dispatchers.IO) {
        val now = LocalDateTime.now()
        val saved = sqlClient.save(
            SiteNews {
                applyRequest(request, request.publishedAt ?: now)
                createTime = now
                updateTime = now
            },
            SaveMode.INSERT_ONLY,
        ).modifiedEntity
        find(saved.id, publicOnly = false)?.toNewsDetailView()
            ?: throw ValidationException(NEWS_NOT_FOUND)
    }

    override suspend fun updateNews(id: Long, request: NewsInput): NewsDetailView = withContext(Dispatchers.IO) {
        val affected = sqlClient.createUpdate(SiteNews::class) {
            set(table.title, request.title.trim())
            set(table.category, request.category.clean())
            set(table.summary, request.summary.clean())
            set(table.coverFileId, request.coverFileId)
            set(table.author, request.author.clean())
            set(table.publishedAt, request.publishedAt)
            set(table.contentHtml, sanitizeHtml(request.contentHtml))
            set(table.status, request.status.normalizedStatus())
            set(table.sortOrder, request.sortOrder ?: DEFAULT_SORT_ORDER)
            set(table.enabled, request.enabled ?: DEFAULT_ENABLED)
            set(table.updateTime, LocalDateTime.now())
            where(table.id eq id)
            where(table.deletedTime.isNull())
        }.execute()
        if (affected == 0) {
            throw ValidationException(NEWS_NOT_FOUND)
        }
        find(id, publicOnly = false)?.toNewsDetailView()
            ?: throw ValidationException(NEWS_NOT_FOUND)
    }

    override suspend fun deleteNews(id: Long) = withContext(Dispatchers.IO) {
        val now = LocalDateTime.now()
        val affected = sqlClient.createUpdate(SiteNews::class) {
            set(table.deletedTime, now)
            set(table.updateTime, now)
            where(table.id eq id)
            where(table.deletedTime.isNull())
        }.execute()
        if (affected == 0) {
            throw ValidationException(NEWS_NOT_FOUND)
        }
    }

    private suspend fun list(
        publicOnly: Boolean,
        category: String?,
        status: String?,
        page: Int?,
        pageSize: Int?,
    ): PageResult<NewsListView> = withContext(Dispatchers.IO) {
        val normalizedCategory = category.clean()
        val normalizedStatus = if (publicOnly) PUBLISHED else status.normalizedStatusOrNull()
        val result = sqlClient.createQuery(SiteNews::class) {
            where(table.deletedTime.isNull())
            if (publicOnly) {
                where(table.enabled eq true)
            }
            normalizedCategory?.let { value -> where(table.category eq value) }
            normalizedStatus?.let { value -> where(table.status eq value) }
            orderBy(table.sortOrder.asc(), table.publishedAt.desc(), table.id.desc())
            select(table.fetch(SITE_NEWS_FILE_FETCHER))
        }.fetchPage(
            (page ?: DEFAULT_PAGE).coerceAtLeast(1) - 1,
            (pageSize ?: DEFAULT_PAGE_SIZE).coerceIn(1, MAX_PAGE_SIZE),
        )
        PageResult(total = result.totalRowCount, list = result.rows.map(SiteNews::toNewsListView))
    }

    private suspend fun get(id: Long, publicOnly: Boolean): NewsDetailView = withContext(Dispatchers.IO) {
        find(id, publicOnly)?.toNewsDetailView() ?: throw ValidationException(NEWS_NOT_FOUND)
    }

    private fun find(id: Long, publicOnly: Boolean): SiteNews? = sqlClient.createQuery(SiteNews::class) {
        where(table.id eq id)
        where(table.deletedTime.isNull())
        if (publicOnly) {
            where(table.enabled eq true)
            where(table.status eq PUBLISHED)
        }
        select(table.fetch(SITE_NEWS_FILE_FETCHER))
    }.execute().firstOrNull()

    private fun NewsListView.withAbsoluteCoverUrl(): NewsListView =
        copy(coverUrl = coverUrl?.let(publicApiUrlResolver::resolve))

    private fun NewsDetailView.withAbsoluteCoverUrl(): NewsDetailView =
        copy(coverUrl = coverUrl?.let(publicApiUrlResolver::resolve))
}

private fun SiteNewsDraft.applyRequest(request: NewsInput, publishTime: LocalDateTime?) {
    title = request.title.trim()
    category = request.category.clean()
    summary = request.summary.clean()
    coverFileId = request.coverFileId
    author = request.author.clean()
    publishedAt = publishTime
    contentHtml = sanitizeHtml(request.contentHtml)
    status = request.status.normalizedStatus()
    sortOrder = request.sortOrder ?: DEFAULT_SORT_ORDER
    enabled = request.enabled ?: DEFAULT_ENABLED
}

private fun String?.clean(): String? = this?.trim()?.takeIf(String::isNotEmpty)

private fun String?.normalizedStatus(): String = normalizedStatusOrNull() ?: PUBLISHED

private fun String?.normalizedStatusOrNull(): String? = clean()?.uppercase()?.also { value ->
    if (value != PUBLISHED && value != DRAFT) {
        throw ValidationException("新闻状态必须是 PUBLISHED 或 DRAFT")
    }
}

private const val PUBLISHED = "PUBLISHED"
private const val DRAFT = "DRAFT"
private const val NEWS_NOT_FOUND = "新闻不存在"
private const val DEFAULT_PAGE = 1
private const val DEFAULT_PAGE_SIZE = 10
private const val MAX_PAGE_SIZE = 100
private const val DEFAULT_SORT_ORDER = 0
private const val DEFAULT_ENABLED = true

private val NEWS_STORED_FILE_FETCHER: Fetcher<StoredFile> = FetcherImpl<StoredFile>(StoredFile::class.java)
    .add("id")
    .add("url")
    .add("name")
    .add("type")
private val SITE_NEWS_FILE_FETCHER = newFetcher(SiteNews::class).by {
    allScalarFields()
    coverFile(NEWS_STORED_FILE_FETCHER)
}
