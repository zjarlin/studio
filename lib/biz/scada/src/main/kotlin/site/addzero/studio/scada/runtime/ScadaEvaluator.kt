package site.addzero.studio.scada.runtime

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import org.koin.core.annotation.Single
import java.nio.file.Files
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** 计算只消费调用方提供的定义与采样 JSON，不读取租户身份、数据库或用户会话。 */
interface ScadaEvaluator {
    suspend fun evaluate(input: String): String
}

/**
 * 计算进程的 Node 可执行文件。
 *
 * 本包不读宿主配置：路径由宿主通过 `ScadaHostConfigSpi` 注入（见 `lib/biz/iot/impl-iot-scada-ktor`）。
 * 无参构造只为无宿主的测试与独立调用保留，值取自 `SCADA_NODE_EXECUTABLE`。
 */
open class ScadaNodeSettings(val executable: String = defaultExecutable())

private fun defaultExecutable(): String =
    System.getenv("SCADA_NODE_EXECUTABLE")?.takeIf { it.isNotBlank() } ?: "node"

/** 单次计算拥有独立进程、受限堆和超时，取消或异常后回收进程与临时资源。 */
@Single
class NodeScadaEvaluator(private val settings: ScadaNodeSettings) : ScadaEvaluator {
    override suspend fun evaluate(input: String): String = runInterruptible(Dispatchers.IO) {
        require(input.toByteArray().size <= MAX_BYTES) { "计算输入过大" }
        val directory = Files.createTempDirectory("scada-evaluation-")
        try {
            for (name in listOf("script.mjs", "assets.mjs", "dashboard.mjs", "control-logic.mjs", "control-assets.mjs", "imports.mjs", "runner.mjs")) {
                val source = requireNotNull(javaClass.getResourceAsStream("/scada-runtime/$name")) { "解释器资源缺失" }
                source.use { Files.copy(it, directory.resolve(name)) }
            }
            val builder = ProcessBuilder(settings.executable, "--max-old-space-size=64", "--stack-size=2048", directory.resolve("runner.mjs").toString())
            // 计算进程不继承数据库凭据、令牌或可注入脚本的 Node 环境参数。
            val inherited = builder.environment().toMap()
            builder.environment().clear()
            for (key in listOf("PATH", "SystemRoot", "WINDIR", "TEMP", "TMP")) {
                inherited[key]?.let { builder.environment()[key] = it }
            }
            val process = builder.start()
            val executor = Executors.newVirtualThreadPerTaskExecutor()
            try {
                val output = executor.submit<ByteArray> { process.inputStream.readNBytes(MAX_BYTES + 1) }
                val error = executor.submit<ByteArray> { process.errorStream.readNBytes(4096) }
                val writer = executor.submit { process.outputStream.bufferedWriter().use { it.write(input) } }
                check(process.waitFor(3, TimeUnit.SECONDS)) { "变量计算超时" }
                writer.get()
                val bytes = output.get()
                check(process.exitValue() == 0) { "变量计算失败：${String(error.get()).take(2000)}" }
                check(bytes.size <= MAX_BYTES) { "计算输出过大" }
                String(bytes)
            } finally {
                process.destroyForcibly()
                process.inputStream.close()
                process.errorStream.close()
                process.outputStream.close()
                executor.shutdownNow()
            }
        } finally {
            Files.list(directory).use { files -> files.forEach(Files::deleteIfExists) }
            Files.deleteIfExists(directory)
        }
    }
}

private const val MAX_BYTES = 32 * 1024 * 1024
