package site.addzero.biz.iot.agent

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import kotlinx.serialization.json.Json
import site.addzero.biz.iot.assembly.AssemblyConfiguration
import site.addzero.biz.iot.assembly.ConnectionConfiguration
import site.addzero.biz.iot.assembly.PropertyConfiguration
import site.addzero.biz.system.agent.tool.AgentToolConfirmation

class IotAssemblyToolContributorTest {
    @Test
    fun `declares one complete policy per IoT assembly tool`() {
        val policies = iotAssemblyToolPolicies()

        assertEquals(EXPECTED_TOOLS, policies.keys)
        policies.values.forEach { policy ->
            assertNotNull(policy.requiredPermissions)
        }
    }

    @Test
    fun `requires confirmation for device access and configuration writes`() {
        val policies = iotAssemblyToolPolicies()

        assertEquals(
            AgentToolConfirmation.REQUIRED,
            policies.getValue(IotAssemblyToolContributor.TOOL_READ_DEVICE).confirmation,
        )
        assertEquals(
            AgentToolConfirmation.REQUIRED,
            policies.getValue(IotAssemblyToolContributor.TOOL_SAVE_ASSEMBLY).confirmation,
        )
        assertEquals(
            AgentToolConfirmation.REQUIRED,
            policies.getValue(IotAssemblyToolContributor.TOOL_EXECUTE_DEVICE_OPERATION).confirmation,
        )
    }

    @Test
    fun `keeps pure reads automatic`() {
        val policies = iotAssemblyToolPolicies()

        assertEquals(
            AgentToolConfirmation.AUTO,
            policies.getValue(IotAssemblyToolContributor.TOOL_GET_ASSEMBLY).confirmation,
        )
        assertEquals(
            AgentToolConfirmation.AUTO,
            policies.getValue(IotAssemblyToolContributor.TOOL_QUERY_LATEST_VALUES).confirmation,
        )
        assertEquals(
            AgentToolConfirmation.AUTO,
            policies.getValue(IotAssemblyToolContributor.TOOL_QUERY_HISTORY).confirmation,
        )
        assertEquals(
            AgentToolConfirmation.AUTO,
            policies.getValue(IotAssemblyToolContributor.TOOL_GET_CONNECTION_STATUS).confirmation,
        )
    }

    @Test
    fun `grants read tools by device read permission and write tools by write permission`() {
        val policies = iotAssemblyToolPolicies()
        val readPermission = policies.getValue(IotAssemblyToolContributor.TOOL_GET_ASSEMBLY).requiredPermissions
        val writePermission =
            policies.getValue(IotAssemblyToolContributor.TOOL_SAVE_ASSEMBLY).requiredPermissions

        assertEquals(setOf("GET:/iot/device/**"), readPermission)
        assertEquals(setOf("POST:/iot/device/**"), writePermission)
    }

    @Test
    fun `binds listed points while keeping unmentioned bindings`() {
        val base = AssemblyConfiguration(
            expectedRevision = "7",
            connections = listOf(
                ConnectionConfiguration(id = "c1", name = "PLC", driverId = "s7", protocolCode = "s7", connectionString = "s7://x"),
                ConnectionConfiguration(id = "c2", name = "Meter", driverId = "modbus", protocolCode = "modbus-tcp", connectionString = "modbus://x"),
            ),
            properties = listOf(
                PropertyConfiguration(id = "p1", key = "main.temperature", connectionId = "c1", readAddress = "DB1.DBD0"),
                PropertyConfiguration(id = "p2", key = "main.pressure", connectionId = "c1", readAddress = "DB1.DBD4"),
            ),
        )

        val merged = base.withBindings(
            listOf(
                PointBindingArg(key = "main.temperature", connectionId = "c2", readAddress = "40001", scale = 0.1),
                PointBindingArg(key = "meter.energy", connectionId = "c2", readAddress = "40100"),
            ),
        )
        val byKey = merged.properties.associateBy(PropertyConfiguration::key)

        assertEquals(3, merged.properties.size)
        assertEquals("c2", byKey.getValue("main.temperature").connectionId)
        assertEquals("40001", byKey.getValue("main.temperature").readAddress)
        assertEquals(0.1, byKey.getValue("main.temperature").scale)
        assertEquals("p1", byKey.getValue("main.temperature").id)
        assertEquals("DB1.DBD4", byKey.getValue("main.pressure").readAddress)
        assertEquals(1.0, byKey.getValue("meter.energy").scale)
    }

    @Test
    fun `rejects a point that references an unknown connection`() {
        val base = AssemblyConfiguration(expectedRevision = "1")

        assertThrows(IllegalArgumentException::class.java) {
            base.withBindings(listOf(PointBindingArg(key = "a.b", connectionId = "missing")))
        }
    }

    @Test
    fun `save assembly args stay JSON serializable for koog schema generation`() {
        // AssemblyConfiguration 含 device-runtime 领域类型；工具参数必须保持可序列化，
        // 否则 Koog 生成工具 schema 时会失败，导致整批工具都不可用。
        val json = Json.encodeToString(
            SaveAssemblyArgs(
                kind = "DEVICE",
                id = "1",
                expectedRevision = "7",
                configuration = """{"expectedRevision":"7","connections":[],"components":[],"properties":[],"actions":[],"events":[],"enabled":false}""",
            ),
        )
        assertTrue(json.contains("\"configuration\""))
        assertTrue(json.contains("connections"))
        assertFalse(json.contains("site.addzero"))
    }
}

private val EXPECTED_TOOLS = setOf(
    "iot_get_assembly",
    "iot_get_connection_status",
    "iot_query_latest_values",
    "iot_query_history",
    "iot_read_device",
    "iot_save_assembly",
    "iot_execute_device_operation",
    "iot_list_models",
    "iot_publish_model",
    "iot_bind_points",
    "iot_list_drivers",
)
