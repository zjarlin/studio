package site.addzero.biz.system.oauth2

import site.addzero.biz.system.oauth2.controller.OAuth2UserController


import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.oauth2.generated.dto.OAuth2BearerPrincipal
import site.addzero.biz.system.oauth2.generated.dto.OAuth2UserUpdateCommand
import site.addzero.biz.system.oauth2.generated.service.OAuth2BearerAuthenticator
import site.addzero.biz.system.oauth2.generated.service.OAuth2UserService
import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.auth.authentication
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.platform.web.configurePlatformWeb

class OAuth2UserControllerTest {
    @Test
    fun `authenticates opaque tokens and enforces user scopes`() = testApplication {
        val service = RecordingOAuth2UserService()
        val authenticator = object : OAuth2BearerAuthenticator {
            override suspend fun authenticate(token: String): OAuth2BearerPrincipal? = when (token) {
                "read-token" -> principal("user.read")
                "write-token" -> principal("user.write")
                "unscoped-token" -> principal()
                else -> null
            }
        }
        application {
            configurePlatformWeb()
            authentication {}
            routing { OAuth2UserController(service, authenticator).install(this) }
        }

        val read = client.get("/system/oauth2/user/get") { bearerAuth("read-token") }
        val update = client.put("/system/oauth2/user/update") {
            bearerAuth("write-token")
            contentType(ContentType.Application.Json)
            setBody(
                """{"nickname":"OAuth User","email":"oauth@example.com","mobile":"13800138000","sex":"1"}""",
            )
        }
        val forbidden = client.get("/system/oauth2/user/get") { bearerAuth("unscoped-token") }
        val unauthorized = client.get("/system/oauth2/user/get") { bearerAuth("invalid-token") }

        val mapper = jacksonObjectMapper()
        assertEquals(HttpStatusCode.OK, read.status)
        assertEquals("7", mapper.readTree(read.body<String>())["data"]["id"].asString())
        assertEquals(HttpStatusCode.OK, update.status)
        assertEquals("OAuth User", service.command?.nickname)
        assertEquals(7L, service.userId)
        assertEquals(9L, service.tenantId)
        assertEquals(403, mapper.readTree(forbidden.body<String>())["code"].asInt())
        assertEquals(HttpStatusCode.Unauthorized, unauthorized.status)
    }

    private fun principal(vararg scopes: String): OAuth2BearerPrincipal = OAuth2BearerPrincipal(
        login = site.addzero.platform.core.LoginPrincipal(
            userId = 7,
            userType = 2,
            tenantId = 9,
            permissions = emptySet(),
            roles = emptySet(),
        ),
        scopes = scopes.toSet(),
    )
}

private class RecordingOAuth2UserService : OAuth2UserService {
    var userId: Long? = null
    var tenantId: Long? = null
    var command: OAuth2UserUpdateCommand? = null

    override suspend fun findUser(userId: Long, tenantId: Long?): SystemUser = SystemUser {
        id = userId
        username = "oauth-user"
        nickname = "OAuth User"
        status = 1
    }.also {
        this.userId = userId
        this.tenantId = tenantId
    }

    override suspend fun updateUser(
        userId: Long,
        tenantId: Long?,
        request: OAuth2UserUpdateCommand,
    ): Boolean {
        this.userId = userId
        this.tenantId = tenantId
        this.command = request
        return true
    }
}
