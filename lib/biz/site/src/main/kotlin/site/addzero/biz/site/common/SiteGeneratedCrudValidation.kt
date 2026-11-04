package site.addzero.biz.site.common

import org.babyfish.jimmer.ImmutableObjects
import org.koin.core.annotation.Single
import site.addzero.biz.site.about.generated.entity.*
import site.addzero.biz.site.config.generated.entity.SiteConfig
import site.addzero.biz.site.content.generated.entity.RichContent
import site.addzero.biz.site.content.generated.entity.*
import site.addzero.biz.site.content.sanitizeHtml
import site.addzero.biz.site.home.generated.entity.SiteBanner
import site.addzero.biz.site.home.generated.entity.SitePartner
import site.addzero.biz.site.information.generated.entity.SiteIndustryInformation
import site.addzero.biz.site.lead.generated.entity.ContactLead
import site.addzero.biz.site.lead.generated.entity.DemoBooking
import site.addzero.biz.site.news.generated.entity.SiteNews
import site.addzero.biz.site.recruitment.generated.entity.SiteJob
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import kotlin.reflect.KClass

/** 为生成 CRUD 补充无法从当前低代码字段元数据推导的数据库长度约束。 */
abstract class SiteTextMutationHook<E : Any> : CrudMutationSpi<E> {
    protected open fun normalize(entity: E): E = entity

    protected abstract fun validate(entity: E)

    override fun prepareCreate(entity: E): E = normalize(entity)

    override fun prepareUpsert(entity: E): E = normalize(entity)

    override fun prepareUpdate(entity: E): E = normalize(entity)

    override fun beforeCreate(entity: E) = validate(entity)

    override fun beforeUpsert(entity: E) = validate(entity)

    override fun beforeUpdate(entity: E) = validate(entity)
}

abstract class RichContentMutationHook<E : RichContent> : SiteTextMutationHook<E>() {
    override fun validate(entity: E) {
        entity.requireLoadedNonBlank("name", "名称")
        entity.requireLoadedTextLength("name", "名称", 128)
        entity.requireLoadedTextLength("category", "分类", 64)
        entity.requireLoadedTextLength("summary", "摘要", 512)
    }
}

@Single
class SiteProductMutationHook : RichContentMutationHook<SiteProduct>() {
    override val entityClass: KClass<SiteProduct> = SiteProduct::class

    override fun normalize(entity: SiteProduct): SiteProduct = SiteProduct(entity) {
        entity.loadedString("name")?.let { name = it.trim() }
        if (entity.isLoaded("category")) category = entity.loadedString("category").clean()
        if (entity.isLoaded("summary")) summary = entity.loadedString("summary").clean()
        if (entity.isLoaded("detailHtml")) detailHtml = sanitizeHtml(entity.loadedString("detailHtml"))
    }
}

@Single
class SiteSolutionMutationHook : RichContentMutationHook<SiteSolution>() {
    override val entityClass: KClass<SiteSolution> = SiteSolution::class

    override fun normalize(entity: SiteSolution): SiteSolution = SiteSolution(entity) {
        entity.loadedString("name")?.let { name = it.trim() }
        if (entity.isLoaded("category")) category = entity.loadedString("category").clean()
        if (entity.isLoaded("summary")) summary = entity.loadedString("summary").clean()
        if (entity.isLoaded("detailHtml")) detailHtml = sanitizeHtml(entity.loadedString("detailHtml"))
    }
}

@Single
class SiteJobMutationHook : SiteTextMutationHook<SiteJob>() {
    override val entityClass: KClass<SiteJob> = SiteJob::class

