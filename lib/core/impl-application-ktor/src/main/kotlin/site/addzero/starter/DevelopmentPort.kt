package site.addzero.starter

import java.util.concurrent.TimeUnit

/** 开发运行前终止占用监听端口的旧进程。 */
fun prepareDevelopmentPort(profile: String, defaultPort: Int) {
    prepareDevelopmentPort(
        profile,
        defaultPort,
        developmentPortTakeoverEnabled(
            profile,
            System.getenv(DEVELOPMENT_PORT_TAKEOVER_ENVIRONMENT_NAME),
        ),
    )
}

internal fun prepareDevelopmentPort(profile: String, defaultPort: Int, enabled: Boolean) {
    if (profile != DEVELOPMENT_PROFILE || !enabled) {
        return
    }

    val port = System.getenv(PORT_ENVIRONMENT_NAME)?.toIntOrNull() ?: defaultPort
    require(port in VALID_PORT_RANGE) { "开发服务端口无效: $port" }

    val processIds = listeningProcessIds(port)
    if (processIds.isEmpty()) {
        return
    }

    println("开发服务端口 $port 已被进程 ${processIds.joinToString()} 占用，正在终止旧进程")
    processIds.forEach(::terminateProcessTree)
    repeat(PORT_RELEASE_CHECK_ATTEMPTS) {
        if (listeningProcessIds(port).isEmpty()) {
            return
        }
        Thread.sleep(PORT_RELEASE_CHECK_INTERVAL_MILLIS)
    }
    error("开发服务端口 $port 未能释放，占用进程: ${listeningProcessIds(port).joinToString()}")
}

private fun listeningProcessIds(port: Int): Set<Long> {
    val currentProcessId = ProcessHandle.current().pid()
    val processIds = if (isWindows()) {
        windowsListeningProcessIds(commandOutput("netstat.exe", "-ano", "-p", "tcp"), port)
    } else {
        unixListeningProcessIds(commandOutput("lsof", "-nP", "-tiTCP:$port", "-sTCP:LISTEN"))
    }
    return processIds - currentProcessId
}

private fun terminateProcessTree(processId: Long) {
    if (isWindows()) {
        val exitCode = ProcessBuilder(
            "taskkill.exe",
            "/PID",
            processId.toString(),
            "/T",
            "/F",
        )
            .inheritIO()
            .start()
            .waitFor()
        check(exitCode == 0) { "终止进程 $processId 失败，taskkill 退出码: $exitCode" }
        return
    }

    val process = ProcessHandle.of(processId).orElse(null) ?: return
    val descendants = process.descendants().toList().asReversed()
    descendants.forEach(ProcessHandle::destroy)
    process.destroy()
    val stoppedProcess = process.onExit()
        .completeOnTimeout(process, PROCESS_STOP_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .get()
    if (stoppedProcess.isAlive) {
        process.destroyForcibly()
    }
    descendants.filter(ProcessHandle::isAlive).forEach(ProcessHandle::destroyForcibly)
}

private fun commandOutput(vararg command: String): String {
    val process = ProcessBuilder(*command)
        .redirectErrorStream(true)
        .start()
    val output = process.inputStream.bufferedReader().use { reader -> reader.readText() }
    val exitCode = process.waitFor()
    check(exitCode == 0 || output.isBlank()) {
        "查询端口占用失败，退出码 $exitCode: ${command.joinToString(" ")}\n${output.trim()}"
    }
    return output
}

internal fun unixListeningProcessIds(output: String): Set<Long> =
    output.lineSequence()
        .map(String::trim)
        .filter(String::isNotEmpty)
        .mapNotNull(String::toLongOrNull)
        .toSet()

internal fun windowsListeningProcessIds(output: String, port: Int): Set<Long> =
    output.lineSequence()
        .map { line -> line.trim().split(WHITESPACE) }
        .filter { columns ->
            columns.size >= WINDOWS_NETSTAT_COLUMN_COUNT &&
                columns[0].equals("TCP", ignoreCase = true) &&
                columns[1].substringAfterLast(':').toIntOrNull() == port &&
                columns[3].equals("LISTENING", ignoreCase = true)
        }
        .mapNotNull { columns -> columns.last().toLongOrNull() }
        .toSet()

internal fun developmentPortTakeoverEnabled(profile: String, value: String?): Boolean {
    if (profile != DEVELOPMENT_PROFILE) {
        return false
    }
    val normalizedValue = value?.trim()?.ifEmpty { null } ?: return true
    return requireNotNull(normalizedValue.toBooleanStrictOrNull()) {
        "$DEVELOPMENT_PORT_TAKEOVER_ENVIRONMENT_NAME 仅支持 true 或 false"
    }
}

private fun isWindows(): Boolean =
    System.getProperty("os.name").startsWith("Windows", ignoreCase = true)

private const val DEVELOPMENT_PROFILE = "dev"
private const val DEVELOPMENT_PORT_TAKEOVER_ENVIRONMENT_NAME = "DEVELOPMENT_PORT_TAKEOVER_ENABLED"
private const val PORT_ENVIRONMENT_NAME = "PORT"
private const val PROCESS_STOP_TIMEOUT_SECONDS = 3L
private const val PORT_RELEASE_CHECK_ATTEMPTS = 30
private const val PORT_RELEASE_CHECK_INTERVAL_MILLIS = 100L
private const val WINDOWS_NETSTAT_COLUMN_COUNT = 5
private val VALID_PORT_RANGE = 1..65535
private val WHITESPACE = Regex("\\s+")
