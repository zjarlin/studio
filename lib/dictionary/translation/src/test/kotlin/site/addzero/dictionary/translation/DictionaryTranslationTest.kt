package site.addzero.dictionary.translation

import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.serialization.jackson3.jackson
import io.ktor.server.application.call
import io.ktor.server.application.install
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CommonResult

class DictionaryTranslationTest {
    @Test
    fun `adds dictionary text before response transformation`() = testApplication {
        val objectMapper = ObjectMapper()
        application {
            install(ContentNegotiation) {
                jackson()
            }
            configureDictionaryTranslation(objectMapper, TestLabelProvider, listOf(TestPayloadTranslator))
            routing {
                get("/payload") {
                    val payload = TestPayload(status = 1)
                    val response = CommonResult.success(payload)
                    call.respond(response)
                }
            }
        }

        val response = objectMapper.readTree(client.get("/payload").bodyAsText())

        assertEquals(1, response["data"]["status"].intValue())
        assertEquals("Enabled", response["data"]["status_dictText"].stringValue())
    }
}

private data class TestPayload(
    val status: Int,
)

private object TestPayloadTranslator : DictionaryObjectTranslator {
    override fun supports(value: Any): Boolean = value is TestPayload

    override fun collect(
        value: Any,
        output: ObjectNode,
        context: DictionaryTranslationContext,
    ) {
        val payload = value as TestPayload
        context.add(output, "status_dictText", "common_status", payload.status)
    }
}

private object TestLabelProvider : DictionaryLabelProvider {
    override suspend fun findLabels(lookups: Set<DictionaryLookup>): Map<DictionaryLookup, String> =
        lookups.associateWith { "Enabled" }
}
