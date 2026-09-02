package site.addzero.biz.system.mail

import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.mail.generated.controller.MailTemplateController
import site.addzero.biz.system.mail.generated.dto.MailTemplateSendCommand
import site.addzero.biz.system.mail.generated.entity.MailTemplate
import site.addzero.biz.system.mail.generated.service.MailApplicationService
import site.addzero.biz.system.mail.generated.service.MailTemplateService
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.PageResult
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.generator.LowcodeOperationImplementation
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper

class MailTemplateControllerTest {
    @Test
    fun `model metadata documents existing mail template endpoints`() {
        val contract = runtimeModelContract("mailTemplate")
        val operations = contract.customOperations.associateBy { operation -> operation.operationCode }

        assertEquals(setOf("createTestMailLog", "findEnabledTemplates"), operations.keys)
        assertTrue(operations.values.all { operation ->
            operation.implementation == LowcodeOperationImplementation.EXISTING_REST
        })
        assertTrue(operations.values.all { operation -> operation.authenticated })
        assertEquals("/system/mail-template/send-mail", operations.getValue("createTestMailLog").path)
        assertEquals("/system/mail-template/simple-list", operations.getValue("findEnabledTemplates").path)
    }

    @Test
    fun `controller installs custom template list and send endpoints`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val applicationService = RecordingMailApplicationService(callContextProvider)
        val controller = MailTemplateController(
            service = TestMailTemplateService(),
            applicationService = applicationService,
        )
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = null,
                permissions = setOf(
                    "GET:/system/mail-template/**",
                    "POST:/system/mail-template/**",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        val deniedToken = tokenService.issue(
            LoginPrincipal(
                userId = 8,
                userType = 1,
                tenantId = null,
                permissions = setOf("GET:/system/mail-template/**"),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    controller.install(this)
                }
            }
        }

        val listResponse = client.get("/system/mail-template/simple-list") {
            bearerAuth(token)
        }
        val pageResponse = client.get("/system/mail-template/page?pageNo=1&pageSize=10") {
            bearerAuth(token)
        }
        val deniedResponse = client.post("/system/mail-template/send-mail") {
            bearerAuth(deniedToken)
            contentType(ContentType.Application.Json)
            setBody("{\"templateCode\":\"welcome\",\"mail\":\"user@example.com\"}")
        }
        val mapper = jacksonObjectMapper()

        assertEquals(403, mapper.readTree(deniedResponse.body<String>())["code"].asInt())
        assertNull(applicationService.command)

        val sendResponse = client.post("/system/mail-template/send-mail") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("{\"templateCode\":\"welcome\",\"mail\":\"user@example.com\"}")
        }

        assertEquals(0, mapper.readTree(listResponse.body<String>())["code"].asInt())
        assertEquals(0, mapper.readTree(pageResponse.body<String>())["code"].asInt())
        assertEquals("99", mapper.readTree(sendResponse.body<String>())["data"].asString())
        assertEquals("welcome", applicationService.command?.templateCode)
        assertEquals(7L, applicationService.userId)
    }
}

private class TestMailTemplateService(
    override val contract: LowcodeRestContract = runtimeModelContract("mailTemplate"),
) : MailTemplateService {
    override val entityClass = MailTemplate::class

    override suspend fun create(entity: MailTemplate): MailTemplate = entity

    override suspend fun upsert(entity: MailTemplate): MailTemplate = entity

    override suspend fun update(entity: MailTemplate): Int = 0

    override suspend fun delete(id: Long): Boolean = false

    override suspend fun deleteList(ids: List<Long>): Boolean = false

    override suspend fun findById(id: Long): MailTemplate? = null

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<MailTemplate> = PageResult(emptyList(), 0)

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<MailTemplate> = emptyList()

    override suspend fun listByCondition(condition: MailTemplate?): List<MailTemplate> = emptyList()
}

private class RecordingMailApplicationService(
    private val callContextProvider: RequestCallContextProvider,
) : MailApplicationService {
    var command: MailTemplateSendCommand? = null
    var userId: Long? = null

    override suspend fun findEnabledTemplates(): List<MailTemplate> = emptyList()

    override suspend fun createTestMailLog(request: MailTemplateSendCommand): Long {
        command = request
        userId = callContextProvider.current.userId
        return 99
    }
}
