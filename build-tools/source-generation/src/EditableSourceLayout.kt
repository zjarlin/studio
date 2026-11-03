package site.addzero.toolchain.lowcode

import site.addzero.platform.lowcode.generator.LowcodeGeneratedFile
import java.nio.file.Path
import java.util.Properties
import kotlin.io.path.bufferedReader

internal fun partitionEditableSources(
    defaultRoot: Path,
    sources: List<LowcodeGeneratedFile>,
    layout: Path?,
): Map<Path, List<LowcodeGeneratedFile>> {
    if (layout == null) {
        return mapOf(defaultRoot to sources)
    }
    val properties = Properties()
    layout.bufferedReader().use(properties::load)
    require(properties.isNotEmpty()) { "源码分区不能为空: $layout" }
    val roots = properties.stringPropertyNames().associateWith { prefix ->
        require(prefix.isNotBlank()) { "源码包名前缀不能为空" }
        val relativeRoot = properties.getProperty(prefix)
        require(relativeRoot.isNotBlank()) { "源码目录不能为空: $prefix" }
        layout.parent.resolve(relativeRoot).normalize()
    }
    val partitions = roots.values.distinct().associateWith { mutableListOf<LowcodeGeneratedFile>() }
    sources.forEach { source ->
        val prefix = roots.keys.filter { prefix ->
            source.packageName == prefix || source.packageName.startsWith("$prefix.")
        }.maxByOrNull(String::length)
        requireNotNull(prefix) { "源码未声明模块归属: ${source.packageName}.${source.fileName}" }
        partitions.getValue(roots.getValue(prefix)).add(source)
    }
    return partitions
}
