package site.addzero.dictionary.translation.processor

import com.google.devtools.ksp.processing.CodeGenerator
import com.google.devtools.ksp.processing.Dependencies
import com.google.devtools.ksp.processing.KSPLogger
import com.google.devtools.ksp.processing.Resolver
import com.google.devtools.ksp.processing.SymbolProcessor
import com.google.devtools.ksp.processing.SymbolProcessorEnvironment
import com.google.devtools.ksp.processing.SymbolProcessorProvider
import com.google.devtools.ksp.symbol.ClassKind
import com.google.devtools.ksp.symbol.KSAnnotated
import com.google.devtools.ksp.symbol.KSAnnotation
import com.google.devtools.ksp.symbol.KSClassDeclaration
import com.google.devtools.ksp.symbol.KSDeclaration
import com.google.devtools.ksp.symbol.KSFile
import com.google.devtools.ksp.symbol.KSPropertyDeclaration
import com.google.devtools.ksp.symbol.KSType
import com.google.devtools.ksp.symbol.Modifier

class DictionaryTranslationProcessorProvider : SymbolProcessorProvider {
    override fun create(environment: SymbolProcessorEnvironment): SymbolProcessor =
        object : SymbolProcessor {
            private val types = linkedMapOf<String, LsiDictionaryType>()
            private val sourceFiles = linkedMapOf<String, KSFile>()

            override fun process(resolver: Resolver): List<KSAnnotated> {
                resolver.getAllFiles().filterNot(KSFile::isKspGenerated).forEach { sourceFile ->
                    sourceFile.declarations.recursiveClasses().forEach { declaration ->
                        declaration.toLsiDictionaryType(environment.logger)?.let { type ->
                            types[type.qualifiedName] = type
                            sourceFiles[type.qualifiedName] = sourceFile
                        }
                    }
                }
                return emptyList()
            }

            override fun finish() {
                types.values
                    .sortedBy(LsiDictionaryType::qualifiedName)
                    .forEach { type -> generateTranslator(environment.codeGenerator, type, sourceFiles[type.qualifiedName]) }
            }
        }
}

private fun generateTranslator(
    codeGenerator: CodeGenerator,
    type: LsiDictionaryType,
    sourceFile: KSFile?,
): Unit {
    val source = DictionaryTranslatorSourceGenerator.generate(type)
    val dependencies = sourceFile
        ?.let { file -> Dependencies(aggregating = false, file) }
        ?: Dependencies.ALL_FILES
    codeGenerator.createNewFile(
        dependencies = dependencies,
        packageName = source.packageName,
        fileName = source.fileName,
    ).bufferedWriter().use { writer -> writer.write(source.content) }
}

private fun Sequence<KSDeclaration>.recursiveClasses(): Sequence<KSClassDeclaration> = flatMap { declaration ->
    if (declaration is KSClassDeclaration) {
        sequenceOf(declaration) + declaration.declarations.recursiveClasses()
    } else {
        emptySequence()
    }
}

private fun KSFile.isKspGenerated(): Boolean = filePath.isKspGeneratedPath()

internal fun String.isKspGeneratedPath(): Boolean {
    val normalizedPath = replace('\\', '/')
    return normalizedPath.contains("/build/generated/ksp/") ||
        (normalizedPath.contains("/generated/") && normalizedPath.contains("/src/ksp/"))
}

private fun KSClassDeclaration.toLsiDictionaryType(logger: KSPLogger): LsiDictionaryType? {
    if (classKind !in SUPPORTED_CLASS_KINDS || qualifiedName == null) {
        return null
    }
    val dictionaryProperties = getAllProperties()
        .filterNot { property -> property.modifiers.any { modifier -> modifier in INACCESSIBLE_MODIFIERS } }
        .mapNotNull { property -> property.toLsiDictionaryProperty() }
        .distinctBy(LsiDictionaryProperty::name)
        .toList()
    if (dictionaryProperties.none { property -> property.dictionaryCode != null }) {
        return null
    }
    val packageName = packageName.asString()
    val qualifiedName = checkNotNull(qualifiedName?.asString())
    val relativeName = qualifiedName.removePrefix("$packageName.")
    val translatorClassName = relativeName.replace(NON_IDENTIFIER, "_") + "DictionaryTranslator"
    dictionaryProperties.filter { property -> property.dictionaryCode != null }
        .forEach { property ->
            if (property.dictionaryCode.isNullOrBlank()) {
                logger.error("@Dict.code 不能为空", this)
            }
        }
    return LsiDictionaryType(
        packageName = packageName,
        qualifiedName = qualifiedName,
        generatedPackageName = "$packageName.dictionary.generated",
        translatorClassName = translatorClassName,
        jimmerImmutable = annotations.any { annotation -> annotation.qualifiedName() in JIMMER_IMMUTABLE_ANNOTATIONS },
        properties = dictionaryProperties,
    )
}

