package site.addzero.biz.site

import java.nio.file.Path
import kotlin.io.path.exists
import kotlin.io.path.readText

internal fun readCorporateSiteMetadataMigration(fileName: String): String {
    val current = Path.of("").toAbsolutePath().normalize()
    val moduleRoot = generateSequence(current) { path -> path.parent }
        .flatMap { path -> sequenceOf(path, path.resolve(MODULE_PATH)) }
        .firstOrNull { path -> path.resolve("module.yaml").exists() && path.resolve(METADATA_DIRECTORY).exists() }
        ?: error("Corporate site module root not found from $current")
    return moduleRoot.resolve(METADATA_DIRECTORY).resolve(fileName).readText()
}

private const val MODULE_PATH = "lib/biz/offcial"
private const val METADATA_DIRECTORY = "src/main/lowcode-metadata/db/migration"
