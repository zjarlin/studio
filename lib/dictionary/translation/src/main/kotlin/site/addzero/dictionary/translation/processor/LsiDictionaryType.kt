package site.addzero.dictionary.translation.processor

internal data class LsiDictionaryType(
    val packageName: String,
    val qualifiedName: String,
    val generatedPackageName: String,
    val translatorClassName: String,
    val jimmerImmutable: Boolean,
    val properties: List<LsiDictionaryProperty>,
)

internal data class LsiDictionaryProperty(
    val name: String,
    val serializedName: String,
    val dictionaryCode: String?,
    val traversable: Boolean,
)

internal data class DictionaryGeneratedSource(
    val packageName: String,
    val fileName: String,
    val content: String,
)
