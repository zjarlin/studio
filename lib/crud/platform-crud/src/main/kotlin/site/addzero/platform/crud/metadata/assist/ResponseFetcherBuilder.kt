package site.addzero.platform.crud.metadata.assist

import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImplementor
import kotlin.reflect.KClass

@Suppress("UNCHECKED_CAST")
fun <E : Any> buildResponseFetcher(
    entityClass: KClass<E>,
    fetchPaths: List<String>,
    excludePaths: List<String> = emptyList(),
): Fetcher<E> {
    val immutableType = ImmutableType.get(entityClass.java)
    val paths = fetchPaths.map(String::trim).filter(String::isNotEmpty)
        .map(immutableType::normalizeIdAliasPath).distinct()
    val excludes = excludePaths.map(String::trim).filter(String::isNotEmpty)
        .map(immutableType::normalizeIdAliasPath).distinct()
    return buildFetcher(immutableType, paths, excludes) as Fetcher<E>
}

private fun ImmutableType.normalizeIdAliasPath(path: String): String {
    val propertyName = path.substringBefore('.')
    val remainder = path.substringAfter('.', missingDelimiterValue = "")
    val property = props[propertyName]
    if (property != null) {
        val targetType = property.targetType
        return if (targetType != null && remainder.isNotEmpty()) {
            "$propertyName.${targetType.normalizeIdAliasPath(remainder)}"
        } else {
            path
        }
    }
    val association = associationForIdAlias(propertyName) ?: return path
    return "${association.name}.${association.targetType.idProp.name}"
}

@Suppress("UNCHECKED_CAST")
private fun buildFetcher(type: ImmutableType, paths: List<String>, excludePaths: List<String>): Fetcher<Any> {
    val branchTypes = type.inheritanceInfo?.getConcreteTypes(type)
        ?.filterNot { branchType -> branchType == type }
        .orEmpty()
    val supportedTypes = listOf(type) + branchTypes
    paths.validateFetcherPaths(supportedTypes, "响应 Fetcher 字段不存在")
    excludePaths.validateFetcherPaths(supportedTypes, "响应 Fetcher 排除字段不存在")

    var fetcher = buildFetcherForType(
        type = type,
        paths = paths.supportedBy(type),
        excludePaths = excludePaths.supportedBy(type),
    )
    branchTypes.forEach { branchType ->
        fetcher = fetcher.__forType(
            buildFetcherForType(
                type = branchType,
                paths = paths.supportedBy(branchType),
                excludePaths = excludePaths.supportedBy(branchType),
            ),
        )
    }
    return fetcher
}

@Suppress("UNCHECKED_CAST")
private fun buildFetcherForType(
    type: ImmutableType,
    paths: List<String>,
    excludePaths: List<String>,
): FetcherImplementor<Any> {
    var fetcher = FetcherImpl(type.javaClass as Class<Any>).allScalarFields()
    excludePaths.filterNot { path -> '.' in path }.forEach { propertyName ->
        fetcher = fetcher.remove(propertyName)
    }
    paths.groupBy { path -> path.substringBefore('.') }
        .toSortedMap()
        .forEach { (propertyName, propertyPaths) ->
            if (propertyName == "*") {
                return@forEach
            }
            val property = type.props[propertyName]
                ?: throw IllegalArgumentException("响应 Fetcher 字段不存在: ${type.javaClass.name}.$propertyName")
            val nestedPaths = propertyPaths.mapNotNull { path ->
                path.substringAfter('.', missingDelimiterValue = "").takeIf(String::isNotEmpty)
            }
            val nestedExcludes = excludePaths.mapNotNull { path ->
                path.takeIf { candidate -> candidate.substringBefore('.') == propertyName }
                    ?.substringAfter('.', missingDelimiterValue = "")
                    ?.takeIf(String::isNotEmpty)
            }
            fetcher = if (nestedPaths.isEmpty()) {
                fetcher.add(propertyName)
            } else {
                val targetType = property.targetType
                    ?: throw IllegalArgumentException("响应 Fetcher 路径不是关联字段: ${type.javaClass.name}.$propertyName")
                fetcher.add(propertyName, buildFetcher(targetType, nestedPaths, nestedExcludes))
            }
        }
    return fetcher
}

private fun List<String>.supportedBy(type: ImmutableType): List<String> =
    filter { path -> path == "*" || type.props.containsKey(path.substringBefore('.')) }

private fun List<String>.validateFetcherPaths(types: List<ImmutableType>, message: String) {
    forEach { path ->
        val propertyName = path.substringBefore('.')
        require(propertyName == "*" || types.any { type -> type.props.containsKey(propertyName) }) {
            "$message: ${types.first().javaClass.name}.$propertyName"
        }
    }
}
