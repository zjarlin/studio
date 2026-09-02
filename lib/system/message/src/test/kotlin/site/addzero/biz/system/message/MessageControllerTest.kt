package site.addzero.biz.system.message

import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.message.generated.controller.NotifyTemplateController
import site.addzero.biz.system.message.generated.controller.UserMessageController
import site.addzero.biz.system.message.generated.dto.MessageTabOutput
import site.addzero.biz.system.message.generated.dto.NotifyTemplateSendInput
import site.addzero.biz.system.message.generated.dto.UserMessageOutput
import site.addzero.biz.system.message.generated.dto.UserMessagePageInput
import site.addzero.biz.system.message.generated.dto.UserMessagePageOutput
import site.addzero.biz.system.message.generated.service.MessageApplicationService
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.platform.web.apiSecurityBoundary

class MessageControllerTest {
    @Test
    fun `serves both current message paths and template send route`() = testApplication {
        val service = RecordingMessageService()
        val notifyTemplateCrudService = TestNotifyTemplateService()
        val userMessageCrudService = TestUserMessageService()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf(
                    "GET:/system/user-message/**",
                    "GET:/system/notify-message/**",
                    "GET:/system/notify-template/**",
                    "POST:/system/notify-template/**",
                ),
                roles = setOf("super_admin"),
            ),
        ).accessToken
        val deniedToken = tokenService.issue(
            LoginPrincipal(
                userId = 8,
                userType = 1,
                tenantId = 9,
                permissions = emptySet(),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    NotifyTemplateController(notifyTemplateCrudService, service).install(this)
                    UserMessageController(userMessageCrudService, service).install(this)
                }
            }
        }

        val canonicalCount = client.get("/system/user-message/get-unread-count") { bearerAuth(token) }
        val notifyCount = client.get("/system/notify-message/get-unread-count") { bearerAuth(token) }
        val page = client.get("/system/notify-message/page?pageNo=2&pageSize=5&type=repair") {
            bearerAuth(token)
        }
        val crudPage = client.get("/system/notify-template/page?pageNo=3&pageSize=4") {
            bearerAuth(token)
        }
        val deniedSend = client.post("/system/notify-template/send-notify") {
            bearerAuth(deniedToken)
            contentType(ContentType.Application.Json)
            setBody("{\"userId\":11,\"templateCode\":\"repair\",\"templateParams\":{}}")
        }
        val mapper = jacksonObjectMapper()

        assertEquals(403, mapper.readTree(deniedSend.body<String>())["code"].asInt())
        assertEquals(null, service.sendCommand)

        val send = client.post("/system/notify-template/send-notify") {
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody("{\"userId\":11,\"templateCode\":\"repair\",\"templateParams\":{}}")
        }

        assertEquals("12", mapper.readTree(canonicalCount.body<String>())["data"].asString())
        assertEquals("12", mapper.readTree(notifyCount.body<String>())["data"].asString())
        assertEquals(0, mapper.readTree(page.body<String>())["code"].asInt())
        assertEquals(0, mapper.readTree(crudPage.body<String>())["code"].asInt())
        assertEquals(listOf("repair"), service.pageQuery?.types)
        assertEquals(9L, service.pageQuery?.tenantId)
        assertEquals(2, service.pageQuery?.pageNo)
        assertEquals(3, notifyTemplateCrudService.pageNo)
        assertEquals(4, notifyTemplateCrudService.pageSize)
        assertEquals("99", mapper.readTree(send.body<String>())["data"].asString())
        assertEquals("repair", service.sendCommand?.templateCode)
        assertEquals(7L, service.actorUserId)
        assertEquals(9L, service.tenantId)
    }

    @Test
    fun `propagates token tenant to every user message read and mutation`() = testApplication {
        val service = RecordingMessageService()
        val crudService = TestUserMessageService()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf(
                    "GET:/system/user-message/**",
                    "POST:/system/user-message/**",
                    "PUT:/system/user-message/**",
                ),
                roles = emptySet(),
            ),
        ).accessToken
        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    UserMessageController(crudService, service).install(this)
                }
            }
        }

        val responses = listOf(
            client.get("/system/user-message/get?id=1&type=repair") { bearerAuth(token) },
            client.get("/system/user-message/tabs") { bearerAuth(token) },
            client.get("/system/user-message/unread-count") { bearerAuth(token) },
            client.post("/system/user-message/read?id=1") { bearerAuth(token) },
            client.post("/system/user-message/read-all") { bearerAuth(token) },
            client.put("/system/user-message/update-read?ids=1&ids=2") { bearerAuth(token) },
            client.put("/system/user-message/update-all-read") { bearerAuth(token) },
            client.get("/system/user-message/get-unread-list") { bearerAuth(token) },
            client.get("/system/user-message/get-unread-count") { bearerAuth(token) },
        )
        val mapper = jacksonObjectMapper()

        for (response in responses) {
            assertEquals(0, mapper.readTree(response.body<String>())["code"].asInt())
        }
        assertEquals(List(responses.size) { 9L }, service.observedTenantIds)
    }
}

private class RecordingMessageService : MessageApplicationService {
    var pageQuery: UserMessagePageInput? = null
    var sendCommand: NotifyTemplateSendInput? = null
    var actorUserId: Long? = null
    var tenantId: Long? = null
    val observedTenantIds = mutableListOf<Long?>()

    override suspend fun findPage(request: UserMessagePageInput): UserMessagePageOutput {
        observedTenantIds += request.tenantId
        pageQuery = request
        return UserMessagePageOutput(emptyList(), 0)
    }

    override suspend fun findMessage(
        id: Long,
        userId: Long,
        tenantId: Long?,
        types: List<String>?,
    ): UserMessageOutput? {
        observedTenantIds += tenantId
        return null
    }

    override suspend fun findTabs(userId: Long, tenantId: Long?, superAdmin: Boolean): List<MessageTabOutput> {
        observedTenantIds += tenantId
        return emptyList()
    }

    override suspend fun countUnread(userId: Long, tenantId: Long?, types: List<String>?): Long {
        observedTenantIds += tenantId
        return 12
    }

    override suspend fun markRead(
        id: Long,
        userId: Long,
        tenantId: Long?,
        types: List<String>?,
        actorUserId: Long?,
    ): Int {
        observedTenantIds += tenantId
        return 1
    }

    override suspend fun markAllRead(
        userId: Long,
        tenantId: Long?,
        types: List<String>?,
        actorUserId: Long?,
    ): Int {
        observedTenantIds += tenantId
        return 2
    }

    override suspend fun markIdsRead(
        ids: List<Long>,
        userId: Long,
        tenantId: Long?,
        actorUserId: Long?,
    ): Boolean {
        observedTenantIds += tenantId
        return true
    }

    override suspend fun sendNotify(
        actorUserId: Long?,
        tenantId: Long?,
        request: NotifyTemplateSendInput,
    ): Long {
        sendCommand = request
        this.actorUserId = actorUserId
        this.tenantId = tenantId
        return 99
    }
}
