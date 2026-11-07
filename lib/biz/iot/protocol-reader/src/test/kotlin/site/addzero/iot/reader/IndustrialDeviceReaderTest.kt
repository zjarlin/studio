package site.addzero.iot.reader

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.polling.ReadConfiguration
import site.addzero.iot.polling.ReadPoint
import java.net.ServerSocket
import java.net.SocketException
import java.util.concurrent.TimeoutException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

class IndustrialDeviceReaderTest {
    private val reader = IndustrialDeviceReader(DeviceClients.create())

    @Test
    fun `discovers installed protocols and validates tags without connecting`() {
        assertTrue(reader.protocols().map { it.code }.containsAll(listOf("modbus-tcp", "s7", "opcua", "fins", "dlt645", "cjt188", "mewtocol", "mtsics", "iec61850", "custom-tcp", "custom-udp")))
        reader.validate(ReadConfiguration("modbus-tcp://127.0.0.1:1", listOf(ReadPoint("temperature", "holding-register:1:INT"))))
        assertThrows(Exception::class.java) {
            reader.validate(ReadConfiguration("modbus-tcp://127.0.0.1:1", listOf(ReadPoint("temperature", "invalid-address"))))
        }
    }

    @Test
    fun `reads real modbus tcp response and scales values`() = runBlocking {
        ModbusFixture().use { server ->
            val samples = reader.read(ReadConfiguration(
                "modbus-tcp:tcp://127.0.0.1:${server.port}",
                listOf(ReadPoint("temperature", "holding-register:1:INT", scale = 0.1)),
            ))
            assertEquals("OK", samples.single().quality)
            assertEquals(123.4, (samples.single().value as Number).toDouble(), 0.00001)
            assertEquals(1234, (samples.single().rawValue as Number).toInt())
        }
    }

    @Test
    fun `device exception does not become a zero reading`() = runBlocking {
        ModbusFixture(exception = true).use { server ->
            val samples = reader.read(ReadConfiguration(
                "modbus-tcp:tcp://127.0.0.1:${server.port}", listOf(ReadPoint("temperature", "holding-register:1:INT")),
            ))
            assertNotEquals("OK", samples.single().quality)
            assertNull(samples.single().value)
        }
    }

    @Test
    fun `unresponsive device times out and closes its socket`() {
        ServerSocket(0).use { server ->
            val disconnected = CountDownLatch(1)
            thread(isDaemon = true) {
                server.accept().use { socket ->
                    while (socket.getInputStream().read() != -1) { /* intentionally no response */ }
                    disconnected.countDown()
                }
            }
            assertThrows(TimeoutException::class.java) {
                runBlocking {
                    reader.read(ReadConfiguration("modbus-tcp://127.0.0.1:${server.localPort}",
                        listOf(ReadPoint("temperature", "holding-register:1:INT")), timeoutMillis = 500))
                }
            }
            assertTrue(disconnected.await(3, TimeUnit.SECONDS), "timed out connections must be released")
        }
    }
}

private class ModbusFixture(private val exception: Boolean = false) : AutoCloseable {
    private val server = ServerSocket(0)
    val port: Int get() = server.localPort
    private val worker = thread(isDaemon = true, name = "modbus-test-device") {
        try {
            server.accept().use { socket ->
                socket.soTimeout = 10_000
                val input = socket.getInputStream()
                val output = socket.getOutputStream()
                while (!socket.isClosed) {
                    val header = input.readNBytes(6)
                    if (header.size != 6) break
                    val size = (header[4].toInt() and 255) * 256 + (header[5].toInt() and 255)
                    val request = input.readNBytes(size)
                    if (request.size != size) break
                    val count = (request[4].toInt() and 255) * 256 + (request[5].toInt() and 255)
                    val body = if (exception) byteArrayOf(request[0], (request[1].toInt() or 128).toByte(), 2) else {
                        byteArrayOf(request[0], request[1], (count * 2).toByte()) + ByteArray(count * 2) { if (it % 2 == 0) 4 else 210.toByte() }
                    }
                    header[4] = (body.size ushr 8).toByte()
                    header[5] = body.size.toByte()
                    output.write(header + body)
                    output.flush()
                }
            }
        } catch (_: SocketException) {
            // Closing the test listener is expected during fixture cleanup.
        }
    }
    override fun close() {
        server.close()
        worker.join(1000)
    }
}
