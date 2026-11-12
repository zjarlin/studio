package site.addzero.biz.system.config

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.SystemFoundationQueries
import site.addzero.biz.system.dict.generated.entity.DictData
import site.addzero.biz.system.dict.generated.entity.DictType
import site.addzero.biz.system.generated.dto.DictDataPageQuery
import site.addzero.biz.system.generated.dto.DictJdbc2EnumOptions
import site.addzero.biz.system.generated.dto.DictTypePageQuery
import site.addzero.platform.core.PageResult
import site.addzero.platform.web.platformObjectMapper

class RuntimeConfigurationProviderTest {
    @Test
    fun `按值形状解码 UI 分类下的配置项`() = runBlocking {
        val queries = FakeQueries(
            mapOf(
                "title" to "示例平台",
                "showTagsView" to "false",
                "showFooter" to "true",
                "footer" to "",
                "login" to """{"layout":"centered"}""",
                "devtools" to """{"enabled":true,"roles":["super_admin"]}""",
                "broken" to "{not json",
            ),
        )
        val provider = UiRuntimeConfigurationProvider(queries, platformObjectMapper())

        val config = provider.provide()

        assertEquals("ui", queries.requestedCategory)
        assertEquals("示例平台", config["title"])
        assertEquals(false, config["showTagsView"])
        assertEquals(true, config["showFooter"])
        assertEquals("", config["footer"])
        assertEquals(mapOf("layout" to "centered"), config["login"])
        assertEquals(mapOf("enabled" to true, "roles" to listOf("super_admin")), config["devtools"])
        assertEquals("{not json", config["broken"])
        assertEquals(queries.rows.keys, config.keys)
    }

    @Test
    fun `null 字面量下发为 null 而不是字符串`() = runBlocking {
        val provider = UiRuntimeConfigurationProvider(FakeQueries(mapOf("logo" to " null ")), platformObjectMapper())

        assertEquals(mapOf("logo" to null), provider.provide())
    }

    private class FakeQueries(val rows: Map<String, String>) : SystemFoundationQueries {
        var requestedCategory: String? = null

        override suspend fun findConfigValues(key: String): List<String> = emptyList()

        override suspend fun findConfigEntries(category: String): Map<String, String> {
            requestedCategory = category
            return rows
        }

        override suspend fun findDictDataPage(query: DictDataPageQuery): PageResult<DictData> =
            PageResult(emptyList(), 0)

        override suspend fun findDictDataByType(type: String): List<DictData> = emptyList()

        override suspend fun findDictTypePage(query: DictTypePageQuery): PageResult<DictType> =
            PageResult(emptyList(), 0)

        override suspend fun findDictJdbc2EnumOptions(): DictJdbc2EnumOptions = DictJdbc2EnumOptions(
            targetModules = emptyList(),
            ownerPackages = emptyList(),
            outputPackages = emptyList(),
            defaultOutputMode = "source",
            defaultOutputPackage = "site.addzero.generated",
        )
    }
}
