package site.addzero.biz.site.dashboard.generated.service

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.count
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.koin.core.annotation.Single
import site.addzero.biz.site.about.generated.entity.*
import site.addzero.biz.site.content.generated.entity.*
import site.addzero.biz.site.dashboard.generated.dto.ContentCountOutput
import site.addzero.biz.site.dashboard.generated.dto.DashboardCountsOutput
import site.addzero.biz.site.dashboard.generated.dto.DashboardModuleOutput
import site.addzero.biz.site.dashboard.generated.dto.DashboardOutput
import site.addzero.biz.site.dashboard.generated.dto.NewsCategoryCount
import site.addzero.biz.site.dashboard.generated.dto.NewsCountOutput
import site.addzero.biz.site.dashboard.generated.service.DashboardService
import site.addzero.biz.site.news.generated.entity.*

@Single
class DashboardServiceImpl(private val sqlClient: KSqlClient) : DashboardService {
    
    /** 按编号查询记录详情。 */
    override suspend fun get(): DashboardOutput = withContext(Dispatchers.IO) {
        val products = countProducts()
        val solutions = countSolutions()
        val news = NewsCountOutput(
            total = countNews(), enabled = countNews(enabled = true),
            published = countNews(status = PUBLISHED), draft = countNews(status = DRAFT),
            companyNews = countNews(category = COMPANY_NEWS), industryNews = countNews(category = INDUSTRY_NEWS),
        )
        val companyNews = countNewsCategory(COMPANY_NEWS)
        val industryNews = countNewsCategory(INDUSTRY_NEWS)
        val about = countAbout()
        DashboardOutput(
            modules = listOf(
                module("products", "产品中心", "产品内容管理", "/management/products", "/site/product", products),
                module("solutions", "解决方案", "解决方案内容管理", "/management/solutions", "/site/solution", solutions),
                newsModule("company-news", "企业新闻", COMPANY_NEWS, companyNews),
                newsModule("industry-news", "行业动态", INDUSTRY_NEWS, industryNews),
                module("about", "关于我们", "公司简介、发展历程和荣誉资质管理", "/management/about", "/site/company-profile", about),
            ),
            counts = DashboardCountsOutput(products, solutions, news, about),
        )
    }

    
    /** 统计产品数据。 */
    private fun countProducts() = ContentCountOutput(
        total = sqlClient.createQuery(SiteProduct::class) {
            where(table.deletedTime.isNull()); select(count(table))
        }.execute().firstOrNull() ?: 0,
        enabled = sqlClient.createQuery(SiteProduct::class) {
            where(table.deletedTime.isNull()); where(table.enabled eq true); select(count(table))
        }.execute().firstOrNull() ?: 0,
    )

    
    /** 统计解决方案数据。 */
    private fun countSolutions() = ContentCountOutput(
        total = sqlClient.createQuery(SiteSolution::class) {
            where(table.deletedTime.isNull()); select(count(table))
        }.execute().firstOrNull() ?: 0,
        enabled = sqlClient.createQuery(SiteSolution::class) {
            where(table.deletedTime.isNull()); where(table.enabled eq true); select(count(table))
        }.execute().firstOrNull() ?: 0,
    )

    
    /** 按条件统计新闻数据。 */
    private fun countNews(status: String? = null, category: String? = null, enabled: Boolean? = null): Long =
        sqlClient.createQuery(SiteNews::class) {
            where(table.deletedTime.isNull())
            status?.let { where(table.status eq it) }
            category?.let { where(table.category eq it) }
            enabled?.let { where(table.enabled eq it) }
            select(count(table))
        }.execute().firstOrNull() ?: 0

    
    /** 统计指定分类的新闻数据。 */
    private fun countNewsCategory(category: String) = NewsCategoryCount(
        total = countNews(category = category),
        enabled = countNews(category = category, enabled = true),
        published = countNews(status = PUBLISHED, category = category),
        draft = countNews(status = DRAFT, category = category),
    )

    
    /** 统计公司介绍相关数据。 */
    private fun countAbout(): ContentCountOutput {
        val profile = sqlClient.createQuery(CompanyProfile::class) {
            where(table.id eq 1L); select(count(table))
        }.execute().firstOrNull() ?: 0
        val history = sqlClient.createQuery(CompanyHistory::class) {
            where(table.deletedTime.isNull()); select(count(table))
        }.execute().firstOrNull() ?: 0
        val enabledHistory = sqlClient.createQuery(CompanyHistory::class) {
            where(table.deletedTime.isNull()); where(table.enabled eq true); select(count(table))
        }.execute().firstOrNull() ?: 0
        val certificates = sqlClient.createQuery(CompanyCertificate::class) {
            where(table.deletedTime.isNull()); select(count(table))
        }.execute().firstOrNull() ?: 0
        val enabledCertificates = sqlClient.createQuery(CompanyCertificate::class) {
            where(table.deletedTime.isNull()); where(table.enabled eq true); select(count(table))
        }.execute().firstOrNull() ?: 0
        return ContentCountOutput(profile + history + certificates, profile + enabledHistory + enabledCertificates)
    }
}

/** 构建通用仪表盘模块。 */
private fun module(
    key: String, title: String, description: String, route: String, apiPrefix: String, count: ContentCountOutput,
) = DashboardModuleOutput(key, title, description, route, apiPrefix, totalCount = count.total, enabledCount = count.enabled)


/** 构建新闻类仪表盘模块。 */
private fun newsModule(key: String, title: String, category: String, count: NewsCategoryCount) = DashboardModuleOutput(
    key = key, title = title, description = "$title 发布与草稿管理", route = "/management/news?category=$category",
    apiPrefix = "/site/news", category = category, totalCount = count.total, enabledCount = count.enabled,
    publishedCount = count.published, draftCount = count.draft,
)

private const val PUBLISHED = "PUBLISHED"
private const val DRAFT = "DRAFT"
private const val COMPANY_NEWS = "企业新闻"
private const val INDUSTRY_NEWS = "行业动态"
