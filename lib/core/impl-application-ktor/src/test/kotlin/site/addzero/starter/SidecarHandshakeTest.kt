package site.addzero.starter

import io.ktor.server.engine.embeddedServer
import io.ktor.server.netty.Netty
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import tools.jackson.databind.json.JsonMapper
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.file.Files
import java.nio.file.Path
import java.util.UUID

class SidecarHandshakeTest {
    @Test
    fun `并行侧进程使用真实随机端口并在停止后清理握手`(@TempDir directory: Path) {
        val readyFiles = listOf(directory.resolve("first.json"), directory.resolve("second.json"))
        val launches = readyFiles.map { UUID.randomUUID().toString().replace("-", "") }
        val servers = readyFiles.mapIndexed { index, file ->
            embeddedServer(Netty, host = "127.0.0.1", port = 0) {
                configureSidecarHandshake(mapOf("SIDECAR_READY_FILE" to file.toString(), "SIDECAR_LAUNCH_ID" to launches[index]))
                routing {
                    get("/probe") {
                        val response = launches[index]
                        call.respondText(response)
                    }
                }
            }
        }
        try {
            servers.forEach { it.start(wait = false) }
            val ports = readyFiles.mapIndexed { index, file ->
                val data = JsonMapper.builder().build().readTree(Files.readAllBytes(file))
                assertEquals(1, data.path("version").intValue())
                assertEquals(launches[index], data.path("launchId").stringValue())
                assertEquals(ProcessHandle.current().pid(), data.path("pid").longValue())
                val port = data.path("port").intValue()
                val request = HttpRequest.newBuilder(URI("http://127.0.0.1:$port/probe")).build()
                val response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString())
                assertEquals(200, response.statusCode())
                assertEquals(launches[index], response.body())
                port
            }
            assertNotEquals(ports[0], ports[1])
        } finally {
            servers.forEach { it.stop(0, 1000) }
        }
        readyFiles.forEach { assertFalse(Files.exists(it)) }
    }

    @Test
    fun `未配置侧进程握手时 Web 宿主正常启动`() {
        val server = embeddedServer(Netty, host = "127.0.0.1", port = 0) {
            configureSidecarHandshake(emptyMap())
        }
        try {
            server.start(wait = false)
        } finally {
            server.stop(0, 1000)
        }
    }

    @Test
    fun `不完整的侧进程配置在应用安装阶段失败`(@TempDir directory: Path) {
        val server = embeddedServer(Netty, host = "127.0.0.1", port = 0) {
            configureSidecarHandshake(mapOf("SIDECAR_READY_FILE" to directory.resolve("ready.json").toString()))
        }
        try {
            assertThrows(IllegalArgumentException::class.java) { server.start(wait = false) }
        } finally {
            server.stop(0, 1000)
        }
    }
}
