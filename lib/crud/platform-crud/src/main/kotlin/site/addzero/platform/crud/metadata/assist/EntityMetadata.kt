package site.addzero.platform.crud.metadata.assist

import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel

internal fun Int.toPropertyNumber(property: ImmutableProp): Any = when (property.returnClass) {
    java.lang.Long.TYPE, Long::class.javaObjectType -> toLong()
    java.lang.Short.TYPE, Short::class.javaObjectType -> toShort()
    java.lang.Byte.TYPE, Byte::class.javaObjectType -> toByte()
    else -> this
}

internal fun ImmutableProp.supportsTenantScope(): Boolean =
    !isTransient && !isFormula && !isView && !isAssociation(TargetLevel.ENTITY)

internal fun ImmutableType.resolvePropertyOrIdAlias(name: String): ImmutableProp =
    props[name] ?: associationForIdAlias(name)
    ?: throw IllegalArgumentException("实体字段不存在: ${javaClass.name}.$name")

internal fun ImmutableType.associationForIdAlias(alias: String): ImmutableProp? =
    props.values.firstOrNull { property ->
        property.isAssociation(TargetLevel.ENTITY) && property.idAlias() == alias
    }

internal fun ImmutableProp.idValue(id: Long): Any = if (isReference(TargetLevel.ENTITY)) {
    checkNotNull(ImmutableObjects.makeIdOnly<Any>(targetType, id))
} else {
    id
}

internal fun ImmutableType.writeContextProperty(name: String): ImmutableProp? =
    props["${name}Id"] ?: props[name]

internal fun Any.loadedNumber(prop: ImmutableProp?): Long? =
    loadedValue(prop)?.let { value -> (value as? Number)?.toLong() }

internal fun Any.loadedAssociationId(prop: ImmutableProp): Long? {
    val value = loadedValue(prop) ?: return null
    if (!prop.isAssociation(TargetLevel.ENTITY)) {
        return (value as? Number)?.toLong()
    }
    return (value.loadedValue(prop.targetType.idProp) as? Number)?.toLong()
}

internal fun Any.loadedValue(prop: ImmutableProp?): Any? {
    if (prop == null || !ImmutableObjects.isLoaded(this, prop)) {
        return null
    }
    return ImmutableObjects.get(this, prop)
}

internal fun compareNullableNumbers(left: Long?, right: Long?): Int = when {
    left == null && right == null -> 0
    left == null -> 1
    right == null -> -1
    else -> left.compareTo(right)
}

private fun ImmutableProp.idAlias(): String = if (isReference(TargetLevel.ENTITY)) {
    "${name}Id"
} else {
    when {
        name.endsWith("ies") -> name.dropLast(3) + "yIds"
        name.endsWith("s") -> name.dropLast(1) + "Ids"
        else -> name + "Ids"
    }
}