    override fun normalize(entity: SiteJob): SiteJob = SiteJob(entity) {
        entity.loadedString("title")?.let { title = it.trim() }
        if (entity.isLoaded("department")) department = entity.loadedString("department").clean()
        if (entity.isLoaded("location")) location = entity.loadedString("location").clean()
        if (entity.isLoaded("education")) education = entity.loadedString("education").clean()
        if (entity.isLoaded("employmentType")) employmentType = entity.loadedString("employmentType").clean()
        if (entity.isLoaded("summary")) summary = entity.loadedString("summary").clean()
        if (entity.isLoaded("responsibilities")) responsibilities = entity.loadedString("responsibilities").clean()
        if (entity.isLoaded("requirements")) requirements = entity.loadedString("requirements").clean()
        if (entity.isLoaded("preferred")) preferred = entity.loadedString("preferred").clean()
        if (entity.isLoaded("detailHtml")) detailHtml = sanitizeHtml(entity.loadedString("detailHtml"))
    }

    override fun validate(entity: SiteJob) {
        entity.requireLoadedNonBlank("title", "职位名称")
        entity.requireLoadedTextLength("title", "职位名称", 128)
        entity.requireLoadedTextLength("department", "所属部门", 128)
        entity.requireLoadedTextLength("location", "工作地点", 128)
        entity.requireLoadedTextLength("education", "学历要求", 64)
        entity.requireLoadedTextLength("employmentType", "用工类型", 64)
        entity.requireLoadedTextLength("summary", "职位摘要", 512)
        entity.requireLoadedTextLength("responsibilities", "岗位职责", 255)
        entity.requireLoadedTextLength("requirements", "职位要求", 255)
        entity.requireLoadedTextLength("preferred", "加分项", 255)
    }
}

@Single
class SiteNewsMutationHook : SiteTextMutationHook<SiteNews>() {
    override val entityClass: KClass<SiteNews> = SiteNews::class

    override fun normalize(entity: SiteNews): SiteNews = SiteNews(entity) {
        entity.loadedString("title")?.let { title = it.trim() }
        if (entity.isLoaded("category")) category = entity.loadedString("category").clean()
        if (entity.isLoaded("summary")) summary = entity.loadedString("summary").clean()
        if (entity.isLoaded("author")) author = entity.loadedString("author").clean()
        if (entity.isLoaded("contentHtml")) contentHtml = sanitizeHtml(entity.loadedString("contentHtml"))
        if (entity.isLoaded("status")) status = entity.loadedString("status").normalizedNewsStatus()
    }

    override fun validate(entity: SiteNews) {
        entity.requireLoadedNonBlank("title", "新闻标题")
        entity.requireLoadedTextLength("title", "新闻标题", 180)
        entity.requireLoadedTextLength("category", "新闻分类", 64)
        entity.requireLoadedTextLength("summary", "新闻摘要", 512)
        entity.requireLoadedTextLength("author", "新闻作者", 64)
    }
}

@Single
class SiteIndustryInformationMutationHook : SiteTextMutationHook<SiteIndustryInformation>() {
    override val entityClass: KClass<SiteIndustryInformation> = SiteIndustryInformation::class

    override fun normalize(entity: SiteIndustryInformation): SiteIndustryInformation = SiteIndustryInformation(entity) {
        entity.loadedString("title")?.let { title = it.trim() }
        if (entity.isLoaded("category")) category = entity.loadedString("category").clean()
        if (entity.isLoaded("summary")) summary = entity.loadedString("summary").clean()
        if (entity.isLoaded("author")) author = entity.loadedString("author").clean()
        if (entity.isLoaded("sourceName")) sourceName = entity.loadedString("sourceName").clean()
        if (entity.isLoaded("sourceUrl")) sourceUrl = entity.loadedString("sourceUrl").clean()
        if (entity.isLoaded("contentHtml")) contentHtml = sanitizeHtml(entity.loadedString("contentHtml"))
        if (entity.isLoaded("status")) status = entity.loadedString("status").normalizedPublishStatus("行业动态")
    }

    override fun validate(entity: SiteIndustryInformation) {
        entity.requireLoadedNonBlank("title", "动态标题")
        entity.requireLoadedTextLength("title", "动态标题", 180)
        entity.requireLoadedTextLength("category", "行业分类", 64)
        entity.requireLoadedTextLength("summary", "动态摘要", 512)
        entity.requireLoadedTextLength("author", "作者", 64)
        entity.requireLoadedTextLength("sourceName", "来源名称", 128)
        entity.requireLoadedTextLength("sourceUrl", "原文地址", 512)
    }
}

