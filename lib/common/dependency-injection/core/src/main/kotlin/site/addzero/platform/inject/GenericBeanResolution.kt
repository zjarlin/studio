package site.addzero.platform.inject

import org.koin.core.Koin
import org.koin.core.annotation.KoinInternalApi
import org.koin.core.definition.BeanDefinition
import org.koin.core.qualifier.Qualifier
import kotlin.reflect.KClass

/**
 * 从 Koin 根作用域中按原始类型和任意数量顶层泛型实参唯一获取 Bean。
 *
 * Koin 暂无公开的定义枚举 API，因此内部注册表访问只收口在此适配边界。
 */
@OptIn(KoinInternalApi::class)
fun <A : Any> Koin.getGenericBean(
    genericType: KClass<A>,
    vararg typeArguments: KClass<*>,
    qualifier: Qualifier? = null,
): A {
    require(genericType.java.typeParameters.size == typeArguments.size) {
        "${genericType.displayName()} 需要 ${genericType.java.typeParameters.size} 个类型实参，" +
            "实际传入 ${typeArguments.size} 个"
    }

    val expectedTypes = typeArguments.toList()
    val rootScopeQualifier = scopeRegistry.rootScope.scopeQualifier
    val matches = instanceRegistry.instances.values
        .asSequence()
        .distinct()
        .map { factory -> factory.beanDefinition }
        .filter { definition -> definition.scopeQualifier == rootScopeQualifier }
        .filter { definition -> definition.qualifier == qualifier }
        .mapNotNull { definition ->
            definition.resolveGenericBean(this, genericType, expectedTypes)
        }
        .toList()
    val signature = genericSignature(genericType, expectedTypes, qualifier)
    val match = when (matches.size) {
        1 -> matches.single()
        0 -> error("Koin 中未找到 $signature 的 Bean")
        else -> error(
            "Koin 中 $signature 匹配到多个 Bean: " +
                matches.map { match -> match.definition.primaryType.displayName() }
                    .sorted()
                    .joinToString(),
        )
    }
    @Suppress("UNCHECKED_CAST")
    return match.instance as A
}

private fun BeanDefinition<*>.resolveGenericBean(
    koin: Koin,
    genericType: KClass<*>,
    expectedTypes: List<KClass<*>>,
): GenericBeanMatch? {
    val registeredTypes = primaryType.resolveGenericTypeArguments(genericType)
    if (registeredTypes != null && registeredTypes != expectedTypes) {
        return null
    }
    if (registeredTypes == null) {
        val exposesGenericType = (sequenceOf(primaryType) + secondaryTypes.asSequence())
            .any { registeredType -> genericType.java.isAssignableFrom(registeredType.java) }
        if (!exposesGenericType) {
            return null
        }
    }
    val instance = koin.get<Any>(primaryType, qualifier)
    val resolvedTypes = registeredTypes
        ?: instance::class.resolveGenericTypeArguments(genericType)
    if (resolvedTypes != expectedTypes) {
        return null
    }
    return GenericBeanMatch(this, instance)
}

private data class GenericBeanMatch(
    val definition: BeanDefinition<*>,
    val instance: Any,
)

private fun genericSignature(
    genericType: KClass<*>,
    typeArguments: List<KClass<*>>,
    qualifier: Qualifier?,
): String {
    val typeName = if (typeArguments.isEmpty()) {
        genericType.displayName()
    } else {
        typeArguments.joinToString(
            prefix = "${genericType.displayName()}<",
            postfix = ">",
            transform = KClass<*>::displayName,
        )
    }
    return qualifier?.let { value -> "$typeName qualifier=$value" } ?: typeName
}

private fun KClass<*>.displayName(): String = qualifiedName ?: java.name
