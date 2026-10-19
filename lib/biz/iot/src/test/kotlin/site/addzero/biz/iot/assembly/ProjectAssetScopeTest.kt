package site.addzero.biz.iot.assembly

import com.zaxxer.hikari.HikariDataSource
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.RequestCallContextProvider
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.nio.file.Path
import kotlin.test.assertEquals

class ProjectAssetScopeTest {
    @TempDir lateinit var directory: Path

    @Test
    fun `真实认证完成后校验项目成员和资产归属`() = testApplication {
        val source = HikariDataSource().apply {
            jdbcUrl = "jdbc:sqlite:${directory.resolve("scope.db")}"
            maximumPoolSize = 1
        }
        source.connection.use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("CREATE TABLE iot_project(id INTEGER PRIMARY KEY,name TEXT,creator INTEGER,deleted INTEGER DEFAULT 0)")
                statement.execute("CREATE TABLE iot_project_do_user_mapping(iot_project_do_id INTEGER,user_id INTEGER)")
                statement.execute("CREATE TABLE iot_device(id INTEGER PRIMARY KEY,project_id INTEGER,deleted INTEGER DEFAULT 0)")
                statement.execute("INSERT INTO iot_project(id,name,creator) VALUES (10,'甲',1),(20,'乙',2)")
                statement.execute("INSERT INTO iot_device(id,project_id) VALUES (42,10),(43,20)")
            }
        }
        val context = RequestCallContextProvider()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(LoginPrincipal(1, 1, 1, setOf("GET:/iot/device/**"), emptySet())).accessToken
        application {
            configurePlatformWeb(callContextProvider = context)
            configureJwtAuthentication(tokenService)
            routing {
                apiSecurityBoundary {
                    route("/iot/device") {
                        AssemblyTestServices(source).controller(context).install(this, AssemblyKind.DEVICE)
                    }
                }
            }
        }
        suspend fun code(project: String, query: String = "", authenticated: Boolean = true): Int {
            val response = client.get("/iot/device/assembly/capabilities$query") {
                if (authenticated) bearerAuth(token)
                header("project-id", project)
            }
            return jacksonObjectMapper().readTree(response.bodyAsText())["code"].asInt()
        }
        try {
            assertEquals(0, code("10", "?id=42&projectId=10"))
            assertEquals(403, code("10", "?id=43"))
            assertEquals(403, code("10", "?projectId=20"))
            assertEquals(403, code("20"))
            assertEquals(401, code("10", authenticated = false))
        } finally {
            source.close()
        }
    }
}