private fun KSPropertyDeclaration.toLsiDictionaryProperty(): LsiDictionaryProperty? {
    val annotations = annotationsWithGetter().toList()
    if (annotations.any { annotation -> annotation.qualifiedName() == JACKSON_IGNORE_ANNOTATION }) {
        return null
    }
    val resolvedType = type.resolve()
    val name = simpleName.asString()
    val serializedName = annotations
        .firstOrNull { annotation -> annotation.qualifiedName() == JACKSON_PROPERTY_ANNOTATION }
        ?.stringArgument("value")
        ?.takeIf(String::isNotBlank)
        ?: name
    val dictionaryCode = annotations
        .firstOrNull { annotation -> annotation.qualifiedName() == DICT_ANNOTATION }
        ?.stringArgument("code")
    return LsiDictionaryProperty(
        name = name,
        serializedName = serializedName,
        dictionaryCode = dictionaryCode,
        traversable = resolvedType.isTraversable(),
    )
}

private fun KSPropertyDeclaration.annotationsWithGetter(): Sequence<KSAnnotation> =
    annotations + (getter?.annotations ?: emptySequence())

private fun KSAnnotation.qualifiedName(): String? = annotationType.resolve().declaration.qualifiedName?.asString()

private fun KSAnnotation.stringArgument(name: String): String? =
    arguments.firstOrNull { argument -> argument.name?.asString() == name }?.value as? String

private fun KSType.isTraversable(): Boolean {
    val declaration = declaration as? KSClassDeclaration ?: return true
    if (declaration.classKind == ClassKind.ENUM_CLASS) {
        return false
    }
    return declaration.qualifiedName?.asString() !in SCALAR_TYPES
}

private val SUPPORTED_CLASS_KINDS = setOf(ClassKind.CLASS, ClassKind.INTERFACE, ClassKind.OBJECT)
private val INACCESSIBLE_MODIFIERS = setOf(Modifier.PRIVATE, Modifier.PROTECTED)
private val NON_IDENTIFIER = Regex("[^A-Za-z0-9_]")
private const val DICT_ANNOTATION = "site.addzero.dictionary.translation.Dict"
private const val JACKSON_IGNORE_ANNOTATION = "com.fasterxml.jackson.annotation.JsonIgnore"
private const val JACKSON_PROPERTY_ANNOTATION = "com.fasterxml.jackson.annotation.JsonProperty"
private val JIMMER_IMMUTABLE_ANNOTATIONS = setOf(
    "org.babyfish.jimmer.sql.Entity",
    "org.babyfish.jimmer.sql.MappedSuperclass",
    "org.babyfish.jimmer.sql.Embeddable",
)
private val SCALAR_TYPES = setOf(
    "kotlin.Any",
    "kotlin.Boolean",
    "kotlin.Byte",
    "kotlin.ByteArray",
    "kotlin.Char",
    "kotlin.Double",
    "kotlin.Float",
    "kotlin.Int",
    "kotlin.Long",
    "kotlin.Short",
    "kotlin.String",
    "java.math.BigDecimal",
    "java.math.BigInteger",
    "java.time.Duration",
    "java.time.Instant",
    "java.time.LocalDate",
    "java.time.LocalDateTime",
    "java.time.LocalTime",
    "java.time.OffsetDateTime",
    "java.time.OffsetTime",
    "java.time.Period",
    "java.time.Year",
    "java.time.YearMonth",
    "java.time.ZonedDateTime",
    "java.util.UUID",
)
