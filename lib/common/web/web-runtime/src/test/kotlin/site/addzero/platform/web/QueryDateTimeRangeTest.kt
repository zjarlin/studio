package site.addzero.platform.web

import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.statement.bodyAsText
import io.ktor.server.application.call
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class QueryDateTimeRangeTest {
    @Test
    fun `reads repeated and indexed date time ranges`() = testApplication {
        application {
            routing {
                get("/range") {
                    val range = call.queryDateTimeRange("createTime")
                    val response = range.joinToString("|")
                    call.respondText(response)
                }
            }
        }

        val repeated = client.get("/range") {
            parameter("createTime[]", "2026-07-01 00:00:00")
            parameter("createTime[]", "2026-07-30 23:59:59")
        }
        val indexed = client.get("/range") {
            parameter("createTime[0]", "2026-08-01T00:00:00")
            parameter("createTime[1]", "2026-08-31T23:59:59")
        }

        assertEquals("2026-07-01T00:00|2026-07-30T23:59:59", repeated.bodyAsText())
        assertEquals("2026-08-01T00:00|2026-08-31T23:59:59", indexed.bodyAsText())
    }
}
