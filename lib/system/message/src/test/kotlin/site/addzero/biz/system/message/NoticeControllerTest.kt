package site.addzero.biz.system.message

import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.post
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.message.generated.controller.NoticeController
import site.addzero.biz.system.message.generated.entity.Notice
import site.addzero.biz.system.message.generated.service.NoticePublishingService
import site.addzero.biz.system.message.generated.service.isNoticeEffective
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.time.LocalDateTime

class NoticeControllerTest {
    @Test
    fun `publishes notice with authenticated call context`() = testApplication {
        val callContextProvider = RequestCallContextProvider()
        val service = RecordingNoticeService(callContextProvider)
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = setOf("POST:/system/notice/**"),
                roles = emptySet(),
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
            configurePlatformWeb(callContextProvider = callContextProvider)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    NoticeController(TestNoticeService(), service).install(this)
                }
            }
        }

        val deniedResponse = client.post("/system/notice/publish?id=42") {
            bearerAuth(deniedToken)
        }
        val mapper = jacksonObjectMapper()

        assertEquals(403, mapper.readTree(deniedResponse.body<String>())["code"].asInt())
        assertEquals(null, service.id)

        val response = client.post("/system/notice/publish?id=42") {
            bearerAuth(token)
        }
        val body = mapper.readTree(response.body<String>())

        assertEquals(0, body["code"].asInt())
        assertEquals("42", body["data"]["id"].asString())
        assertEquals(42L, service.id)
        assertEquals(7L, service.context?.userId)
        assertEquals(9L, service.context?.visitTenantId)
    }
}

class NoticeEffectiveTest {
    @Test
    fun `checks inclusive notice effective range`() {
        val now = LocalDateTime.of(2026, 7, 30, 12, 0)

        assertEquals(true, isNoticeEffective(null, null, now))
        assertEquals(true, isNoticeEffective(now, now, now))
        assertEquals(false, isNoticeEffective(now.plusSeconds(1), null, now))
        assertEquals(false, isNoticeEffective(null, now.minusSeconds(1), now))
    }
}

private class RecordingNoticeService(
    private val callContextProvider: RequestCallContextProvider,
) : NoticePublishingService {
    var id: Long? = null
    var context: CallContext? = null

    override suspend fun publish(id: Long): Notice {
        val context = callContextProvider.current
        this.id = id
        this.context = context
        return Notice {
            this.id = id
            createTime = LocalDateTime.of(2026, 7, 30, 12, 0)
            updateTime = null
            creatorId = context.userId
            updaterId = context.userId
            tenantId = context.visitTenantId
            title = "停机通知"
            content = "设备维护"
            messageType = "notice"
            level = "1"
            publisherDept = "运维部"
            startTime = null
            endTime = null
            users = emptyList()
            depts = emptyList()
            roles = emptyList()
            publishedTime = LocalDateTime.of(2026, 7, 30, 12, 0)
        }
    }
}
