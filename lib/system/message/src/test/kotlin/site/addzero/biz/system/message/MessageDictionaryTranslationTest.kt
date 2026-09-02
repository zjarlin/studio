package site.addzero.biz.system.message

import site.addzero.biz.system.message.generated.service.renderNotifyTemplate

import tools.jackson.databind.ObjectMapper
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.message.generated.dto.dictionary.generated.MessageTabOutputDictionaryTranslator
import site.addzero.biz.system.message.generated.dto.MessageTabOutput
import site.addzero.dictionary.translation.DictionaryLabelProvider
import site.addzero.dictionary.translation.DictionaryLookup
import site.addzero.dictionary.translation.configureDictionaryTranslation
import site.addzero.platform.core.CommonResult
import site.addzero.platform.web.platformObjectMapper
import site.addzero.platform.web.configurePlatformWeb

class MessageDictionaryTranslationTest {
    @Test
    fun `translates ordinary response model through Ktor response interceptor`() = testApplication {
        val objectMapper = platformObjectMapper()
        application {
            configurePlatformWeb()
            configureDictionaryTranslation(
                objectMapper,
                RepairLabelProvider,
                listOf(MessageTabOutputDictionaryTranslator()),
            )
            routing {
                get("/tab") {
                    val message = MessageTabOutput("repair", 3)
                    val response = CommonResult.success(message)
                    call.respond(response)
                }
            }
        }

        val response = objectMapper.readTree(client.get("/tab").bodyAsText())

        assertEquals("repair", response["data"]["type"].stringValue())
        assertEquals("3", response["data"]["unreadCount"].stringValue())
        assertEquals("维修任务", response["data"]["type_dictText"].stringValue())
    }

    @Test
    fun `renders all supported template placeholders and clears unresolved values`() {
        val rendered = renderNotifyTemplate(
            "{{first}}-\${second}-{third}-{missing}",
            mapOf("first" to 1, "second" to 2, "third" to 3),
        )

        assertEquals("1-2-3-", rendered)
    }
}

private object RepairLabelProvider : DictionaryLabelProvider {
    override suspend fun findLabels(lookups: Set<DictionaryLookup>): Map<DictionaryLookup, String> =
        lookups.associateWith { "维修任务" }
}
