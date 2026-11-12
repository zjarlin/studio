package site.addzero.biz.system

import io.ktor.client.call.body
import io.ktor.client.request.bearerAuth
import io.ktor.client.request.get
import io.ktor.server.response.respond
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.config.generated.controller.SystemConfigController
import site.addzero.biz.system.dict.DictionaryTranslationStarter
import site.addzero.biz.system.dict.generated.controller.DictDataController
import site.addzero.biz.system.dict.generated.controller.DictTypeController
import site.addzero.biz.system.dict.generated.entity.DictData
import site.addzero.biz.system.dict.generated.entity.DictType
import site.addzero.biz.system.generated.dto.DictDataPageQuery
import site.addzero.biz.system.generated.dto.DictJdbc2EnumOptions
import site.addzero.biz.system.generated.dto.DictTypePageQuery
import site.addzero.dictionary.translation.DictionaryLabelProvider
import site.addzero.dictionary.translation.DictionaryLookup
import site.addzero.dictionary.translation.DictionaryObjectTranslator
import site.addzero.dictionary.translation.DictionaryTranslationContext
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.PageResult
import site.addzero.platform.web.JwtSettings
import site.addzero.platform.web.JwtTokenService
import site.addzero.platform.web.apiSecurityBoundary
import site.addzero.platform.web.configureJwtAuthentication
import site.addzero.platform.web.configurePlatformWeb
import tools.jackson.databind.node.ObjectNode
import tools.jackson.module.kotlin.jacksonObjectMapper

class SystemFoundationControllerTest {
    @Test
    fun `system foundation controllers preserve query parameter contract`() {
        val queries = RecordingSystemFoundationQueries()
        val configCrudService = TestSystemConfigService()
        val dictDataCrudService = TestDictDataService()
        val dictTypeCrudService = TestDictTypeService()
        val tokenService = JwtTokenService(JwtSettings("test-secret-must-have-at-least-32-characters"))
        val token = tokenService.issue(
            LoginPrincipal(
                userId = 1,
                userType = 1,
                tenantId = null,
                permissions = setOf(
                    "GET:/infra/config/**",
                    "GET:/system/dict-type/**",
                    "GET:/system/dict-data/**",
                ),
                roles = emptySet(),
            ),
        ).accessToken

        testApplication {
            application {
                configurePlatformWeb()
                configureJwtAuthentication(tokenService)
                routing {
                    apiSecurityBoundary {
                        SystemConfigController(configCrudService, queries).install(this)
                        DictDataController(dictDataCrudService, queries).install(this)
                        DictTypeController(dictTypeCrudService, queries).install(this)
                    }
                }
            }

            val configResponse = client.get("/infra/config/get-value-by-key?key=infra.swagger") { bearerAuth(token) }
            val dictResponse = client.get("/system/dict-data/type?type=common_status") { bearerAuth(token) }
            val pageResponse = client.get("/infra/config/page?pageNo=3&pageSize=4") { bearerAuth(token) }

            assertEquals(0, jacksonObjectMapper().readTree(configResponse.body<String>())["code"].asInt())
            assertEquals(0, jacksonObjectMapper().readTree(dictResponse.body<String>())["code"].asInt())
            assertEquals(0, jacksonObjectMapper().readTree(pageResponse.body<String>())["code"].asInt())
            assertEquals("infra.swagger", queries.configKey)
            assertEquals("common_status", queries.dictDataType)
            assertEquals(3, configCrudService.pageNo)
            assertEquals(4, configCrudService.pageSize)
        }
    }

    @Test
    fun `dictionary translation starter runs after automatic response wrapping`() = testApplication {
        val objectMapper = jacksonObjectMapper()
        application {
            configurePlatformWeb()
            DictionaryTranslationStarter(
                objectMapper,
                TestDictionaryLabelProvider,
                listOf(TestDictionaryPayloadTranslator),
            ).install(this)
            routing {
                get("/payload") {
                    val response = TestDictionaryPayload(status = 1)
                    call.respond(response)
                }
            }
        }

        val response = objectMapper.readTree(client.get("/payload").body<String>())

        assertEquals(0, response["code"].asInt())
        assertEquals(1, response["data"]["status"].asInt())
        assertEquals("启用", response["data"]["status_dictText"].asString())
    }
}

private data class TestDictionaryPayload(
    val status: Int,
)

private object TestDictionaryPayloadTranslator : DictionaryObjectTranslator {
    override fun supports(value: Any): Boolean = value is TestDictionaryPayload

    override fun collect(
        value: Any,
        output: ObjectNode,
        context: DictionaryTranslationContext,
    ) {
        val payload = value as TestDictionaryPayload
        context.add(output, "status_dictText", "common_status", payload.status)
    }
}

private object TestDictionaryLabelProvider : DictionaryLabelProvider {
    override suspend fun findLabels(lookups: Set<DictionaryLookup>): Map<DictionaryLookup, String> =
        lookups.associateWith { "启用" }
}

private class RecordingSystemFoundationQueries : SystemFoundationQueries {
    var configKey: String? = null
    var dictDataType: String? = null

    override suspend fun findConfigValues(key: String): List<String> {
        configKey = key
        return emptyList()
    }

    override suspend fun findConfigEntries(category: String): Map<String, String> = emptyMap()

    override suspend fun findDictDataPage(query: DictDataPageQuery): PageResult<DictData> = PageResult(emptyList(), 0)

    override suspend fun findDictDataByType(type: String): List<DictData> {
        dictDataType = type
        return emptyList()
    }

    override suspend fun findDictTypePage(query: DictTypePageQuery): PageResult<DictType> = PageResult(emptyList(), 0)

    override suspend fun findDictJdbc2EnumOptions(): DictJdbc2EnumOptions = DictJdbc2EnumOptions(
        targetModules = emptyList(),
        ownerPackages = emptyList(),
        outputPackages = emptyList(),
        defaultOutputMode = "source",
        defaultOutputPackage = "site.addzero.generated",
    )
}
