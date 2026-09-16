package site.addzero.iot.simulation

import java.nio.file.Files
import java.nio.file.Path

internal object WorkerResources {
    val directory: Path by lazy {
        val root = Files.createTempDirectory("device-simulator-")
        root.toFile().deleteOnExit()
        val loader = javaClass.classLoader
        val files = requireNotNull(loader.getResourceAsStream("simulator/files.list")).bufferedReader().use { it.readLines() }
        files.filter(String::isNotBlank).forEach { name ->
            val target = root.resolve(name).normalize()
            check(target.startsWith(root))
            Files.createDirectories(target.parent)
            target.parent.toFile().deleteOnExit()
            requireNotNull(loader.getResourceAsStream("simulator/$name")).use { Files.copy(it, target) }
            target.toFile().deleteOnExit()
        }
        root
    }
}
