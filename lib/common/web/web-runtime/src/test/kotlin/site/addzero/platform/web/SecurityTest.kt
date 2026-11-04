package site.addzero.platform.web

import tools.jackson.module.kotlin.jacksonObjectMapper
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.options
import io.ktor.client.request.put
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.server.application.call
import io.ktor.server.response.header
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.put
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.core.LoginPrincipal

class SecurityTest {
    @Test
    fun `frontend GET preflight allows cache headers`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                get("/guarded") {
                    call.respondText("ok")
                }
            }
        }

        val response = client.options("/guarded") {
            header(HttpHeaders.Origin, "http://localhost:5173")
            header(HttpHeaders.AccessControlRequestMethod, HttpMethod.Get.value)
            header(
                HttpHeaders.AccessControlRequestHeaders,
                "authorization,cache-control,pragma,range,if-range,if-none-match,if-modified-since",
            )
        }

        assertEquals(200, response.status.value)
        assertEquals("http://localhost:5173", response.headers[HttpHeaders.AccessControlAllowOrigin])
    }

    @Test
    fun `cross origin download exposes content disposition`() = testApplication {
        application {
            configurePlatformWeb()
            routing {
                get("/download") {
                    call.response.header(HttpHeaders.AcceptRanges, "bytes")
                    call.response.header(HttpHeaders.ContentRange, "bytes 2-5/10")
                    call.response.header(HttpHeaders.ContentDisposition, "attachment; filename=\"example.xls\"")
                    call.response.header(HttpHeaders.ETag, "\"file-v1\"")
                    call.response.header(HttpHeaders.LastModified, "Wed, 12 Aug 2026 12:00:00 GMT")
                    call.respondText("file")
                }
            }
        }

        val response = client.get("/download") {
            header(HttpHeaders.Origin, "http://localhost:5173")
        }
        val exposedHeaders = response.headers[HttpHeaders.AccessControlExposeHeaders].orEmpty()

        assertEquals(200, response.status.value)
        assertEquals("http://localhost:5173", response.headers[HttpHeaders.AccessControlAllowOrigin])
        val exposedHeaderNames = exposedHeaders.split(',').map(String::trim).toSet()
        assertEquals(true, exposedHeaderNames.containsAll(setOf(
            HttpHeaders.AcceptRanges,
            HttpHeaders.ContentRange,
            HttpHeaders.ContentDisposition,
            HttpHeaders.ETag,
        )))
    }

    @Test
    fun `visit tenant header cannot bypass permission`() {
        val tokenService = JwtTokenService(JwtSettings(secret = "test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 1,
                userType = 1,
                tenantId = 10,
                permissions = setOf("GET:/guarded"),
                roles = emptySet(),
            ),
        ).accessToken

        testApplication {
            application {
                configurePlatformWeb()
                configureJwtAuthentication(tokenService)
                routing {
                    apiSecurityBoundary {
                        get("/guarded") {
                            call.callContext()
                            call.respondText("ok")
                        }
                    }
                }
            }

            val response = client.get("/guarded") {
                bearerAuth(token)
                header("visit-tenant-id", "20")
            }
            val json = jacksonObjectMapper().readTree(response.body<String>())

            assertEquals(200, response.status.value)
            assertEquals(403, json["code"].asInt())
            assertEquals("您无权切换租户", json["msg"].asString())
        }
    }

    @Test
    fun `访问租户默认归属租户且仅授权后可跨租户`() {
        val tokenService = JwtTokenService(JwtSettings(secret = "test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 1,
                userType = 1,
                tenantId = 10,
                permissions = setOf("GET:/guarded", "GET:/system/tenant/**"),
                roles = emptySet(),
            ),
        ).accessToken

        testApplication {
            application {
                configurePlatformWeb()
                configureJwtAuthentication(tokenService)
                routing {
                    apiSecurityBoundary {
                        get("/guarded") {
                            val context = call.callContext()
                            val response = context.visitTenantId.toString()
                            call.respondText(response)
                        }
                    }
                }
            }

            val defaultResponse = client.get("/guarded") {
                bearerAuth(token)
            }
            val delegatedResponse = client.get("/guarded") {
                bearerAuth(token)
                header("visit-tenant-id", "20")
            }

            assertEquals("10", defaultResponse.body<String>())
            assertEquals("20", delegatedResponse.body<String>())
        }
    }

    @Test
    fun `开发权限旁路仍从 bearer token 获取真实主体`() = testApplication {
        val tokenService = JwtTokenService(JwtSettings(secret = "test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 7,
                userType = 1,
                tenantId = 9,
                permissions = emptySet(),
                roles = emptySet(),
            ),
        ).accessToken

        application {
            configurePlatformWeb()
            configureJwtAuthentication(
                tokenService = tokenService,
                restPermissionValidationEnabled = false,
            )
            routing {
                apiSecurityBoundary {
                    get("/guarded") {
                        val context = call.callContext()
                        val response = "${context.principal?.userId}:${context.principal?.tenantId}"
                        call.respondText(response)
                    }
                }
            }
        }

        val authenticated = client.get("/guarded") {
            bearerAuth(token)
        }
        val missingToken = jacksonObjectMapper().readTree(client.get("/guarded").body<String>())
        val invalidToken = jacksonObjectMapper().readTree(
            client.get("/guarded") { bearerAuth("invalid-token") }.body<String>(),
        )

        assertEquals("7:9", authenticated.body<String>())
        assertEquals(401, missingToken["code"].asInt())
        assertEquals(401, invalidToken["code"].asInt())
    }

    @Test
    fun `开发免认证使用配置的开发主体`() = testApplication {
        val tokenService = JwtTokenService(JwtSettings(secret = "test-secret-must-have-at-least-32-characters"))
        val developmentPrincipal = LoginPrincipal(
            userId = 7,
            userType = 2,
            tenantId = 9,
            permissions = setOf("*:*"),
            roles = setOf("super_admin"),
        )

        application {
            configurePlatformWeb()
            configureJwtAuthentication(
                tokenService = tokenService,
                developmentPrincipal = developmentPrincipal,
            )
            routing {
                apiSecurityBoundary {
                    get("/guarded") {
                        val context = call.callContext()
                        val response = "${context.principal?.userId}:${context.principal?.tenantId}"
                        call.respondText(response)
                    }
                }
            }
        }

        val response = client.get("/guarded")

        assertEquals("7:9", response.body<String>())
    }

    @Test
    fun `API routes are protected by default and anonymous routes opt out`() = testApplication {
        val tokenService = JwtTokenService(JwtSettings(secret = "test-secret-must-have-at-least-32-characters"))

        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    get("/guarded") {
                        call.respondText("guarded")
                    }
                    allowAnonymous {
                        get("/public") {
                            call.respondText("public")
                        }
                    }
                }
            }
        }

        val guarded = jacksonObjectMapper().readTree(client.get("/guarded").body<String>())

        assertEquals(401, guarded["code"].asInt())
        assertEquals("public", client.get("/public").body<String>())
    }

    @Test
    fun `REST operation 直接作为权限`() = testApplication {
        val tokenService = JwtTokenService(JwtSettings(secret = "test-secret-must-have-at-least-32-characters"))
        val allowedToken = tokenService.token(setOf("GET:/items/{id}"))
        val resourceToken = tokenService.token(setOf("GET:/items/**"))
        val legacyToken = tokenService.token(setOf("system:item:query"))

        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    get("/items/{id}") {
                        call.respondText("ok")
                    }
                }
            }
        }

        assertEquals("ok", client.get("/items/7") { bearerAuth(allowedToken) }.body<String>())
        assertEquals("ok", client.get("/items/7") { bearerAuth(resourceToken) }.body<String>())
        val rejected = jacksonObjectMapper().readTree(
            client.get("/items/7") { bearerAuth(legacyToken) }.body<String>(),
        )
        assertEquals(403, rejected["code"].asInt())
        assertEquals("缺少权限: GET:/items/{id}", rejected["msg"].asString())
    }

    @Test
    fun `REST permission 排除宿主 API 前缀`() = testApplication {
        val tokenService = JwtTokenService(JwtSettings(secret = "test-secret-must-have-at-least-32-characters"))
        val token = tokenService.token(setOf("PUT:/settings"))

        application {
            configurePlatformWeb()
            configureJwtAuthentication(tokenService, restPermissionPathPrefix = "/admin-api")
            routing {
                apiSecurityBoundary {
                    put("/admin-api/settings") {
                        call.respondText("ok")
                    }
                }
            }
        }

        assertEquals("ok", client.put("/admin-api/settings") { bearerAuth(token) }.body<String>())
    }

    private fun JwtTokenService.token(permissions: Set<String>): String = issue(
        LoginPrincipal(
            userId = 1,
            userType = 1,
            tenantId = null,
            permissions = permissions,
            roles = emptySet(),
        ),
    ).accessToken
}
