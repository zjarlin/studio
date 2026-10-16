package site.addzero.toolchain.web

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.nio.file.Files
import java.nio.file.Path
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class WorkspaceBuildLockTest {
    @Test
    fun `workspace builds exclude other processes and threads`(@TempDir workspace: Path) {
        val java = Path.of(System.getProperty("java.home"), "bin", "java").toString()
        val classpath = listOf(
            WorkspaceBuildLockProbe::class.java,
            Class.forName("site.addzero.toolchain.web.WorkspaceBuildLockKt"),
            Unit::class.java,
        ).map { type -> Path.of(type.protectionDomain.codeSource.location.toURI()).toString() }
            .distinct().joinToString(File.pathSeparator)
        val processes = List(2) { index ->
            ProcessBuilder(java, "-cp", classpath, WorkspaceBuildLockProbe::class.java.name,
                workspace.toString(), index.toString())
                .redirectErrorStream(true)
                .start()
        }
        try {
            processes.forEach { process ->
                assertTrue(process.waitFor(30, TimeUnit.SECONDS), "工作区构建锁超时")
                assertEquals(0, process.exitValue(), process.inputStream.bufferedReader().readText())
            }
            assertEquals(4L, Files.list(workspace).use { paths ->
                paths.filter { it.fileName.toString().endsWith(".done") }.count()
            })
        } finally {
            processes.forEach(Process::destroyForcibly)
        }
    }
}

object WorkspaceBuildLockProbe {
    @JvmStatic
    fun main(arguments: Array<String>) {
        val workspace = Path.of(arguments[0])
        val processId = arguments[1]
        Files.createFile(workspace.resolve("$processId.ready"))
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
        while (!Files.exists(workspace.resolve("0.ready")) || !Files.exists(workspace.resolve("1.ready"))) {
            check(System.nanoTime() < deadline) { "另一个构建进程未启动" }
            Thread.sleep(10)
        }
        Executors.newFixedThreadPool(2).use { executor ->
            val tasks = List(2) { threadId ->
                executor.submit {
                    withWorkspaceBuildLock(workspace) {
                        val active = Files.createFile(workspace.resolve("active"))
                        Thread.sleep(100)
                        Files.delete(active)
                        Files.createFile(workspace.resolve("$processId-$threadId.done"))
                    }
                }
            }
            tasks.forEach { it.get(10, TimeUnit.SECONDS) }
        }
    }
}
