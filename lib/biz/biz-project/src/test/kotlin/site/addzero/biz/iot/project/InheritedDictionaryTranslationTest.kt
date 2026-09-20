package site.addzero.biz.iot.project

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
import site.addzero.biz.iot.project.dictionary.generated.ExampleStatusPayloadDictionaryTranslator
import site.addzero.dictionary.translation.Dict
import site.addzero.dictionary.translation.DictionaryLabelProvider
import site.addzero.dictionary.translation.DictionaryLookup
import site.addzero.dictionary.translation.configureDictionaryTranslation
import site.addzero.platform.core.CommonResult
import site.addzero.platform.persistence.model.BaseStatus
import tools.jackson.databind.ObjectMapper

class InheritedDictionaryTranslationTest {
    @Test
    fun `translates inherited and directly annotated dictionary fields`() = testApplication {
        val objectMapper = ObjectMapper()
        application {
            install(ContentNegotiation) {
                jackson()
            }
            configureDictionaryTranslation(
                objectMapper,
                ExampleLabelProvider,
                listOf(ExampleStatusPayloadDictionaryTranslator()),
            )
            routing {
                get("/payload") {
                    val payload = ExampleStatusPayloadValue(status = 1, priority = 2)
                    val response = CommonResult.success(payload)
                    call.respond(response)
                }
            }
        }

        val response = objectMapper.readTree(client.get("/payload").bodyAsText())

        assertEquals("启用", response["data"]["status_dictText"].stringValue())
        assertEquals("紧急", response["data"]["priority_dictText"].stringValue())
    }
}

internal interface ExampleStatusPayload : BaseStatus {
    @get:Dict("example_priority")
    val priority: Int
}

internal data class ExampleStatusPayloadValue(
    override val status: Int,
    override val priority: Int,
) : ExampleStatusPayload

private object ExampleLabelProvider : DictionaryLabelProvider {
    override suspend fun findLabels(lookups: Set<DictionaryLookup>): Map<DictionaryLookup, String> =
        lookups.associateWith { lookup ->
            LABELS[lookup.code] ?: lookup.value
        }

    private val LABELS = mapOf(
        "common_status" to "启用",
        "example_priority" to "紧急",
    )
}
