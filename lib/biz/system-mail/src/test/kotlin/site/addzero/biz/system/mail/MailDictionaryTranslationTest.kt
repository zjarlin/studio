package site.addzero.biz.system.mail


import site.addzero.biz.system.mail.generated.entity.*
import tools.jackson.databind.ObjectMapper
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test
import site.addzero.biz.system.mail.generated.entity.dictionary.generated.MailTemplateDictionaryTranslator
import site.addzero.dictionary.translation.DictionaryLabelProvider
import site.addzero.dictionary.translation.DictionaryLookup
import site.addzero.dictionary.translation.configureDictionaryTranslation
import site.addzero.platform.core.CommonResult
import site.addzero.platform.web.platformObjectMapper
import site.addzero.platform.web.configurePlatformWeb

class MailDictionaryTranslationTest {
    @Test
    fun `translates annotated Jimmer status through Ktor response interceptor`() = testApplication {
        val objectMapper = platformObjectMapper()
        application {
            configurePlatformWeb()
            configureDictionaryTranslation(
                objectMapper,
                EnabledLabelProvider,
                listOf(MailTemplateDictionaryTranslator()),
            )
            routing {
                get("/template") {
                    val template = MailTemplate {
                        id = 1
                        status = 1
                        name = "测试模板"
                        code = "test"
                        title = "标题"
                        content = "正文"
                    }
                    val response = CommonResult.success(template)
                    call.respond(response)
                }
            }
        }

        val response = objectMapper.readTree(client.get("/template").bodyAsText())

        assertEquals(1, response["data"]["status"].intValue())
        assertEquals("启用", response["data"]["status_dictText"].stringValue())
    }

    @Test
    fun `keeps response without dictionary fields unchanged`() = testApplication {
        val objectMapper = platformObjectMapper()
        application {
            configurePlatformWeb()
            configureDictionaryTranslation(
                objectMapper,
                EnabledLabelProvider,
                listOf(MailTemplateDictionaryTranslator()),
            )
            routing {
                get("/account") {
                    val account = MailAccount {
                        id = 1
                        mail = "admin@example.com"
                        host = "smtp.example.com"
                        port = 465
                    }
                    val response = CommonResult.success(account)
                    call.respond(response)
                }
            }
        }

        val response = objectMapper.readTree(client.get("/account").bodyAsText())

        assertFalse(response["data"].propertyNames().asSequence().any { name -> name.endsWith("_dictText") })
    }
}

private object EnabledLabelProvider : DictionaryLabelProvider {
    override suspend fun findLabels(lookups: Set<DictionaryLookup>): Map<DictionaryLookup, String> =
        lookups.associateWith { "启用" }
}
