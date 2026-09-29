package site.addzero.starter.security

import at.favre.lib.crypto.bcrypt.BCrypt
import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.config.MapApplicationConfig
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.koin.dsl.module
import org.koin.ktor.plugin.Koin
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.callContext
import site.addzero.platform.web.configurePlatformWeb
import site.addzero.starter.web.ApplicationConfigApiRoutingConfigSpi
import site.addzero.starter.web.installApiControllers
import tools.jackson.module.kotlin.jacksonObjectMapper

class EnvironmentSecurityStarterTest {
    @Test
    fun `开发免认证使用配置的管理员主体`() = testApplication {
        val applicationConfig = MapApplicationConfig(
            "app.jwt.secret" to "test-secret-must-have-at-least-32-characters",
            "app.admin.passwordHash" to BCrypt.withDefaults().hashToString(12, "secret".toCharArray()),
            "app.admin.userId" to "42",
            "app.admin.tenantId" to "7",
            "app.security.tokenValidation" to "false",
            "app.security.restPermissionValidation" to "false",
        )
        val config = ApplicationConfigSecurityConfigSpi(applicationConfig)
        val tokenService = JwtTokenService(config.jwtSettings)
        val apiRoutingConfig = ApplicationConfigApiRoutingConfigSpi(
            MapApplicationConfig("app.web.apiPrefix" to "/admin-api"),
        )
        application {
            install(Koin) {
                modules(
                    module {
                        single<SecurityConfigSpi> { config }
                        single<UserAuthenticator> { EnvironmentUserAuthenticator(config) }
                        single { tokenService }
                    },
                )
            }
            configurePlatformWeb()
            SecurityStarter(
                config,
                AuthenticationRequestVerification(emptyList()),
                tokenService,
                apiRoutingConfig,
            ).install(this)
            routing {
                installApiControllers(apiRoutingConfig.prefix) {
                    get("/whoami") {
                        val principal = call.callContext().principal
                        val response = "${principal?.userId}:${principal?.tenantId}"
                        call.respondText(response)
                    }
                }
            }
        }
        val response = client.get("/admin-api/whoami")

        assertEquals("42:7", response.body<String>())
    }

    @Test
    fun `宿主数据库启用但无请求校验器时不要求持久化缓存`() = testApplication {
        val applicationConfig = MapApplicationConfig(
            "app.databaseConfig.path" to "app.studio.database",
            "app.studio.database.jdbcUrl" to "jdbc:postgresql://localhost:5432/studio",
            "app.jwt.secret" to "test-secret-must-have-at-least-32-characters",
            "app.admin.passwordHash" to BCrypt.withDefaults().hashToString(12, "secret".toCharArray()),
        )
        val config = ApplicationConfigSecurityConfigSpi(applicationConfig)
        val authenticationRequestVerification = AuthenticationRequestVerification(emptyList())
        val apiRoutingConfig = ApplicationConfigApiRoutingConfigSpi(MapApplicationConfig())
        val tokenService = JwtTokenService(config.jwtSettings)
        application {
            install(Koin) {
                modules(
                    module {
                        single<SecurityConfigSpi> { config }
                        single<UserAuthenticator> { EnvironmentUserAuthenticator(config) }
                        single { tokenService }
                    },
                )
            }
            configurePlatformWeb()
            SecurityStarter(config, authenticationRequestVerification, tokenService, apiRoutingConfig).install(this)
        }

        val response = client.post("/system/auth/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"admin","password":"secret"}""")
        }
        val invalidTenantHeader = client.post("/system/auth/login") {
            header("tenant-id", "invalid")
            contentType(ContentType.Application.Json)
            setBody("""{"username":"admin","password":"secret"}""")
        }