@Single
class CompanyProfileMutationHook : SiteTextMutationHook<CompanyProfile>() {
    override val entityClass: KClass<CompanyProfile> = CompanyProfile::class

    override fun normalize(entity: CompanyProfile): CompanyProfile = CompanyProfile(entity) {
        if (entity.isLoaded("title")) title = entity.loadedString("title").clean()
        if (entity.isLoaded("summary")) summary = entity.loadedString("summary").clean()
        if (entity.isLoaded("contentHtml")) contentHtml = sanitizeHtml(entity.loadedString("contentHtml"))
        if (entity.isLoaded("foundedYear")) foundedYear = entity.loadedString("foundedYear").clean()
        if (entity.isLoaded("customerCount")) customerCount = entity.loadedString("customerCount").clean()
        if (entity.isLoaded("teamSize")) teamSize = entity.loadedString("teamSize").clean()
    }

    override fun validate(entity: CompanyProfile) {
        entity.requireLoadedTextLength("title", "公司标题", 128)
        entity.requireLoadedTextLength("summary", "公司摘要", 512)
        entity.requireLoadedTextLength("foundedYear", "成立年份", 32)
        entity.requireLoadedTextLength("customerCount", "客户数量", 32)
        entity.requireLoadedTextLength("teamSize", "团队规模", 32)
    }
}

@Single
class SiteConfigMutationHook : SiteTextMutationHook<SiteConfig>() {
    override val entityClass: KClass<SiteConfig> = SiteConfig::class

    override fun normalize(entity: SiteConfig): SiteConfig = SiteConfig(entity) {
        if (entity.isLoaded("siteName")) siteName = entity.loadedString("siteName").clean()
        if (entity.isLoaded("phone")) phone = entity.loadedString("phone").clean()
        if (entity.isLoaded("email")) email = entity.loadedString("email").clean()
        if (entity.isLoaded("address")) address = entity.loadedString("address").clean()
        if (entity.isLoaded("icpNo")) icpNo = entity.loadedString("icpNo").clean()
        if (entity.isLoaded("publicSecurityNo")) publicSecurityNo = entity.loadedString("publicSecurityNo").clean()
        if (entity.isLoaded("copyrightText")) copyrightText = entity.loadedString("copyrightText").clean()
    }

    override fun validate(entity: SiteConfig) {
        entity.requireLoadedTextLength("siteName", "站点名称", 128)
        entity.requireLoadedTextLength("phone", "联系电话", 64)
        entity.requireLoadedTextLength("email", "联系邮箱", 128)
        entity.requireLoadedTextLength("address", "联系地址", 255)
        entity.requireLoadedTextLength("icpNo", "ICP备案号", 128)
        entity.requireLoadedTextLength("publicSecurityNo", "公安备案号", 128)
        entity.requireLoadedTextLength("copyrightText", "版权信息", 255)
    }
}

@Single
class ContactLeadMutationHook : SiteTextMutationHook<ContactLead>() {
    override val entityClass: KClass<ContactLead> = ContactLead::class

    override fun validate(entity: ContactLead) {
        entity.requireLoadedNonBlank("name", "联系人姓名")
        entity.requireLoadedNonBlank("phone", "联系电话")
        entity.requireLoadedNonBlank("source", "来源")
        entity.requireLoadedNonBlank("status", "处理状态")
        entity.requireLoadedTextLength("name", "联系人姓名", 64)
        entity.requireLoadedTextLength("company", "公司名称", 128)
        entity.requireLoadedTextLength("phone", "联系电话", 32)
        entity.requireLoadedTextLength("email", "联系邮箱", 128)
        entity.requireLoadedTextLength("source", "来源", 64)
        entity.requireLoadedTextLength("status", "处理状态", 32)
    }
}

@Single
class DemoBookingMutationHook : SiteTextMutationHook<DemoBooking>() {
    override val entityClass: KClass<DemoBooking> = DemoBooking::class

