package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals

class ProtocolIngestionMetadataTest {
    @Test
    fun `协议连接和物模型映射同时开放可写 CRUD`() {
        val expected = setOf("CREATE", "DELETE", "GET", "LIST_BY_CONDITION", "PAGE", "SIMPLE_LIST", "UPDATE", "UPSERT")
        val migration = Path.of(
            "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20261009_100000__restore_ingestion_binding_writes.sql",
        ).readText()
        assertContains(migration, "WHERE model_code IN ('iotDriverBinding', 'iotThingBinding')")
        expected.forEach { operation -> assertContains(migration, "\"$operation\"") }

        listOf("iotDriverBinding", "iotThingBinding").forEach { modelCode ->
            assertEquals(expected, runtimeModelContract(modelCode).enabledOperations, modelCode)
        }
    }
}
