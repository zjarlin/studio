package site.addzero.platform.crud.runtime

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import java.nio.file.Files
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.LoginPrincipal
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RuntimeCrudMetadataTest {
    @Test
    fun `绑定使用服务端登记主键而非 Avue 缺省或错误 rowKey`() {
        val file = Files.createTempFile("binding-metadata", ".db")
        try {
            val dataSource = HikariDataSource(HikariConfig().apply { jdbcUrl = "jdbc:sqlite:$file"; maximumPoolSize = 1 })
            val mapper = ObjectMapper()
            val store = RuntimeResourceStore(dataSource, mapper)
            store.initialize()
            val definition = mapper.readTree("""{"code":"orders","table":"orders","id":"orderKey","permissions":{"read":"orders:read","create":"orders:create","update":"orders:update","delete":"orders:delete"},"option":{"rowKey":"wrong","column":[{"prop":"orderKey","label":"编号","type":"input"},{"prop":"amount","label":"金额","type":"input"},{"prop":"createdAt","label":"创建时间","type":"datetime","storage":{"column":"created_at","type":"datetime","create":false,"update":false}}]}}""") as ObjectNode
            store.save(definition)
            val context = CallContext(LoginPrincipal(1, 0, 10, setOf("orders:read"), emptySet()))
            val metadata = JdbcRuntimeCrud(dataSource, store, mapper).metadata("orders", context)
            assertEquals("orderKey", metadata.path("option").path("rowKey").stringValue())
            assertEquals("wrong", store.get("orders").path("option").path("rowKey").stringValue())
            assertFalse(metadata.toString().contains("storage"))
            // storage 的写入标志必须翻译成 Avue 自己的开关：浏览器拿不到 storage，
            // 不翻译就会把只读列放进表单并随整表单提交。
            val created = metadata.path("option").path("column").first { it.path("prop").stringValue() == "createdAt" }
            assertTrue(created.path("addDisabled").booleanValue())
            assertTrue(created.path("editDisabled").booleanValue())
            val amount = metadata.path("option").path("column").first { it.path("prop").stringValue() == "amount" }
            assertFalse(amount.has("addDisabled"))
            assertFalse(amount.has("editDisabled"))
        } finally {
            Files.deleteIfExists(file)
        }
    }
}
