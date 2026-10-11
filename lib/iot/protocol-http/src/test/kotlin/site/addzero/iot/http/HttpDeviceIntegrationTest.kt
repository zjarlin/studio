package site.addzero.iot.http

import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import site.addzero.iot.device.*
import java.net.InetSocketAddress
import java.net.http.HttpTimeoutException
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.system.measureTimeMillis

class HttpDeviceIntegrationTest {
    @Test
    fun `JSON 同资源点位共享本轮响应并保留变化错误和原始类型`() = runBlocking<Unit> {
        DocumentFixture().use { server ->
            val session = HttpDeviceClients.create().connect(DeviceConnection("http-json:${server.url}"))
            val points = listOf(DeviceAddress("temperature", "/state#/data/temperature"), DeviceAddress("alarm", "/state#/data/a~1b"))
            try {
                server.body = """{"data":{"temperature":121.25,"a/b":false}}"""
                val values = session.read(points)
                assertEquals(1, server.requests.get())
                assertEquals(121.25, values[0].value)
                assertEquals(false, values[1].value)
                assertTrue(values.all { it.quality == "OK" && it.sourceTimeMillis != null })
                server.body = """{"data":{"temperature":222.5,"a/b":true}}"""
                val observation = session.observe(points).first()
                assertEquals(222.5, observation.value)
                assertEquals(ObservationSource.POLLING, observation.source)
                assertTrue(observation.initial)
                server.body = """{"data":{"a/b":false}}"""
                val invalid = session.read(points)
                assertEquals("INVALID_DATA", invalid[0].quality)
                assertNull(invalid[0].value)
                assertEquals(false, invalid[1].value)
                server.status = 503
                assertTrue(session.read(points).all { it.quality == "HTTP_ERROR" && it.value == null })
                server.status = 302
                assertTrue(session.read(points).all { it.quality == "HTTP_ERROR" && it.value == null })
            } finally { session.close() }
            assertThrows(IllegalStateException::class.java) { runBlocking { session.read(points) } }
        }
    }

    @Test
    fun `MTConnect 按设备和数据项映射类型时间及不可用质量并拒绝外部实体`() = runBlocking<Unit> {
        DocumentFixture().use { server ->
            val session = HttpDeviceClients.create().connect(DeviceConnection("mtconnect:${server.url}"))
            val points = listOf(DeviceAddress("position", "/current#demo-machine/position:DOUBLE"),
                DeviceAddress("mode", "/current#demo-machine/execution:STRING"), DeviceAddress("count", "/current#demo-machine/count:LONG"))
            try {
                server.body = stream("12.25")
                val values = session.read(points)
                assertEquals(1, server.requests.get())
                assertEquals(12.25, values[0].value)
                assertEquals("READY", values[1].value)
                assertEquals(7L, values[2].value)
                assertEquals(Instant.parse("2026-01-01T01:02:03Z").toEpochMilli(), values[0].sourceTimeMillis)
                server.body = stream("UNAVAILABLE")
                val unavailable = session.read(points)[0]
                assertEquals("NO_DATA", unavailable.quality)
                assertNull(unavailable.value)
                server.body = stream("NaN")
                assertEquals("INVALID_DATA", session.read(points)[0].quality)
                val before = server.requests.get()
                server.body = """<?xml version="1.0"?><!DOCTYPE MTConnectStreams [<!ENTITY external SYSTEM "${server.url}/state">]>""" + stream("&external;")
                assertTrue(session.read(points).all { it.quality == "INVALID_DATA" && it.value == null })
                assertEquals(before + 1, server.requests.get())
            } finally { session.close() }
        }
    }

    @Test
    fun `超时取消请求而后续读取仍能获取新响应且响应体有上限`() = runBlocking<Unit> {
        DocumentFixture().use { server ->
            val session = HttpDeviceClients.create().connect(DeviceConnection(server.url, "http-json", 600))
            val points = listOf(DeviceAddress("value", "/state#/value"))
            try {
                server.body = """{"value":1}"""
                server.delayMillis = 2000
                var failure: Throwable? = null
                val elapsed = measureTimeMillis { failure = runCatching { session.read(points) }.exceptionOrNull() }
                assertTrue(failure is HttpTimeoutException, "$failure")
                assertTrue(elapsed < 1500, "超时未及时取消：$elapsed")
                assertThrows(TimeoutCancellationException::class.java) { runBlocking { withTimeout(100) { session.read(points) } } }
                server.delayMillis = 0
                server.body = """{"value":2}"""
                assertEquals(2, (session.read(points).single().value as Number).toInt())
                server.body = "x".repeat(1_048_577)
                assertNotNull(runCatching { session.read(points) }.exceptionOrNull())
            } finally { session.close() }
        }
    }

    @Test
    fun `点位不能把读取导向其它服务器且驱动必须匹配连接`() {
        val client = HttpDeviceClients.create()
        val connection = DeviceConnection("http-json:http://127.0.0.1:8080")
        for (address in listOf("https://example.test/state#/value", "//example.test/state#/value")) {
            assertThrows(IllegalArgumentException::class.java) { client.validate(connection, listOf(DeviceAddress("value", address))) }
        }
        assertThrows(IllegalArgumentException::class.java) { client.validate(connection.copy(driverId = "mtconnect")) }
    }

    private fun stream(value: String) = """
        <MTConnectStreams xmlns="urn:mtconnect.org:MTConnectStreams:2.2"><Streams>
          <DeviceStream uuid="another-machine"><ComponentStream><Samples><Position dataItemId="position">999</Position></Samples></ComponentStream></DeviceStream>
          <DeviceStream uuid="demo-machine"><ComponentStream><Samples>
            <Position dataItemId="position" timestamp="2026-01-01T01:02:03Z">$value</Position><PartCount dataItemId="count">7</PartCount>
          </Samples><Events><Execution dataItemId="execution">READY</Execution></Events></ComponentStream></DeviceStream>
        </Streams></MTConnectStreams>
    """.trimIndent()
}

private class DocumentFixture : AutoCloseable {
    @Volatile var body = "{}"
    @Volatile var status = 200
    @Volatile var delayMillis = 0L
    val requests = AtomicInteger()
    private val executor = Executors.newFixedThreadPool(4)
    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        this.executor = this@DocumentFixture.executor
        createContext("/") { exchange ->
            requests.incrementAndGet()
            val bytes = body.toByteArray()
            val responseStatus = status
            try {
                Thread.sleep(delayMillis)
                exchange.responseHeaders.add("Location", "/redirect-target")
                exchange.sendResponseHeaders(responseStatus, bytes.size.toLong())
                exchange.responseBody.use { it.write(bytes) }
            } catch (error: Exception) {
                // 超时测试会关闭客户端或中断服务线程，其它处理异常仍然显式暴露。
                if (error !is java.io.IOException && error !is InterruptedException) {
                    throw error
                }
            } finally { exchange.close() }
        }
        start()
    }
    val url = "http://127.0.0.1:${server.address.port}"
    override fun close() {
        server.stop(0)
        executor.shutdownNow()
    }
}
