package site.addzero.biz.site.home.generated.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.site.home.generated.dto.BannerOutput
import site.addzero.biz.site.home.generated.dto.PartnerOutput
import site.addzero.biz.site.home.generated.entity.*
import site.addzero.biz.site.home.generated.service.HomeService
import site.addzero.biz.system.file.generated.entity.StoredFile
import site.addzero.platform.web.PublicApiUrlResolver

/**
 * 首页功能中无法从元数据安全推导的公开查询。
 */
@Single
class HomeServiceImpl(
    private val sqlClient: KSqlClient,
    private val publicApiUrlResolver: PublicApiUrlResolver,
) : HomeService {
    override suspend fun banners(): List<BannerOutput> = withContext(Dispatchers.IO) {
        sqlClient.createQuery(SiteBanner::class) {
            where(table.deletedTime.isNull())
            where(table.enabled eq true)
            orderBy(table.sortOrder.asc(), table.id.desc())
            select(table.fetch(SITE_BANNER_FILE_FETCHER))
        }.execute().map { banner -> banner.toView(publicApiUrlResolver) }
    }

    override suspend fun partners(): List<PartnerOutput> = withContext(Dispatchers.IO) {
        sqlClient.createQuery(SitePartner::class) {
            where(table.deletedTime.isNull())
            where(table.enabled eq true)
            orderBy(table.sortOrder.asc(), table.id.desc())
            select(table.fetch(SITE_PARTNER_FILE_FETCHER))
        }.execute().map { partner -> partner.toView(publicApiUrlResolver) }
    }
}

internal fun SiteBanner.toView(urlResolver: PublicApiUrlResolver) = BannerOutput(
    id,
    title,
    subtitle,
    imageFile?.url?.let(urlResolver::resolve).orEmpty(),
    linkUrl,
    sortOrder,
    enabled,
    createTime.toString(),
    updateTime.toString(),
)

internal fun SitePartner.toView(urlResolver: PublicApiUrlResolver) = PartnerOutput(
    id,
    name,
    logoFile?.url?.let(urlResolver::resolve).orEmpty(),
    linkUrl,
    sortOrder,
    enabled,
    createTime.toString(),
    updateTime.toString(),
)

private val STORED_FILE_FETCHER: Fetcher<StoredFile> = FetcherImpl<StoredFile>(StoredFile::class.java)
    .add("id")
    .add("url")
    .add("name")
    .add("type")

private val SITE_BANNER_FILE_FETCHER = newFetcher(SiteBanner::class).by {
    allScalarFields()
    imageFile(STORED_FILE_FETCHER)
}

private val SITE_PARTNER_FILE_FETCHER = newFetcher(SitePartner::class).by {
    allScalarFields()
    logoFile(STORED_FILE_FETCHER)
}
