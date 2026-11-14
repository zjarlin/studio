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
            DatabaseRuntime.migrate(source, config)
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
            DatabaseRuntime.migrate(source, config)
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
            DatabaseRuntime.migrate(source, config)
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
}
