package site.addzero.starter

import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStopped
import io.ktor.server.application.ServerReady
import io.ktor.server.engine.ConnectorType
import kotlinx.coroutines.runBlocking
import tools.jackson.databind.json.JsonMapper
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption

// 仅由本地宿主显式启用；端口绑定完成后原子发布本次子进程的就绪信息。
internal fun Application.configureSidecarHandshake(environment: Map<String, String> = System.getenv()) {
    val file = environment["SIDECAR_READY_FILE"]
    val launchId = environment["SIDECAR_LAUNCH_ID"]
    if (file == null && launchId == null) {
        return
    }
    require(!file.isNullOrBlank() && launchId != null && launchId.matches(Regex("[a-f0-9]{32}"))) {
        "SIDECAR_READY_FILE 和 SIDECAR_LAUNCH_ID 必须同时提供有效值"
    }
    val readyFile = Path.of(file)
    require(readyFile.isAbsolute && Files.isDirectory(readyFile.parent)) {
        "SIDECAR_READY_FILE 必须位于宿主已创建的绝对目录内"
    }
    require(!Files.exists(readyFile)) { "本次启动的握手文件已存在" }
    monitor.subscribe(ServerReady) {
        val connectors = runBlocking { engine.resolvedConnectors() }
        require(connectors.size == 1) { "侧进程只允许一个 HTTP 监听端口" }
        val connector = connectors.single()
        require(connector.type == ConnectorType.HTTP && connector.host == "127.0.0.1" && connector.port in 1..65535) {
            "侧进程必须绑定 127.0.0.1 的有效 HTTP 端口"
        }
        val payload = mapOf(
            "version" to 1,
            "launchId" to launchId,
            "pid" to ProcessHandle.current().pid(),
            "port" to connector.port,
        )
        val bytes = JsonMapper.builder().build().writeValueAsBytes(payload)
        val temporary = Files.createTempFile(readyFile.parent, ".ready-", ".tmp")
        try {
            Files.write(temporary, bytes)
            Files.move(temporary, readyFile, StandardCopyOption.ATOMIC_MOVE)
        } finally {
            Files.deleteIfExists(temporary)
        }
    }
    monitor.subscribe(ApplicationStopped) {
        Files.deleteIfExists(readyFile)
    }
}
