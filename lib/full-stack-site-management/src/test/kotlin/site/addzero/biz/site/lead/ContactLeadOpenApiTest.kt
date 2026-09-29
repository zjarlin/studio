package site.addzero.biz.site.lead

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.site.lead.generated.dto.ContactLeadInput
import site.addzero.biz.site.lead.generated.dto.DemoBookingInput
import site.addzero.biz.site.lead.generated.dto.LeadSubmitOutput
import site.addzero.biz.site.lead.generated.service.LeadSubmissionService
import site.addzero.biz.site.lead.controller.LeadController
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.starter.openapi.installOpenApiController
import tools.jackson.module.kotlin.jacksonObjectMapper

class ContactLeadOpenApiTest {
    @Test
    fun `contact endpoint documents its required JSON form`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                LeadController(OpenApiLeadSubmissionService).install(this)
                installOpenApiController()
            }
        }

        val document = jacksonObjectMapper().readTree(client.get("/v3/api-docs").bodyAsText())
        val operation = document["paths"]["/api/public/contact"]["post"]
        val requestBody = operation["requestBody"]
        val schemaReference = requestBody["content"]["application/json"]["schema"]["\$ref"].asString()
        val schemaName = schemaReference.substringAfterLast('/')
        val schema = document["components"]["schemas"][schemaName]

        assertFalse(operation.has("security"))
        assertTrue(requestBody["required"].asBoolean())
        val required = schema["required"]
        val requiredFields = (0 until required.size()).map { index -> required[index].asString() }.sorted()
        assertEquals(listOf("message", "name", "phone"), requiredFields)
        assertEquals(3, schema["properties"].size())
        assertEquals("称呼。", schema["properties"]["name"]["description"].asString())
        assertEquals("手机号。", schema["properties"]["phone"]["description"].asString())
        assertEquals("咨询内容。", schema["properties"]["message"]["description"].asString())
    }
}

private object OpenApiLeadSubmissionService : LeadSubmissionService {
    override suspend fun submitContact(
        request: ContactLeadInput,
        ip: String?,
        userAgent: String?,
    ): LeadSubmitOutput = error("OpenAPI generation must not invoke the service")

    override suspend fun submitDemo(
        request: DemoBookingInput,
        ip: String?,
        userAgent: String?,
    ): LeadSubmitOutput = error("OpenAPI generation must not invoke the service")
}
