package site.addzero.iot.simulation.serial

import kotlinx.coroutines.delay
import site.addzero.iot.simulation.SerialSimulationOptions
import site.addzero.iot.simulation.SimulatorRuntimeOptions
import java.nio.channels.FileChannel
import java.nio.channels.FileLock
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardOpenOption
import java.util.UUID

internal class SerialPorts(private val settings: SerialSimulationOptions) : AutoCloseable {
    var server = settings.port; private set
    var client = settings.clientPort; private set
    private var process: Process? = null
    private var channel: FileChannel? = null
    private var lock: FileLock? = null

    suspend fun start(options: SimulatorRuntimeOptions) {
        if (settings.mode == "physical") return
        val directory = Path.of(System.getProperty("java.io.tmpdir"), "device-simulator-serial-${System.getProperty("user.name")}", settings.virtualPortKey ?: UUID.randomUUID().toString())
        Files.createDirectories(directory)
        channel = FileChannel.open(directory.resolve("owner.lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE)
        lock = try { channel!!.tryLock() } catch (_: java.nio.channels.OverlappingFileLockException) { null }
        require(lock != null) { "虚拟串口已被另一个模拟器占用" }
        server = directory.resolve("server").toString()
        client = directory.resolve("client").toString()
        listOf(server, client).forEach { name ->
            val path = Path.of(name)
            require(!Files.exists(path) || Files.isSymbolicLink(path)) { "虚拟串口路径已被普通文件占用" }
            Files.deleteIfExists(path)
        }
        process = ProcessBuilder(options.serialBridgeExecutable, "pty,raw,echo=0,link=$server", "pty,raw,echo=0,link=$client")
            .redirectError(ProcessBuilder.Redirect.DISCARD).redirectOutput(ProcessBuilder.Redirect.DISCARD).start()
        repeat(100) {
            check(process!!.isAlive) { "socat 无法创建虚拟串口" }
            if (Files.exists(Path.of(server)) && Files.exists(Path.of(client))) return
            delay(20)
        }
        error("虚拟串口创建超时")
    }

    override fun close() {
        process?.let { p -> p.destroy(); if (!p.waitFor(2, java.util.concurrent.TimeUnit.SECONDS)) { p.destroyForcibly(); p.waitFor() } }
        if (lock != null) listOf(server, client).forEach { if (Files.isSymbolicLink(Path.of(it))) Files.deleteIfExists(Path.of(it)) }
        lock?.release(); lock = null
        channel?.close(); channel = null
    }
}
