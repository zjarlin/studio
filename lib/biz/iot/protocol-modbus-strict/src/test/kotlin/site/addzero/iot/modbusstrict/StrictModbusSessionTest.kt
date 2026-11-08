package site.addzero.iot.modbusstrict

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.iot.device.DeviceAddress
import site.addzero.iot.device.DeviceConnection

/**
 * 现场电表网关（USR 类透明网关）的容错验收：
 *
 * - 每条 TCP 只服务 2–3 次交换，空闲约 1 秒即断开；
 * - 同一时刻只服务一个客户端，偶发 `EOF`；
 * - 一条连接连读三块时会把上一块的缓存帧套上本块事务号送回来。
 *
 * 平台侧的处理原则：**能重连就重连，重连不成就只坏那一块**，绝不补零、绝不返回别人的值。
 */
class StrictModbusSessionTest {
    private fun connection(port: Int, retries: String = "3") = DeviceConnection(
        "modbus-strict:tcp://127.0.0.1:$port?unit-id=1&max-registers-per-request=1&retries=$retries",
        "modbus-strict",
        3000,
    )

    private fun points() = listOf(
        DeviceAddress("a", "holding-register:101:INT"),
        DeviceAddress("b", "holding-register:201:INT"),
        DeviceAddress("c", "holding-register:301:INT"),
    )

    @Test
    fun `对端主动断开后自动重连并读回同一块`() = runBlocking {
        // 第一条连接在应答前就被对端关掉，模拟「每条 TCP 只服务极少数交换、空闲即断」的网关。
        StrictModbusFixture { _, _, connection, _ ->
            if (connection == 1) FixtureAction.Close else FixtureAction.Reply()
        }.use { server ->
            val session = StrictModbusSession(StrictModbusSettings(connection(server.port)))
            try {
                session.initialize()
                val readings = session.read(listOf(DeviceAddress("a", "holding-register:101:INT")))
                assertEquals(listOf("OK"), readings.map { it.quality })
                assertEquals(100, readings.single().value)
            } finally {
                session.close()
            }
            assertTrue(server.connectionCount >= 2, "断开后应重新建立连接，实际连接数 ${server.connectionCount}")
        }
    }

    @Test
    fun `单块始终不可用只坏该块其余块仍返回好质量`() = runBlocking {
        // 偏移 200 那台「设备」一直拒绝服务；另两块正常。
        StrictModbusFixture { offset, _, _, _ ->
            if (offset == 200) FixtureAction.Silent else FixtureAction.Reply()
        }.use { server ->
            val session = StrictModbusSession(StrictModbusSettings(connection(server.port, retries = "2")))
            try {
                session.initialize()
                val readings = session.read(points()).associateBy { it.key }
                assertEquals("OK", readings.getValue("a").quality)
                assertEquals("OK", readings.getValue("c").quality)
                assertEquals("NO_RESPONSE", readings.getValue("b").quality)
                assertNull(readings.getValue("b").value)
                assertNotNull(readings.getValue("b").error)
                // 一部分成功不能被整轮丢弃：坏块之外的点位仍带真实读数。
                assertEquals(100, readings.getValue("a").value)
                assertEquals(300, readings.getValue("c").value)
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `一块彻底连不上不影响其它块`() = runBlocking {
        StrictModbusFixture { offset, _, _, _ ->
            if (offset == 300) FixtureAction.Close else FixtureAction.Reply()
        }.use { server ->
            val session = StrictModbusSession(StrictModbusSettings(connection(server.port)))
            try {
                session.initialize()
                val readings = session.read(points()).associateBy { it.key }
                assertEquals("OK", readings.getValue("a").quality)
                assertEquals("OK", readings.getValue("b").quality)
                // 连接被关掉后重连仍失败，就只坏这一块，并说清是连接问题。
                assertEquals("NO_RESPONSE", readings.getValue("c").quality)
                assertTrue(readings.getValue("c").error.orEmpty().contains("连接"))
            } finally {
                session.close()
            }
        }
    }

    @Test
    fun `字节数不符的污染帧仍被丢弃`() = runBlocking {
        // 每块都先发一帧「事务号对、功能码对、字节数错」的假响应。
        StrictModbusFixture { _, _, _, _ -> FixtureAction.Reply(pollute = true) }.use { server ->
            val session = StrictModbusSession(StrictModbusSettings(connection(server.port, retries = "3")))
            try {
                session.initialize()
                val readings = session.read(listOf(DeviceAddress("a", "holding-register:5:INT")))
                assertEquals("OK", readings.single().quality)
                // 值必须来自真正的应答（偏移 4），不能是污染帧里的填充字节。
                assertEquals(4, readings.single().value)
            } finally {
                session.close()
            }
        }
    }
}
