package site.addzero.application.compiler

/** 校验 Library 元数据能够确定性解析为模块与功能目录。 */
fun validateLibraries(libraries: List<LsiLibraryDefinition>): List<String> = buildList {
    duplicateValues(libraries.map(LsiLibraryDefinition::id)).forEach { id ->
        add("Library ID 重复: $id")
    }
    duplicateValues(libraries.map(LsiLibraryDefinition::code)).forEach { code ->
        add("Library 标识重复: $code")
    }
    duplicateValues(libraries.map { library -> library.spec.dependency }).forEach { dependency ->
        add("Library 目标模块重复: $dependency")
    }
    libraries.forEach { library ->
        val spec = library.spec
        if (!isValidApplicationId(library.code)) add("Library 标识不合法: ${library.code}")
        if (library.displayName.isBlank()) add("Library 名称不能为空: ${library.code}")
        if (spec.schemaVersion != CURRENT_LIBRARY_SCHEMA_VERSION) {
            add("不支持的 Library 定义版本: ${library.code}/${spec.schemaVersion}")
        }
        if (!spec.dependency.matches(LIBRARY_DEPENDENCY_PATTERN)) {
            add("Library dependency 不合法: ${library.code}/${spec.dependency}")
        }
        if (!spec.scanPackage.matches(PACKAGE_PATTERN)) {
            add("Library scanPackage 不合法: ${library.code}/${spec.scanPackage}")
        }
        if (!spec.packagePrefix.matches(PACKAGE_PATTERN)) {
            add("Library packagePrefix 不合法: ${library.code}/${spec.packagePrefix}")
        }
        duplicateValues(spec.runtimeDependencies).forEach { dependency ->
            add("Library 运行时依赖重复: ${library.code}/$dependency")
        }
        duplicateValues(library.features.map(LsiLibraryFeature::id)).forEach { featureId ->
            add("Library 功能 ID 重复: ${library.code}/$featureId")
        }
        duplicateValues(library.features.map(LsiLibraryFeature::featureCode)).forEach { featureCode ->
            add("Library 功能标识重复: ${library.code}/$featureCode")
        }
        val featuresById = library.features.associateBy(LsiLibraryFeature::id)
        library.features.forEach { feature ->
            if (feature.libraryId != library.id) {
                add("Library 功能归属错误: ${library.code}/${feature.featureCode}")
            }
            if (!FEATURE_CODE_PATTERN.matches(feature.featureCode)) {
                add("Library 功能标识不合法: ${library.code}/${feature.featureCode}")
            }
            if (feature.name.isBlank()) add("Library 功能名称不能为空: ${library.code}/${feature.featureCode}")
            val expectedParentCode = feature.featureCode.substringBeforeLast('.', missingDelimiterValue = "")
            val parent = feature.parentId?.let(featuresById::get)
            if (expectedParentCode.isEmpty() && feature.parentId != null) {
                add("Library 一级功能不能设置父目录: ${library.code}/${feature.featureCode}")
            } else if (expectedParentCode.isNotEmpty() && parent == null) {
                add("Library 子功能缺少父功能目录: ${library.code}/${feature.featureCode} -> $expectedParentCode")
            } else if (parent != null && parent.featureCode != expectedParentCode) {
                add("Library 父功能必须是直接点分前缀: ${library.code}/${feature.featureCode} -> ${parent.featureCode}")
            }
        }
    }
}

private val LIBRARY_DEPENDENCY_PATTERN = Regex("//[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)+")
private val PACKAGE_PATTERN = Regex("[a-zA-Z_][a-zA-Z0-9_]*(?:\\.[a-zA-Z_][a-zA-Z0-9_]*)+")
private val FEATURE_CODE_PATTERN = Regex("[a-z0-9](?:[a-z0-9_]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9_]*[a-z0-9])?)*")

private fun <T> duplicateValues(values: List<T>): Set<T> =
    values.groupingBy { value -> value }.eachCount().filterValues { count -> count > 1 }.keys
