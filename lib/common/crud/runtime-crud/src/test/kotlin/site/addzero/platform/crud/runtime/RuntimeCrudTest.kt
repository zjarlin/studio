package site.addzero.platform.crud.runtime

import io.ktor.client.statement.bodyAsText
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.serialization.jackson3.jackson
import io.ktor.server.application.install
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.server.testing.testApplication
import io.ktor.server.routing.routing
import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import java.nio.file.Files
import org.junit.jupiter.api.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.ValidationException
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode

class RuntimeCrudTest {
    private val mapper = ObjectMapper()

    @Test
    fun `sqlite CRUD is tenant isolated and available over Ktor`() = testApplication {
        val file = Files.createTempFile("runtime-crud", ".db")
        val dataSource = HikariDataSource(HikariConfig().apply { jdbcUrl = "jdbc:sqlite:$file"; maximumPoolSize = 1 })
        dataSource.connection.use { connection ->
            connection.createStatement().use {
                it.execute("CREATE TABLE sample (id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id BIGINT NOT NULL, name TEXT NOT NULL, tags TEXT, create_time TEXT)")
            }
        }
        val store = RuntimeResourceStore(dataSource, mapper)
        store.initialize()
        val definition = mapper.readTree("""
            {"code":"sample","table":"sample","id":"id","tenantColumn":"tenant_id","permissions":{"read":"sample:read","create":"sample:create","update":"sample:update","delete":"sample:delete"},"option":{"title":"Sample","column":[{"prop":"id","label":"ID","type":"number","storage":{"type":"long","create":false,"update":false}},{"prop":"name","label":"Name","type":"input"},{"prop":"tags","label":"Tags","type":"dynamic","storage":{"type":"json"}},{"prop":"createTime","label":"Created","type":"datetime","storage":{"column":"create_time","type":"datetime","nullable":true,"create":true,"update":false}}]}}
        """) as tools.jackson.databind.node.ObjectNode
        store.save(definition)
        val crud = JdbcRuntimeCrud(dataSource, store, mapper)
        val controller = RuntimeCrudController(crud, TestCallContextProvider(context(10)), mapper)
        application { install(ContentNegotiation) { jackson() }; routing { controller.install(this) } }

        val metadata = client.get("/runtime-crud/sample/metadata")
        assertEquals(200, metadata.status.value)
        assertFalse(metadata.bodyAsText().contains("storage"))
        val created = client.post("/runtime-crud/sample/create") {
            setBody("""{"name":"first","tags":[{"value":"a","${'$'}ref":"ignored"}],"${'$'}el":"ignored"}""")
        }
        assertEquals(200, created.status.value)
        assertTrue(created.bodyAsText().contains("\"id\":\"1\""))
        assertTrue(created.bodyAsText().contains("\"tags\":[{\"value\":\"a\"}]"))
        assertFalse(created.bodyAsText().contains("tenant_id"))

        val crudForOtherTenant = JdbcRuntimeCrud(dataSource, store, mapper)
        val second = crudForOtherTenant.create("sample", context(11), mapper.readTree("""{"name":"other"}""") as tools.jackson.databind.node.ObjectNode)
        assertEquals("2", second.path("id").stringValue())
        val page = client.get("/runtime-crud/sample/page?pageNo=1&pageSize=10&orderBy=name&orderDirection=asc")
        assertEquals(200, page.status.value)
        assertTrue(page.bodyAsText().contains("\"total\":1"))
        assertTrue(page.bodyAsText().contains("first"))
        assertFalse(page.bodyAsText().contains("other"))

        // 编辑弹窗是整表单提交：Avue 会把登记为 update=false 的列（如创建时间）一起带上。
        // 只读列必须被忽略而不是 400，否则「资源里有任何只读列」就等于「整个资源不可编辑」。
        val update = client.put("/runtime-crud/sample/update") { setBody("""{"id":"1","name":"changed","createTime":"2000-01-01 00:00:00"}""") }
        assertEquals(200, update.status.value)
        assertTrue(update.bodyAsText().contains("changed"))
        assertTrue(update.bodyAsText().contains("tags"))
        // 未登记的列仍然是越权写入，必须拒绝（不能把「忽略只读」放宽成「忽略一切」）。
        // 这里直连 crud 断言异常类型：HTTP 状态映射由宿主安装的异常翻译决定，测试应用没装，
        // 用状态码断言会把「宿主翻译有偏差」误报成「越权被允许」。
        val injected = assertFailsWith<ValidationException> {
            crud.update("sample", context(10), mapper.readTree("""{"id":"1","name":"x","secret":"y"}""") as ObjectNode)
        }
        assertTrue(injected.message.orEmpty().contains("未登记写入字段"), injected.message.orEmpty())
        val delete = client.delete("/runtime-crud/sample/delete?id=1")
        assertEquals(200, delete.status.value)
        assertEquals("true", delete.bodyAsText())
    }

    private fun context(tenant: Long): CallContext = CallContext(
        principal = LoginPrincipal(1, 0, tenant, setOf("sample:read", "sample:create", "sample:update", "sample:delete"), emptySet()),
        visitTenantId = tenant,
    )

    private class TestCallContextProvider(override val current: CallContext) : CallContextProvider {
        override suspend fun <T> withCallContext(principal: LoginPrincipal?, visitTenantId: Long?, block: suspend () -> T): T = block()
    }
}
