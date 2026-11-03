package site.addzero.biz.iot.device
import site.addzero.iot.driver.*

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.biz.iot.device.generated.dto.IotDeviceExcelCatalog
import site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption
import site.addzero.platform.core.ValidationException

class IotDeviceExcelImplTest {
    @Test
    fun `builds realtime dropdowns for reimportable device columns`() {
        val template = deviceImportTemplate(
            IotDeviceExcelCatalog(
                categoriesByPath = mapOf(
                    "配电设备/开关柜" to emptyList(),
                    "自动化设备/PLC" to emptyList(),
                ),
                productsByName = mapOf("产品A" to emptyList(), "产品B" to emptyList()),
                dictionaries = mapOf(
                    "common_status" to listOf(
                        CrudExcelDictionaryOption("1", "开启"),
                        CrudExcelDictionaryOption("0", "关闭"),
                    ),
                    "iot_s7_plc_type" to listOf(CrudExcelDictionaryOption("S1200", "S7-1200")),
                ),
            ),
        )

        val columns = template.columns.associateBy { column -> column.title }
        assertEquals(listOf("自动化设备/PLC", "配电设备/开关柜"), columns.getValue("设备类型").options)
        assertEquals(listOf("开启", "关闭"), columns.getValue("设备启用状态").options)
        assertEquals(listOf("产品A", "产品B"), columns.getValue("所属产品").options)
        assertEquals(listOf("S7-1200"), columns.getValue("PLC型号").options)
    }

    @Test
    fun `normalizes supported category path separators`() {
        val expected = "配电设备/开关柜/高压柜"

        assertEquals(expected, normalizeDeviceImportCategoryPath("配电设备 / 开关柜 / 高压柜"))
        assertEquals(expected, normalizeDeviceImportCategoryPath("配电设备-开关柜-高压柜"))
        assertEquals(expected, normalizeDeviceImportCategoryPath("配电设备，开关柜，高压柜"))
        assertEquals(expected, normalizeDeviceImportCategoryPath("配电设备,开关柜,高压柜"))
        assertEquals(expected, normalizeDeviceImportCategoryPath("配电设备.开关柜.高压柜"))
    }

    @Test
    fun `builds S7 connection config`() {
        val config = buildImportedDeviceConfig(
            rowNumber = 2,
            protocolType = 5,
            values = mapOf(
                "连接地址" to "192.168.1.10",
                "端口" to "102",
                "PLC型号" to "S1200",
            ),
        )

        assertEquals("192.168.1.10", config.s7?.ip)
        assertEquals("102", config.s7?.port)
        assertEquals("S1200", config.s7?.plcType)
        assertNull(config.modbus)
    }

    @Test
    fun `builds Modbus connection config`() {
        val config = buildImportedDeviceConfig(
            rowNumber = 3,
            protocolType = 4,
            values = mapOf(
                "连接地址" to "192.168.1.20",
                "端口" to "502",
                "从站ID" to "2",
                "起始地址" to "100",
            ),
        )

        assertEquals("192.168.1.20", config.modbus?.host)
        assertEquals("502", config.modbus?.port)
        assertEquals("2", config.modbus?.unitId)
        assertEquals("100", config.modbus?.baseAddress)
        assertNull(config.s7)
    }

    @Test
    fun `rejects protocol specific column mixing and invalid ranges`() {
        val s7Error = assertThrows(ValidationException::class.java) {
            buildImportedDeviceConfig(
                rowNumber = 4,
                protocolType = 5,
                values = mapOf("连接地址" to "192.168.1.10", "从站ID" to "1"),
            )
        }
        assertEquals("Excel第4行：S7 产品不能填写从站ID（当前值：1）", s7Error.message)

        val modbusError = assertThrows(ValidationException::class.java) {
            buildImportedDeviceConfig(
                rowNumber = 5,
                protocolType = 4,
                values = mapOf("连接地址" to "192.168.1.20", "PLC型号" to "S1200"),
            )
        }
        assertEquals("Excel第5行：Modbus 产品不能填写PLC型号（当前值：S1200）", modbusError.message)

        val rangeError = assertThrows(ValidationException::class.java) {
            buildImportedDeviceConfig(
                rowNumber = 6,
                protocolType = 4,
                values = mapOf("连接地址" to "192.168.1.20", "从站ID" to "256"),
            )
        }
        assertEquals("Excel第6行：从站ID 必须在 0~255 之间", rangeError.message)
    }
}
