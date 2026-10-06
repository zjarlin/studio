package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertEquals
import site.addzero.platform.lowcode.generator.LowcodeMetadataSnapshots

class ProtocolIngestionMetadataTest {
    @Test
    fun `协议连接和物模型映射同时开放可写 CRUD`() {
        val expected = setOf("CREATE", "DELETE", "GET", "LIST_BY_CONDITION", "PAGE", "SIMPLE_LIST", "UPDATE", "UPSERT")
        val metadata = LowcodeMetadataSnapshots.decode(Path.of(SNAPSHOT_PATH).readText())
        val models = metadata.metadata.models.associateBy { model -> model.modelCode }

        listOf("iotDriverBinding", "iotThingBinding").forEach { modelCode ->
            assertEquals(expected, models.getValue(modelCode).routeConfig?.enabledOperations)
            assertEquals(expected, runtimeModelContract(modelCode).enabledOperations)
        }
    }
}

private const val SNAPSHOT_PATH = "src/main/lowcode-metadata/metadata.json"
