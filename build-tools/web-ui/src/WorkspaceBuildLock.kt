package site.addzero.toolchain.web

import java.nio.channels.FileChannel
import java.nio.file.Path
import java.nio.file.StandardOpenOption.CREATE
import java.nio.file.StandardOpenOption.WRITE
import kotlin.io.path.createParentDirectories

internal fun withWorkspaceBuildLock(workspaceDirectory: Path, build: () -> Unit) {
    val workspace = workspaceDirectory.toRealPath()
    // 插件可能运行在独立进程或类加载器中；同一 JVM 也必须避免重叠文件锁。
    synchronized(workspace.toString().intern()) {
        val lockFile = workspace.resolve("build/pnpm-build.lock").createParentDirectories()
        FileChannel.open(lockFile, CREATE, WRITE).use { channel ->
            channel.lock().use {
                build()
            }
        }
    }
}
