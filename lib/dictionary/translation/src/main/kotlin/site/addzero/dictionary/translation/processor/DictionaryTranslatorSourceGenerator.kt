package site.addzero.dictionary.translation.processor

internal object DictionaryTranslatorSourceGenerator {
    fun generate(type: LsiDictionaryType): DictionaryGeneratedSource {
        val content = buildString {
            appendLine("package ${type.generatedPackageName}")
            appendLine()
            appendLine("import tools.jackson.databind.node.ObjectNode")
            appendLine("import org.koin.core.annotation.Single")
            appendLine("import site.addzero.dictionary.translation.DictionaryObjectTranslator")
            appendLine("import site.addzero.dictionary.translation.DictionaryTranslationContext")
            appendLine()
            appendLine("@Single")
            appendLine("class ${type.translatorClassName} : DictionaryObjectTranslator {")
            appendLine("    override fun supports(value: Any): Boolean = value is ${type.qualifiedName}")
            appendLine()
            appendLine("    override fun collect(")
            appendLine("        value: Any,")
            appendLine("        output: ObjectNode,")
            appendLine("        context: DictionaryTranslationContext,")
            appendLine("    ) {")
            appendLine("        val typed = value as ${type.qualifiedName}")
            if (type.jimmerImmutable) {
                appendLine("        val immutable = typed as org.babyfish.jimmer.runtime.ImmutableSpi")
            }
            type.properties.forEachIndexed { index, property ->
                appendProperty(type, property, index)
            }
            appendLine("    }")
            appendLine("}")
        }
        return DictionaryGeneratedSource(
            packageName = type.generatedPackageName,
            fileName = type.translatorClassName,
            content = content,
        )
    }

    private fun StringBuilder.appendProperty(
        type: LsiDictionaryType,
        property: LsiDictionaryProperty,
        index: Int,
    ) {
        if (property.dictionaryCode == null && !property.traversable) {
            return
        }
        val valueName = "property$index"
        val propertyAccess = "typed.${property.name.toKotlinIdentifier()}"
        val statements = buildList {
            add("val $valueName = $propertyAccess")
            property.dictionaryCode?.let { code ->
                add(
                    "context.add(output, \"${property.serializedName.escapeKotlinString()}_dictText\", " +
                        "\"${code.escapeKotlinString()}\", $valueName)",
                )
            }
            if (property.traversable) {
                add(
                    "context.visit($valueName, output.get(\"${property.serializedName.escapeKotlinString()}\"))",
                )
            }
        }
        if (type.jimmerImmutable) {
            appendLine(
                "        if (immutable.__isLoaded(\"${property.name.escapeKotlinString()}\") && " +
                    "immutable.__isVisible(\"${property.name.escapeKotlinString()}\")) {",
            )
            statements.forEach { statement -> appendLine("            $statement") }
            appendLine("        }")
            return
        }
        statements.forEach { statement -> appendLine("        $statement") }
    }
}

private fun String.toKotlinIdentifier(): String = if (this in KOTLIN_KEYWORDS) "`$this`" else this

private fun String.escapeKotlinString(): String =
    replace("\\", "\\\\")
        .replace("\"", "\\\"")
        .replace("$", "\\$")
        .replace("\n", "\\n")
        .replace("\r", "\\r")

private val KOTLIN_KEYWORDS = setOf(
    "as",
    "break",
    "class",
    "continue",
    "do",
    "else",
    "false",
    "for",
    "fun",
    "if",
    "in",
    "interface",
    "is",
    "null",
    "object",
    "package",
    "return",
    "super",
    "this",
    "throw",
    "true",
    "try",
    "typealias",
    "typeof",
    "val",
    "var",
    "when",
    "while",
)
