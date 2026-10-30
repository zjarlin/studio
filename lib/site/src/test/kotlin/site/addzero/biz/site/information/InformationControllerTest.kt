package site.addzero.biz.site.information

import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.site.information.generated.controller.SiteIndustryInformationController
import site.addzero.biz.site.information.generated.dto.InformationDetailView
import site.addzero.biz.site.information.generated.entity.SiteIndustryInformation
import site.addzero.biz.site.information.generated.service.InformationQueryService
import site.addzero.biz.site.information.generated.service.ListFeaturedInformationResponse
import site.addzero.biz.site.information.generated.service.ListPublicInformationResponse
import site.addzero.biz.site.information.generated.service.SiteIndustryInformationService
import site.addzero.biz.site.runtimeApiContract
import site.addzero.biz.site.runtimeModelContract
import site.addzero.platform.core.PageResult
import site.addzero.platform.lowcode.LowcodeContractResolver
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper

class InformationControllerTest {
    @Test
    fun `controller installs entity CRUD and public information routes`() = testApplication {
        val entityService = RecordingInformationEntityService()
        val queryService = RecordingInformationQueryService()
        val contractResolver = InformationContractResolver()
        val controller = SiteIndustryInformationController(entityService, queryService, contractResolver)

        application {
            configurePlatformWeb()
            routing {
                controller.install(this)
            }
        }

        val pageResponse = client.get("/site/information/page?pageNo=2&pageSize=4&category=glass")
        val listResponse = client.get("/api/public/information?category=glass&page=3&pageSize=7")
        val featuredResponse = client.get("/api/public/information/featured?limit=2")
        val latestResponse = client.get("/api/public/information/latest")
        val detailResponse = client.get("/api/public/information/42")
        val mapper = jacksonObjectMapper()

        listOf(pageResponse, listResponse, featuredResponse, latestResponse, detailResponse).forEach { response ->
            assertEquals(0, mapper.readTree(response.body<String>())["code"].asInt())
        }
        assertEquals(PageRequest(2, 4, mapOf("category" to listOf("glass"))), entityService.pageRequest)
        assertEquals(ListRequest("glass", 3, 7), queryService.listRequest)
        assertEquals(2, queryService.featuredLimit)
        assertEquals(42L, queryService.detailId)
        assertEquals(
            setOf("/site/information", "/api/public/information"),
            controller.contracts.mapTo(linkedSetOf(), LowcodeRestContract::path),
        )
    }
}

private class RecordingInformationEntityService : SiteIndustryInformationService {
    override val entityClass = SiteIndustryInformation::class
    override val contract = runtimeModelContract("siteIndustryInformation")
    var pageRequest: PageRequest? = null

    override suspend fun create(entity: SiteIndustryInformation): SiteIndustryInformation = entity

    override suspend fun upsert(entity: SiteIndustryInformation): SiteIndustryInformation = entity

    override suspend fun update(entity: SiteIndustryInformation): Int = 0

    override suspend fun delete(id: Long): Boolean = false

    override suspend fun deleteList(ids: List<Long>): Boolean = false

    override suspend fun findById(id: Long): SiteIndustryInformation? = null

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<SiteIndustryInformation> {
        pageRequest = PageRequest(pageNo, pageSize, conditions)
        return PageResult(emptyList(), 0)
    }

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<SiteIndustryInformation> = emptyList()

    override suspend fun listByCondition(condition: SiteIndustryInformation?): List<SiteIndustryInformation> = emptyList()
}

private class RecordingInformationQueryService : InformationQueryService {
    var listRequest: ListRequest? = null
    var featuredLimit: Int? = null
    var detailId: Long? = null

    override suspend fun getLatestInformation(): InformationDetailView = informationDetail(1)

    override suspend fun getPublicInformation(id: Long): InformationDetailView {
        detailId = id
        return informationDetail(id)
    }

    override suspend fun listFeaturedInformation(limit: Int?): ListFeaturedInformationResponse {
        featuredLimit = limit
        return ListFeaturedInformationResponse(emptyList())
    }

    override suspend fun listPublicInformation(
        category: String?,
        page: Int?,
        pageSize: Int?,
    ): ListPublicInformationResponse {
        listRequest = ListRequest(category, page, pageSize)
        return ListPublicInformationResponse(emptyList(), 1)
    }
}

private class InformationContractResolver : LowcodeContractResolver {
    override fun requireModel(modelCode: String): LowcodeRestContract = runtimeModelContract(modelCode)

    override fun requireContract(contractCode: String): LowcodeRestContract = runtimeApiContract(contractCode)
}

private fun informationDetail(id: Long) = InformationDetailView(
    id = id,
    title = "Information $id",
    category = null,
    summary = null,
    coverUrl = null,
    author = null,
    sourceName = null,
    sourceUrl = null,
    publishedAt = null,
    contentHtml = null,
)

private data class PageRequest(
    val pageNo: Int,
    val pageSize: Int,
    val conditions: Map<String, List<String>>,
)

private data class ListRequest(
    val category: String?,
    val page: Int?,
    val pageSize: Int?,
)
