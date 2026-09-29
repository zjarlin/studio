package site.addzero.studio.server

import io.ktor.client.request.get
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.serialization.jackson3.jackson
import io.ktor.server.application.install
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.security.administration.*
import site.addzero.studio.runtime.StudioAccessPolicy
import site.addzero.studio.runtime.StudioConfig
import tools.jackson.module.kotlin.jacksonObjectMapper

class AdministratorControllerTest {
    @Test
    fun `administrator update returns safe view and rejects invalid passwords before mutation`() = testApplication {
        val manager = RecordingAccountManager()
        application {
            install(ContentNegotiation) { jackson() }
            routing {
                StudioController(StudioConfig("example", apiBaseUrl = "/", enabled = true, administratorAccountManager = manager),
                    StudioAccessPolicy { true }, emptyList()).install(this)
            }
        }
        val updated = client.put("/console/api/administrator") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"operator","password":"private-secret"}""")
        }
        assertEquals(HttpStatusCode.OK, updated.status)
        val body = updated.bodyAsText()
        assertFalse(body.contains("private-secret"))
        assertFalse(body.contains("passwordHash"))
        assertEquals("operator", jacksonObjectMapper().readTree(body)["data"]["username"].asString())
        val invalid = client.put("/console/api/administrator") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"operator","password":"bad"}""")
        }
        assertEquals(HttpStatusCode.BadRequest, invalid.status)
        assertEquals(1, manager.updates)
        assertTrue(client.get("/console/api/administrator").bodyAsText().contains("operator"))
    }

    @Test
    fun `denied account update never reaches manager`() = testApplication {
        val manager = RecordingAccountManager()
        application {
            install(ContentNegotiation) { jackson() }
            routing {
                StudioController(StudioConfig("example", apiBaseUrl = "/", enabled = true, administratorAccountManager = manager),
                    StudioAccessPolicy { false }, emptyList()).install(this)
            }
        }
        val response = client.put("/console/api/administrator") {
            contentType(ContentType.Application.Json)
            setBody("""{"username":"operator","password":"private-secret"}""")
        }
        assertEquals(HttpStatusCode.Forbidden, response.status)
        assertEquals(0, manager.updates)
    }
}

private class RecordingAccountManager : AdministratorAccountManager {
    override val providerId = "database"
    private var username = "admin"
    var updates = 0
    override suspend fun read() = AdministratorAccount(username, true, providerId)
    override suspend fun update(change: AdministratorAccountChange): AdministratorAccount {
        updates++
        username = change.username
        return read()
    }
}
