package site.addzero.biz.site.information

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import site.addzero.biz.site.runtimeApiContract
import site.addzero.biz.site.runtimeModelContract
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.starter.openapi.installOpenApiController
import tools.jackson.module.kotlin.jacksonObjectMapper

class InformationOpenApiTest {
    @Test
    fun `latest information documentation is compiled from the public contract`() = testApplication {
        val contract = runtimeApiContract("publicIndustryInformation")
        val modelContract = runtimeModelContract("siteIndustryInformation")
        application {
            configurePlatformWeb()
            routing {
                installOpenApiController(lowcodeContracts = listOf(contract, modelContract))
            }
        }

        val document = jacksonObjectMapper().readTree(client.get("/v3/api-docs").bodyAsText())
        val operation = document["paths"]["/api/public/information/latest"]["get"]
        val response = operation["responses"]["200"]
        val data = response["content"]["application/json"]["schema"]["allOf"][1]["properties"]["data"]
        val detailSchema = document["components"]["schemas"]["informationDetailView"]
        val createOperation = document["paths"]["/site/information/create"]["post"]
        val entitySchema = document["components"]["schemas"][modelContract.schemaName]
        val createSchema = document["components"]["schemas"]["${modelContract.schemaName}CreateRequest"]

        assertEquals("${contract.schemaName}_getLatestInformation", operation["operationId"].asString())
        assertEquals("查询最新行业动态", operation["summary"].asString())
        assertEquals("行业动态", operation["tags"][0].asString())
        assertEquals("最新一条行业动态；没有符合条件的数据时 data 为 null。", response["description"].asString())
        assertEquals(
            "#/components/schemas/informationDetailView",
            data["oneOf"][0]["\$ref"].asString(),
        )
        assertEquals("null", data["oneOf"][1]["type"].asString())
        assertEquals("Migrated from entity projection metadata for 行业动态", detailSchema["description"].asString())
        assertEquals("动态标题", detailSchema["properties"]["title"]["description"].asString())
        assertEquals(
            "根据文件编号计算的统一内容接口相对路径。",
            detailSchema["properties"]["coverUrl"]["description"].asString(),
        )
        assertEquals(
            "#/components/schemas/${modelContract.schemaName}CreateRequest",
            createOperation["requestBody"]["content"]["application/json"]["schema"]["\$ref"].asString(),
        )
        assertEquals("行业动态。", entitySchema["description"].asString())
        assertEquals("动态标题", entitySchema["properties"]["title"]["description"].asString())
        assertEquals("PUBLISHED 或 DRAFT", entitySchema["properties"]["status"]["description"].asString())
        assertEquals("封面文件编号", createSchema["properties"]["coverFileId"]["description"].asString())
        assertFalse(operation.has("security"))
    }
}
