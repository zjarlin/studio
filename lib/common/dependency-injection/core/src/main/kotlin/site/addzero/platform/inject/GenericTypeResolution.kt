package site.addzero.platform.inject

import java.lang.reflect.GenericArrayType
import java.lang.reflect.ParameterizedType
import java.lang.reflect.Type
import java.lang.reflect.TypeVariable
import java.lang.reflect.WildcardType
import kotlin.reflect.KClass

/** 解析当前类型实现 [genericType] 时使用的顶层泛型实参擦除类型。 */
fun KClass<*>.resolveGenericTypeArguments(genericType: KClass<*>): List<KClass<*>>? {
    return java.resolveGenericTypeArguments(genericType.java, emptyMap())
        ?.map(Class<*>::kotlin)
}

/** 与 [resolveGenericTypeArguments] 相同，但无法解析时直接报告具体类型。 */
fun KClass<*>.requireGenericTypeArguments(genericType: KClass<*>): List<KClass<*>> {
    return requireNotNull(resolveGenericTypeArguments(genericType)) {
        val sourceName = qualifiedName ?: java.name
        val genericName = genericType.qualifiedName ?: genericType.java.name
        "$sourceName 无法从 $genericName 泛型继承链解析类型实参"
    }
}

private fun Type.resolveGenericTypeArguments(
    genericType: Class<*>,
    inheritedTypes: Map<TypeVariable<*>, Type>,
): List<Class<*>>? {
    val currentClass = rawClass(inheritedTypes) ?: return null
    val resolvedTypes = inheritedTypes + declaredTypeArguments(currentClass, inheritedTypes)
    if (currentClass == genericType) {
        return genericType.typeParameters.map { parameter ->
            resolvedTypes[parameter]?.rawClass(resolvedTypes) ?: return null
        }
    }

    val parentTypes = listOfNotNull(currentClass.genericSuperclass) + currentClass.genericInterfaces
    return parentTypes.firstNotNullOfOrNull { parentType ->
        parentType.resolveGenericTypeArguments(genericType, resolvedTypes)
    }
}

private fun Type.declaredTypeArguments(
    rawClass: Class<*>,
    inheritedTypes: Map<TypeVariable<*>, Type>,
): Map<TypeVariable<*>, Type> {
    if (this !is ParameterizedType) {
        return emptyMap()
    }
    return rawClass.typeParameters
        .zip(actualTypeArguments)
        .associate { (parameter, argument) -> parameter to argument.resolve(inheritedTypes) }
}

private fun Type.resolve(resolvedTypes: Map<TypeVariable<*>, Type>): Type {
    if (this !is TypeVariable<*>) {
        return this
    }
    val resolved = resolvedTypes[this] ?: return this
    return if (resolved == this) this else resolved.resolve(resolvedTypes)
}

private fun Type.rawClass(resolvedTypes: Map<TypeVariable<*>, Type>): Class<*>? = when (this) {
    is Class<*> -> this
    is ParameterizedType -> rawType as? Class<*>
    is TypeVariable<*> -> resolvedTypes[this]
        ?.takeUnless { resolved -> resolved == this }
        ?.rawClass(resolvedTypes)
    is WildcardType -> upperBounds.firstOrNull()?.rawClass(resolvedTypes)
    is GenericArrayType -> genericComponentType.rawClass(resolvedTypes)
        ?.let { componentType -> java.lang.reflect.Array.newInstance(componentType, 0).javaClass }
    else -> null
}
