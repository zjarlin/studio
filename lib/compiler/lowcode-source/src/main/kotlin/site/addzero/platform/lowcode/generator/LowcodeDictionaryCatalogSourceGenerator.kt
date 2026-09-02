package site.addzero.platform.lowcode.generator

/** 将 Studio 字典项生成为运行时静态标签目录。 */
object LowcodeDictionaryCatalogSourceGenerator {
    fun generate(
        dictionaries: List<LowcodeDictionaryMeta>,
        models: List<LowcodeModelMeta>,
        contributorId: String,
    ): List<LowcodeGeneratedFile> {
        val modelsByCode = models.associateBy(LowcodeModelMeta::modelCode)
        return dictionaries
            .mapNotNull { dictionary ->
                val owner = dictionary.ownerModelCode?.let(modelsByCode::get) ?: return@mapNotNull null
                dictionary to owner
            }
            .filter { (_, owner) -> owner.contributorId == contributorId }
            .groupBy { (_, owner) -> owner.featurePackageName }
            .toSortedMap()
            .map { (featurePackageName, entries) ->
                generateCatalog(
                    featurePackageName,
                    entries.map { (dictionary, _) -> dictionary }
                        .sortedBy(LowcodeDictionaryMeta::dictionaryCode),
                )
            }
    }

    private fun generateCatalog(
        featurePackageName: String,
        dictionaries: List<LowcodeDictionaryMeta>,
    ): LowcodeGeneratedFile {
        val layout = featurePackageName.generatedLayout()
        val packageName = layout.packageName(LowcodeGeneratedResourceKind.DICTIONARIES)
        val labels = dictionaries
            .flatMap { dictionary ->
                dictionary.items.map { item ->
                    "StoredDictionaryLookup(${dictionary.dictionaryCode.quoted()}, ${item.value.quoted()}) to ${item.label.quoted()}"
                }
            }
            .joinToString(",\n")
            .prependIndent("        ")
        val content = """
            package $packageName

            import org.koin.core.annotation.Single
            import site.addzero.platform.lowcode.StoredDictionaryCatalog
            import site.addzero.platform.lowcode.StoredDictionaryLookup

            @Single
            internal class DictionaryCatalog : StoredDictionaryCatalog {
                private val labels = mapOf(
            $labels
                )

                override fun findLabels(lookups: Set<StoredDictionaryLookup>): Map<StoredDictionaryLookup, String> =
                    labels.filterKeys(lookups::contains)
            }
        """.trimIndent() + "\n"
        return LowcodeGeneratedFile(
            packageName = packageName,
            fileName = "DictionaryCatalog",
            relativePath = layout.relativeSourcePath(
                LowcodeGeneratedResourceKind.DICTIONARIES,
                "DictionaryCatalog",
            ),
            content = generatedByStudio(content),
        )
    }

    private fun String.quoted(): String = buildString(length + 2) {
        append('"')
        this@quoted.forEach { character ->
            append(
                when (character) {
                    '\\' -> "\\\\"
                    '"' -> "\\\""
                    '\n' -> "\\n"
                    '\r' -> "\\r"
                    '\t' -> "\\t"
                    else -> character.toString()
                },
            )
        }
        append('"')
    }
}