    override fun validate(entity: DemoBooking) {
        entity.requireLoadedNonBlank("name", "联系人姓名")
        entity.requireLoadedNonBlank("company", "公司名称")
        entity.requireLoadedNonBlank("phone", "联系电话")
        entity.requireLoadedNonBlank("source", "来源")
        entity.requireLoadedNonBlank("status", "处理状态")
        entity.requireLoadedTextLength("name", "联系人姓名", 64)
        entity.requireLoadedTextLength("company", "公司名称", 128)
        entity.requireLoadedTextLength("phone", "联系电话", 32)
        entity.requireLoadedTextLength("email", "联系邮箱", 128)
        entity.requireLoadedTextLength("preferredWindow", "预约时段", 64)
        entity.requireLoadedTextLength("topic", "演示主题", 128)
        entity.requireLoadedTextLength("source", "来源", 64)
        entity.requireLoadedTextLength("status", "处理状态", 32)
    }
}

@Single
class SiteBannerMutationHook : SiteTextMutationHook<SiteBanner>() {
    override val entityClass: KClass<SiteBanner> = SiteBanner::class

    override fun validate(entity: SiteBanner) {
        entity.requireLoadedTextLength("title", "轮播图标题", 128)
        entity.requireLoadedTextLength("subtitle", "轮播图副标题", 255)
        entity.requireLoadedTextLength("linkUrl", "轮播图跳转地址", 512)
    }
}

@Single
class SitePartnerMutationHook : SiteTextMutationHook<SitePartner>() {
    override val entityClass: KClass<SitePartner> = SitePartner::class

    override fun validate(entity: SitePartner) {
        entity.requireLoadedTextLength("name", "合作伙伴名称", 128)
        entity.requireLoadedTextLength("linkUrl", "合作伙伴链接", 512)
    }
}

@Single
class CompanyHistoryMutationHook : SiteTextMutationHook<CompanyHistory>() {
    override val entityClass: KClass<CompanyHistory> = CompanyHistory::class

    override fun validate(entity: CompanyHistory) {
        entity.requireLoadedTextLength("yearLabel", "年份或阶段", 32)
        entity.requireLoadedTextLength("title", "历程标题", 128)
        entity.requireLoadedTextLength("description", "历程说明", 512)
    }
}

@Single
class CompanyCertificateMutationHook : SiteTextMutationHook<CompanyCertificate>() {
    override val entityClass: KClass<CompanyCertificate> = CompanyCertificate::class

    override fun validate(entity: CompanyCertificate) {
        entity.requireLoadedTextLength("name", "证书名称", 128)
        entity.requireLoadedTextLength("description", "证书说明", 512)
    }
}

private fun Any.requireLoadedTextLength(propertyName: String, fieldName: String, maxLength: Int) {
    if (ImmutableObjects.isLoaded(this, propertyName)) {
        requireTextLength(fieldName, ImmutableObjects.get(this, propertyName) as? String, maxLength)
    }
}

private fun Any.requireLoadedNonBlank(propertyName: String, fieldName: String) {
    if (isLoaded(propertyName) && loadedString(propertyName).isNullOrBlank()) {
        throw ValidationException("$fieldName 不能为空")
    }
}

private fun Any.isLoaded(propertyName: String): Boolean = ImmutableObjects.isLoaded(this, propertyName)

private fun Any.loadedString(propertyName: String): String? =
    if (isLoaded(propertyName)) ImmutableObjects.get(this, propertyName) as? String else null

private fun String?.clean(): String? = this?.trim()?.takeIf(String::isNotEmpty)

private fun String?.normalizedNewsStatus(): String {
    return normalizedPublishStatus("新闻")
}

private fun String?.normalizedPublishStatus(contentName: String): String {
    val value = clean()?.uppercase() ?: "PUBLISHED"
    if (value !in setOf("PUBLISHED", "DRAFT")) {
        throw ValidationException("${contentName}状态必须是 PUBLISHED 或 DRAFT")
    }
    return value
}
