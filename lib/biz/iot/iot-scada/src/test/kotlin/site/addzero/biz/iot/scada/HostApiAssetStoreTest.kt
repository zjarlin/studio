package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.platform.core.AuthorizationException
import site.addzero.platform.core.NotFoundException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class HostApiAssetStoreTest {
    @Test
    fun `上传声明重开保留参数模板且业务租户之间隔离`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("host-upload.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        val content = mapOf("transport" to "host", "method" to "POST", "url" to "/business/import", "requestType" to "multipart", "params" to "{{params}}")
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext()
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "host_import", name = "导入", kind = "API", content = content))
        }
        DatabaseRuntime.createDataSource(config).use { source ->
            val context = ScadaTestContext()
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)
            context.permissions = emptySet()
            assertEquals(content, store.apiContent("host_import"))
            context.tenant = 2
            assertFailsWith<NotFoundException> { store.apiContent("host_import") }
        }
    }

    @Test
    fun `文件下载声明完整持久化并且不向其他租户公开`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("host-download.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        val content = mapOf("transport" to "host", "method" to "GET", "url" to "/business/export", "params" to "{{params}}", "responseType" to "blob")
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext()
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)
            store.saveResource(ScadaResourceSave(expectedRevision = "0", code = "host_export", name = "导出", kind = "API", content = content))
        }
        DatabaseRuntime.createDataSource(config).use { source ->
            val context = ScadaTestContext()
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)
            context.permissions = emptySet()
            assertEquals(content, store.apiContent("host_export"))
            context.tenant = 2
            assertFailsWith<NotFoundException> { store.apiContent("host_export") }
        }
    }

    @Test
    fun `宿主接口声明真实保存重开且按租户隔离普通运行用户可读`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("host-api.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        val content = mapOf("transport" to "host", "method" to "POST", "url" to "/business/items/{{id}}", "params" to "{{params}}", "data" to "{{data}}")
        val input = ScadaResourceSave(expectedRevision = "0", code = "host_save", name = "宿主接口", kind = "API", content = content)
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext()
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)
            val saved = store.saveResource(input).assets.single()
            assertEquals(content, saved.content)
            assertEquals(content, store.apiContent("host_save"))
            assertFailsWith<NotFoundException> { store.apiContent("missing") }
            context.tenant = 2
            assertTrue(store.state().assets.isEmpty())
            assertFailsWith<NotFoundException> { store.apiContent("host_save") }
            val otherContent = content + ("url" to "/other-tenant/items")
            store.saveResource(input.copy(content = otherContent))
            assertEquals(otherContent, store.apiContent("host_save"))
            context.tenant = 1
            context.permissions = emptySet()
            assertEquals(content, store.state().assets.single().content)
            assertEquals(content, store.apiContent("host_save"))
            assertFailsWith<AuthorizationException> { store.saveResource(input) }
        }
        DatabaseRuntime.createDataSource(config).use { source ->
            val context = ScadaTestContext()
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)
            assertEquals(content, store.state().assets.single().content)
            assertEquals(content, store.apiContent("host_save"))
            val saved = store.state().assets.single()
            store.deleteResource(ScadaResourceDelete(saved.id, saved.revision))
            assertFailsWith<NotFoundException> { store.apiContent("host_save") }
        }
    }

    @Test
    fun `首次加载为当前租户补齐九个页面接口且普通读取权限可读取`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("default-apis-current.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext().apply { permissions = emptySet() }
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)
            assertTrue(store.state().assets.isEmpty())

            val state = store.ensureDefaultApis()
            val apis = state.assets.filter { it.kind == "API" }
            assertEquals(9, apis.size)
            assertEquals(defaultApiCodes, apis.map { it.code }.toSet())
            assertEquals(defaultApiNames, apis.associate { it.code to it.name })
            for ((code, content) in expectedDefaultApiContent) {
                assertEquals(content, store.apiContent(code))
            }

            assertFailsWith<AuthorizationException> {
                store.saveResource(
                    ScadaResourceSave(
                        expectedRevision = "0",
                        code = "user_api",
                        name = "用户接口",
                        kind = "API",
                        content = mapOf("transport" to "host", "method" to "GET", "url" to "/user/api"),
                    ),
                )
            }
        }
    }

    @Test
    fun `新租户独立初始化且不会读取其他租户的默认接口`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("default-apis-tenants.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext().apply { permissions = emptySet() }
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)
            val firstTenant = store.ensureDefaultApis()

            context.tenant = 2
            assertTrue(store.state().assets.isEmpty())
            val secondTenant = store.ensureDefaultApis()
            assertEquals(defaultApiCodes, secondTenant.assets.filter { it.kind == "API" }.map { it.code }.toSet())

            context.tenant = 1
            val reloaded = store.ensureDefaultApis()
            val firstApiIds = firstTenant.assets.filter { it.kind == "API" }.map { it.id }
            val secondApiIds = secondTenant.assets.filter { it.kind == "API" }.map { it.id }.toSet()
            assertEquals(firstApiIds, reloaded.assets.filter { it.kind == "API" }.map { it.id })
            assertTrue(firstApiIds.intersect(secondApiIds).isEmpty())
        }
    }

    @Test
    fun `重复初始化保持资产标识和修订不变`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("default-apis-idempotent.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext()
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)

            val first = store.ensureDefaultApis()
            val second = store.ensureDefaultApis()
            assertEquals(first.revision, second.revision)
            assertEquals(
                first.assets.filter { it.kind == "API" },
                second.assets.filter { it.kind == "API" },
            )
            assertEquals(9, second.assets.count { it.kind == "API" })
        }
    }

    @Test
    fun `同名用户接口原样保留且不会创建重复默认项`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("default-apis-user-owned.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext()
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)
            val userContent = mapOf("transport" to "host", "method" to "GET", "url" to "/user/page")
            store.saveResource(
                ScadaResourceSave(
                    expectedRevision = "0",
                    code = "user_page_read",
                    name = "读取发布页面",
                    kind = "API",
                    content = userContent,
                ),
            )

            val state = store.ensureDefaultApis()
            val userAsset = state.assets.single { it.code == "user_page_read" }
            assertEquals("读取发布页面", userAsset.name)
            assertEquals(userContent, userAsset.content)
            assertEquals(9, state.assets.count { it.kind == "API" })
            assertTrue(state.assets.none { it.code == "scada_page_read" })
        }
    }

    @Test
    fun `已归档同名接口保持归档且初始化不会恢复`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("default-apis-archived.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            migrateScadaTestDatabase(source, config)
            val context = ScadaTestContext()
            val store = ScadaAssetStore(AssemblyDatabase(source, context), context)
            val saved = store.ensureDefaultApis().assets.single { it.code == "scada_page_read" }
            store.deleteResource(ScadaResourceDelete(saved.id, saved.revision))

            val state = store.ensureDefaultApis()
            assertEquals(8, state.assets.count { it.kind == "API" })
            assertTrue(state.assets.none { it.code == "scada_page_read" })
            assertEquals("scada_page_read", store.archived("API", 1, 10).list.single().code)
        }
    }

    private val defaultApiCodes = setOf(
        "scada_page_read",
        "scada_page_history",
        "scada_page_publish",
        "scada_page_rollback",
        "page_api_7d99c3fec2169696c7e3",
        "page_api_0a36a5119818202dee10",
        "page_api_07bf0a60bd2125c436e2",
        "page_api_3153e05ddfb1a9caeb3d",
        "page_api_27a2a0246513954b8ac6",
    )

    private val defaultApiNames = mapOf(
        "scada_page_read" to "读取发布页面",
        "scada_page_history" to "读取发布历史",
        "scada_page_publish" to "发布页面",
        "scada_page_rollback" to "回滚发布页面",
        "page_api_7d99c3fec2169696c7e3" to "读取个人资料",
        "page_api_0a36a5119818202dee10" to "读取当前权限",
        "page_api_07bf0a60bd2125c436e2" to "上传头像",
        "page_api_3153e05ddfb1a9caeb3d" to "更新个人资料",
        "page_api_27a2a0246513954b8ac6" to "更新登录密码",
    )

    private val expectedDefaultApiContent = mapOf(
        "scada_page_read" to mapOf(
            "transport" to "host",
            "method" to "GET",
            "url" to "/iot/scada-asset/pages/{{code}}",
            "params" to "{{params}}",
        ),
        "scada_page_history" to mapOf(
            "transport" to "host",
            "method" to "GET",
            "url" to "/iot/scada-asset/pages/{{code}}/history",
            "params" to "{{params}}",
        ),
        "scada_page_publish" to mapOf(
            "transport" to "host",
            "method" to "POST",
            "url" to "/iot/scada-asset/pages",
            "data" to "{{data}}",
        ),
        "scada_page_rollback" to mapOf(
            "transport" to "host",
            "method" to "POST",
            "url" to "/iot/scada-asset/pages/{{code}}/rollback",
            "data" to "{{data}}",
        ),
        "page_api_7d99c3fec2169696c7e3" to mapOf(
            "transport" to "host",
            "method" to "GET",
            "url" to "/system/user/profile/get",
        ),
        "page_api_0a36a5119818202dee10" to mapOf(
            "transport" to "host",
            "method" to "GET",
            "url" to "/system/auth/get-permission-info",
        ),
        "page_api_07bf0a60bd2125c436e2" to mapOf(
            "transport" to "host",
            "method" to "POST",
            "url" to "/infra/file/upload",
            "requestType" to "multipart",
        ),
        "page_api_3153e05ddfb1a9caeb3d" to mapOf(
            "transport" to "host",
            "method" to "PUT",
            "url" to "/system/user/profile/update",
            "data" to "{{data}}",
        ),
        "page_api_27a2a0246513954b8ac6" to mapOf(
            "transport" to "host",
            "method" to "PUT",
            "url" to "/system/user/profile/update-password",
            "data" to "{{data}}",
        ),
    )
}
