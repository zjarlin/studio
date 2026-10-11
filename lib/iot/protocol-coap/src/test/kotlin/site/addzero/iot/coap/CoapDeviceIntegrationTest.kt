package site.addzero.iot.coap

import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.eclipse.californium.core.CoapResource
import org.eclipse.californium.core.CoapServer
import org.eclipse.californium.core.config.CoapConfig
import org.eclipse.californium.core.network.CoapEndpoint
import org.eclipse.californium.core.server.resources.CoapExchange
import org.eclipse.californium.elements.config.Configuration
import org.eclipse.californium.elements.config.UdpConfig
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.*
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.TimeoutException

class CoapDeviceIntegrationTest {
    @Test
    fun `真实 UDP CoAP 读取匹配属性变化和坏质量并复用同资源请求`() = runBlocking<Unit> {
        CoapFixture().use { server ->
            val client = CoapDeviceClients.create()
            val session = client.connect(DeviceConnection(server.url, "coap"))
            val points = listOf(DeviceAddress("temperature", "/sensor#/temperature"), DeviceAddress("alarm", "/sensor#/alarm"))
            try {
                val values = session.read(points)
                assertEquals(1, server.requests.get())
                assertEquals(121.25, values[0].value)
                assertNull(values[0].sourceTimeMillis)
                assertEquals(false, values[1].value)
                server.payload = """{"temperature":222.5,"alarm":true}"""
                val observation = session.observe(points).first()
                assertEquals(222.5, observation.value)
                assertEquals(ObservationSource.POLLING, observation.source)
                server.payload = "not JSON"
                assertTrue(session.read(points).all { it.quality == "INVALID_DATA" && it.value == null })
                assertEquals("COAP_ERROR", session.read(listOf(DeviceAddress("missing", "/absent#/value"))).single().quality)
            } finally { session.close() }
        }
    }

    @Test
    fun `CoAP 不响应会超时取消并且恢复后能继续读取`() = runBlocking<Unit> {
        CoapFixture().use { server ->
            val session = CoapDeviceClients.create().connect(DeviceConnection(server.url, "coap", 600))
            val points = listOf(DeviceAddress("value", "/sensor#/temperature"))
            try {
                server.ignore = true
                assertThrows(TimeoutException::class.java) { runBlocking { session.read(points) } }
                assertThrows(TimeoutCancellationException::class.java) { runBlocking { withTimeout(100) { session.read(points) } } }
                server.ignore = false
                assertEquals("OK", session.read(points).single().quality)
                session.close()
                assertThrows(IllegalStateException::class.java) { runBlocking { session.read(points) } }
            } finally { session.close() }
        }
    }
}

private class CoapFixture : AutoCloseable {
    @Volatile var payload = """{"temperature":121.25,"alarm":false}"""
    @Volatile var ignore = false
    val requests = AtomicInteger()
    private val settings: Configuration
    private val endpoint: CoapEndpoint
    private val server: CoapServer
    val url: String
    init {
        CoapConfig.register()
        UdpConfig.register()
        settings = Configuration().set(CoapConfig.PROTOCOL_STAGE_THREAD_COUNT, 1)
        endpoint = CoapEndpoint.Builder().setConfiguration(settings).setInetSocketAddress(InetSocketAddress("127.0.0.1", 0)).build()
        server = CoapServer(settings).apply {
            addEndpoint(endpoint)
            add(object : CoapResource("sensor") {
                override fun handleGET(exchange: CoapExchange) {
                    requests.incrementAndGet()
                    if (!ignore) {
                        exchange.respond(payload)
                    }
                }
            })
            start()
        }
        url = "coap://127.0.0.1:${endpoint.address.port}"
    }
    override fun close() { server.destroy() }
}