        assertEquals(0, jacksonObjectMapper().readTree(response.body<String>())["code"].asInt())
        assertEquals(400, jacksonObjectMapper().readTree(invalidTenantHeader.body<String>())["code"].asInt())
    }

    @Test
    fun `无业务用户 provider 时在配置前缀下安装环境认证路由`() = testApplication {
        val applicationConfig = MapApplicationConfig(
            "app.jwt.secret" to "test-secret-must-have-at-least-32-characters",
            "app.admin.passwordHash" to BCrypt.withDefaults().hashToString(12, "secret".toCharArray()),
        )
        val config = ApplicationConfigSecurityConfigSpi(applicationConfig)
        val authenticationRequestVerification = AuthenticationRequestVerification(emptyList())
        val apiRoutingConfig = ApplicationConfigApiRoutingConfigSpi(
            MapApplicationConfig("app.web.apiPrefix" to "/admin-api"),
        )
        application {
            install(Koin) {
                modules(
                    module {
                        single<SecurityConfigSpi> { config }
                        single<UserAuthenticator> { EnvironmentUserAuthenticator(config) }
                        single { JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters")) }
                    },
                )
            }
            configurePlatformWeb()
            SecurityStarter(
                config,
                authenticationRequestVerification,
                JwtTokenService(config.jwtSettings),
                apiRoutingConfig,
            ).install(this)
        }

        val response = client.post("/admin-api/system/auth/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"admin","password":"secret"}""")
        }
        val json = jacksonObjectMapper().readTree(response.body<String>())

        assertEquals(HttpStatusCode.OK, response.status)
        assertEquals(0, json["code"].asInt())
        val unprefixed = jacksonObjectMapper().readTree(client.post("/system/auth/login").body<String>())
        assertEquals(404, unprefixed["code"].asInt())
    }

    @Test
    fun `logout revokes access and refresh tokens from the same login`() = testApplication {
        val applicationConfig = MapApplicationConfig(
            "app.jwt.secret" to "test-secret-must-have-at-least-32-characters",
            "app.admin.passwordHash" to BCrypt.withDefaults().hashToString(12, "secret".toCharArray()),
            "app.security.restPermissionValidation" to "false",
        )
        val config = ApplicationConfigSecurityConfigSpi(applicationConfig)
        val tokenService = JwtTokenService(config.jwtSettings)
        val apiRoutingConfig = ApplicationConfigApiRoutingConfigSpi(MapApplicationConfig())
        application {
            install(Koin) {
                modules(
                    module {
                        single<SecurityConfigSpi> { config }
                        single<UserAuthenticator> { EnvironmentUserAuthenticator(config) }
                        single { tokenService }
                    },
                )
            }
            configurePlatformWeb()
            SecurityStarter(
                config,
                AuthenticationRequestVerification(emptyList()),
                tokenService,
                apiRoutingConfig,
            ).install(this)
        }

        val login = client.post("/system/auth/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"admin","password":"secret"}""")
        }
        val loginData = jacksonObjectMapper().readTree(login.body<String>())["data"]
        val accessToken = loginData["accessToken"].asString()
        val refreshToken = loginData["refreshToken"].asString()

        val logout = client.post("/system/auth/logout") {
            bearerAuth(accessToken)
        }
        val accessAfterLogout = client.get("/system/auth/get-permission-info") {
            bearerAuth(accessToken)
        }
        val refreshAfterLogout = client.post("/system/auth/refresh-token?refreshToken=$refreshToken")

        assertEquals(0, jacksonObjectMapper().readTree(logout.body<String>())["code"].asInt())
        assertEquals(401, jacksonObjectMapper().readTree(accessAfterLogout.body<String>())["code"].asInt())
        assertEquals(401, jacksonObjectMapper().readTree(refreshAfterLogout.body<String>())["code"].asInt())
    }

    @Test
    fun `外部 JWT 身份模式不暴露本地登录入口`() = testApplication {
        val applicationConfig = MapApplicationConfig(
            "app.identity.mode" to "EXTERNAL_JWT",
            "app.jwt.secret" to "test-secret-must-have-at-least-32-characters",
            "app.admin.passwordHash" to BCrypt.withDefaults().hashToString(12, "secret".toCharArray()),
        )
        val config = ApplicationConfigSecurityConfigSpi(applicationConfig)
        val authenticationRequestVerification = AuthenticationRequestVerification(emptyList())
        val apiRoutingConfig = ApplicationConfigApiRoutingConfigSpi(
            MapApplicationConfig("app.web.apiPrefix" to "/admin-api"),
        )
        val tokenService = JwtTokenService(config.jwtSettings)
        application {
            install(Koin) {
                modules(
                    module {
                        single<SecurityConfigSpi> { config }
                        single<UserAuthenticator> { EnvironmentUserAuthenticator(config) }
                        single { tokenService }
                    },
                )
            }
            configurePlatformWeb()
            SecurityStarter(config, authenticationRequestVerification, tokenService, apiRoutingConfig).install(this)
        }

        val response = client.post("/admin-api/system/auth/login") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"admin","password":"secret"}""")
        }

        assertEquals(404, jacksonObjectMapper().readTree(response.body<String>())["code"].asInt())

        val token = tokenService.issue(
            LoginPrincipal(
                userId = 42,
                userType = 2,
                tenantId = 7,
                permissions = setOf("GET:/system/auth/get-permission-info"),
                roles = setOf("operator"),
            ),
        ).accessToken
        val permissionInfo = jacksonObjectMapper().readTree(
            client.get("/admin-api/system/auth/get-permission-info") { bearerAuth(token) }.body<String>(),
        )["data"]

        assertEquals("42", permissionInfo["user"]["username"].asString())
        assertEquals("operator", permissionInfo["roles"][0].asString())
        assertEquals("GET:/system/auth/get-permission-info", permissionInfo["permissions"][0].asString())
    }
}
