package site.addzero.biz.iot

import kotlin.test.Test
import kotlin.test.assertEquals

class ProtocolIngestionMetadataTest {
    @Test
    fun `协议连接和物模型映射同时开放可写 CRUD`() {
        val expected = setOf("CREATE", "DELETE", "GET", "LIST_BY_CONDITION", "PAGE", "SIMPLE_LIST", "UPDATE", "UPSERT")

        listOf("iotDriverBinding", "iotThingBinding").forEach { modelCode ->
            assertEquals(expected, runtimeModelContract(modelCode).enabledOperations)
        }
    }
}
