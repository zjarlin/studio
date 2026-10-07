package site.addzero.platform.crud.entity.model

import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.TargetLevel
import org.babyfish.jimmer.sql.kt.ast.expression.KPropExpression
import org.babyfish.jimmer.sql.kt.ast.table.KNonNullTable

internal data class ResolvedQueryProperty(
    val valueProp: ImmutableProp,
    val associationProp: ImmutableProp? = null,
    val referenceProp: ImmutableProp? = null,
) {
    val isCollectionAssociation: Boolean
        get() = associationProp?.isReference(TargetLevel.ENTITY) == false

    fun <T : Any> expression(table: KNonNullTable<*>): KPropExpression<T> =
        referenceProp?.let { property -> table.outerJoin<Any>(property).get<T>(valueProp) }
            ?: associationProp?.takeIf { property -> property.isReference(TargetLevel.ENTITY) }
            ?.let { property -> table.getAssociatedId<T>(property) }
            ?: table.get(valueProp)
}
