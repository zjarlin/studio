package site.addzero.biz.iot.driver

import site.addzero.iot.driver.IotDataType
import site.addzero.iot.driver.IotLinkType
import site.addzero.iot.driver.IotValueType
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * RealSCADA `iodesc.xml` 解析测试（白皮书 §5.5.1）。
 * 直接解析逆向自原软件的 5 套真实驱动描述，验证字段与取值对齐。
 */
class IoDescParserTest {

    private fun resource(name: String): String =
        requireNotNull(javaClass.getResourceAsStream("/iodesc/$name")) { "缺少测试资源 $name" }
            .readBytes().decodeToString()

    @Test
    fun `解析 Modbus TCP 驱动`() {
        val desc = IoDescParser.parse(resource("modbus.xml"))
        assertEquals("ModBus", desc.subdir)
        assertEquals("ModBus", desc.factory)
        assertEquals("ModBus", desc.cat)
        val item = desc.items.first()
        assertEquals("Modbus(TCP\\IP)", item.label)
        assertEquals(IotLinkType.ETHERNET, item.linkType)
        assertEquals(502, item.init.netPort)
        assertEquals(64, item.devbase.packLen)
        assertEquals("ModbusTempl", item.devbase.dllTempl)
        // 点位：DO/DI/HR/AR
        assertTrue(item.linkItems.any { it.desc == "线圈" })
        val hr = item.linkItems.first { it.key == "addr" && it.dataType == IotDataType.INT32 }
        assertNotNull(hr)
        // 连接参数：FN16/FloatOrder32 等
        assertTrue(item.customPars.any { it.name == "FN16" })
        assertTrue(item.customPars.any { it.name == "FloatOrder32" })
        // 命名枚举表
        assertTrue(item.enumTables.containsKey("IntOrder32"))
        assertEquals("1234", item.enumTables.getValue("IntOrder32").first().name)
    }

    @Test
    fun `解析 DNP3 驱动并读取连接参数`() {
        val desc = IoDescParser.parse(resource("dnp3.xml"))
        assertEquals("DNP3", desc.subdir)
        val item = desc.items.first()
        assertTrue(item.customPars.any { it.name == "INTEGRITYCYCLE" })
        assertTrue(item.customPars.any { it.name == "RESPONSETIMEOUT" })
        // DNP3 点位类型 BinaryInputs/DoubleBitInputs 等
        assertTrue(item.linkItems.isNotEmpty())
    }

    @Test
    fun `解析 CDT 电力规约的遥测点位`() {
        val desc = IoDescParser.parse(resource("dl_cdt.xml"))
        assertEquals("CDT", desc.factory)
        val item = desc.items.first()
        assertTrue(item.linkItems.any { it.desc == "遥测" })
        assertTrue(item.linkItems.any { it.desc == "遥信" })
        assertTrue(item.linkItems.any { it.desc == "电度" })
    }

    @Test
    fun `解析 OPC UA 的枚举型连接参数`() {
        val desc = IoDescParser.parse(resource("opcua.xml"))
        assertEquals("OPC(统一架构)", desc.factory)
        val item = desc.items.first()
        val address = item.customPars.first { it.name == "ADDRESS" }
        assertTrue(address.default.contains("opc.tcp://"))
        // 用户认证方式为枚举，且密码字段为只写（MODE=3）
        assertTrue(item.customPars.any { it.name == "HAVEUSERNAMEAUTH" && it.type == IotValueType.ENUM })
        assertTrue(item.customPars.any { it.name == "PASSWORD" && it.mode == 3 })
    }

    @Test
    fun `解析 IEC104 的最小驱动`() {
        val desc = IoDescParser.parse(resource("iec104.xml"))
        assertEquals("IEC104", desc.subdir)
        assertEquals("电力规约", desc.cat)
        val item = desc.items.first()
        assertEquals(102, item.init.netPort)
        assertTrue(item.linkItems.isEmpty())
    }

    @Test
    fun `摘要与中英文映射`() {
        val desc = IoDescParser.parse(resource("modbus.xml"))
        val summary = desc.summarize()
        assertEquals(1, summary.itemCount)
        assertTrue(summary.pointTypes >= 4)
        val map = desc.toCnEnMap()
        assertTrue(map.containsKey("线圈"))
    }

    @Test
    fun `缺少厂商或型号时显式失败`() {
        assertFailsWith<IllegalArgumentException> { IoDescParser.parse("<root SUBDIR=\"x\"><ITEM LABEL=\"y\"/></root>") }
        assertFailsWith<IllegalArgumentException> {
            IoDescParser.parse("<root SUBDIR=\"x\" FACTORY=\"y\"><ITEM SUBTYPE=\"0\"/><ITEM SUBTYPE=\"0\"/></root>")
        }
    }
}
