package site.addzero.platform.lowcode.generator

/** 将持久化函数定义生成为运行时可发现的函数目录。 */
object LowcodeStoredFunctionSourceGenerator {
    fun generate(
        functions: List<LowcodeStoredFunctionMeta>,
        contributorId: String,
    ): List<LowcodeGeneratedFile> = functions
        .filter { function -> function.contributorId == contributorId }
        .groupBy(LowcodeStoredFunctionMeta::featurePackageName)
        .toSortedMap()
        .map { (featurePackageName, featureFunctions) ->
            generateCatalog(featurePackageName, featureFunctions.sortedBy(LowcodeStoredFunctionMeta::functionCode))
        }

    private fun generateCatalog(
        featurePackageName: String,
        functions: List<LowcodeStoredFunctionMeta>,
    ): LowcodeGeneratedFile {
        val layout = featurePackageName.generatedLayout()
        val packageName = layout.packageName(LowcodeGeneratedResourceKind.FUNCTIONS)
        val definitions = functions.joinToString(",\n") { function ->
            """
                StoredFunctionDefinition(
                    code = ${function.functionCode.quoted()},
                    name = ${function.name.quoted()},
                    parameterNames = ${function.parameterNames.kotlinList()},
                    dependencies = ${function.dependencies.sorted().kotlinSet()},
                    body = ${function.body.quoted()},
                    language = StoredFunctionLanguage.${function.language.name},
                )
            """.trimIndent().prependIndent("        ")
        }
        val content = """
            package $packageName

            import org.koin.core.annotation.Single
            import site.addzero.platform.lowcode.StoredFunctionCatalog
            import site.addzero.platform.lowcode.StoredFunctionDefinition
            import site.addzero.platform.lowcode.StoredFunctionLanguage

            @Single
            internal class FunctionCatalog : StoredFunctionCatalog {
                override val functions: List<StoredFunctionDefinition> = listOf(
            $definitions
                )
            }
        """.trimIndent() + "\n"
        return LowcodeGeneratedFile(
            packageName = packageName,
            fileName = "FunctionCatalog",
            relativePath = layout.relativeSourcePath(LowcodeGeneratedResourceKind.FUNCTIONS, "FunctionCatalog"),
            content = generatedByStudio(content),
        )
    }

    private fun List<String>.kotlinList(): String = joinToString(prefix = "listOf(", postfix = ")") { value -> value.quoted() }

    private fun List<String>.kotlinSet(): String = when (size) {
        0 -> "emptySet()"
        1 -> "setOf(${single().quoted()})"
        else -> joinToString(prefix = "setOf(", postfix = ")") { value -> value.quoted() }
    }

    private fun String.quoted(): String = buildString(length + 2) {
        append('"')
        this@quoted.forEach { character ->
            append(
                when (character) {
                    '\\' -> "\\\\"
                    '"' -> "\\\""
                    '$' -> "\\\$"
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
