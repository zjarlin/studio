package site.addzero.iot.reader

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class ConsistencyProbeTest {
    @Test
    fun `原始 Modbus 解析与平台读取在同一点位得到相同值`() = runBlocking {
        ConsistencyFixture().use { server ->
            val spec = ProbeSpec(
                host = "127.0.0.1",
                port = server.port,
                unitId = 1,
                points = listOf(
                    ProbePoint("ir2", 4, 2),
                    ProbePoint("ir100", 4, 100),
                    ProbePoint("hr0", 3, 0),
                ),
                // 平台点位前缀按 40001 显示编号，0 基 PDU 偏移再 +1
                registerBase = 1,
            )
            val raw = RawModbusProbe.read(spec)
            val platform = PlatformProbe.read(spec)
            assertEquals(listOf(0x4149, 0, 0), raw.map { it.value })
            assertEquals(raw.map { it.value }, platform.map { it.value })
            assertEquals(listOf("OK", "OK", "OK"), platform.map { it.quality })
        }
    }

    @Test
    fun `异常应答记录为错误质量而不是零值`() = runBlocking {
        ConsistencyFixture(exception = true).use { server ->
            val spec = ProbeSpec("127.0.0.1", server.port, 1, emptyList())
            val raw = RawModbusProbe.read(spec.copy(points = listOf(ProbePoint("bad", 4, 300))))
            val platform = PlatformProbe.read(spec.copy(points = listOf(ProbePoint("bad", 4, 300))))
            assertEquals(0, raw.count { it.quality == "OK" })
            assertEquals(0, platform.count { it.quality == "OK" })
            assertNull(raw.single().value)
            assertNull(platform.single().value)
        }
    }

    @Test
    fun `报告按点位对齐并标出不一致`() {
        val report = ConsistencyReport.build(
            "unit-test",
            listOf(
                ProbeReading("ir2", 4, 2, 0x41, "OK", "raw"),
                ProbeReading("ir2", 4, 2, 0x42, "OK", "platform"),
                ProbeReading("hr0", 3, 0, 0, "OK", "raw"),
            ),
        )
        val row = report.rows.single { it.identifier == "ir2" }
        assertFalse(row.consistent)
        assertEquals("不一致", row.status)
        // 只有一个读端读到 hr0：必须报「缺读数」，不能因为只有一份读数就判一致
        val missing = report.rows.single { it.identifier == "hr0" }
        assertEquals("缺读数", missing.status)
        assertEquals("MISSING", missing.quality["platform"])
    }

    @Test
    fun `DICS 读端的请求帧与应答解析遵循 Modbus 规范`() {
        // 读 IR2 一寄存器：MBAP 事务号 1、协议 0、长度 6、Unit 1，再跟 FC04 + 起始地址 + 数量
        assertEquals("000100000006010400020001", DicsNetToolsProbe.requestFrame(1, 4, 2))
        assertEquals(0x4149, DicsNetToolsProbe.parseResponse("00 01 00 00 00 05 01 04 02 41 49"))
        assertEquals(0, DicsNetToolsProbe.parseResponse("0001000000050103020000"))
        // 异常码与协议标识非 0 都不能当读数
        assertNull(DicsNetToolsProbe.parseResponse("00 01 00 00 00 03 01 04 02"))
        assertNull(DicsNetToolsProbe.parseResponse("00 01 00 01 00 05 01 04 02 41 49"))
    }

    @Test
    fun `命令行报告按列输出，不出现 list 的默认格式`() {
        val report = ConsistencyReport.build(
            "t",
            listOf(ProbeReading("r4_2", 4, 2, 16713, "OK", "modbus-raw"), ProbeReading("r4_2", 4, 2, 16713, "OK", "iot-platform")),
        )
        val text = ConsistencyFormat.render(report)
        assertTrue(text.contains("r4_2\t4\t2\t16713\t16713\t一致"), text)
        assertFalse(text.contains("[r4_2"), text)
    }
}
