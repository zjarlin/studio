package site.addzero.platform.crud.entity.assist

import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel
import org.babyfish.jimmer.sql.ast.LikeMode
import org.babyfish.jimmer.sql.kt.ast.expression.KNonNullExpression
import org.babyfish.jimmer.sql.kt.ast.expression.and
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ge
import org.babyfish.jimmer.sql.kt.ast.expression.gt
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.babyfish.jimmer.sql.kt.ast.expression.isNotNull
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.babyfish.jimmer.sql.kt.ast.expression.le
import org.babyfish.jimmer.sql.kt.ast.expression.lt
import org.babyfish.jimmer.sql.kt.ast.expression.like
import org.babyfish.jimmer.sql.kt.ast.expression.ne
import org.babyfish.jimmer.sql.kt.ast.expression.or
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.ast.expression.valueNotIn
import org.babyfish.jimmer.sql.kt.ast.table.KNonNullTable
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.entity.enums.CrudQueryOperator
import site.addzero.platform.crud.entity.model.CrudQueryField
import site.addzero.platform.crud.entity.model.ResolvedQueryProperty
import site.addzero.platform.crud.metadata.assist.associationForIdAlias

internal fun <E : Any> KNonNullTable<E>.buildCondition(
    immutableType: ImmutableType,
    entity: E,
): KNonNullExpression<Boolean>? {
    val predicates = immutableType.props.values.mapNotNull { prop ->
        if (!prop.supportsEntityCondition() || !ImmutableObjects.isLoaded(entity, prop)) {
            return@mapNotNull null
        }
        val value = ImmutableObjects.get(entity, prop)
        when {
            value == null -> null
            value is String && value.isBlank() -> null
            value is String -> get<String>(prop) ilike value
            else -> get<Any>(prop) eq value
        }
    }
    return and(*predicates.toTypedArray())
}

internal fun <E : Any> KNonNullTable<E>.buildParameterCondition(
    immutableType: ImmutableType,
    conditions: Map<String, List<String>>,
    queryFields: List<CrudQueryField>,
): KNonNullExpression<Boolean>? {
    val predicates = queryFields.filterNot { field -> field.operator == CrudQueryOperator.KEYWORD }.mapNotNull { field ->
        if (field.required && !conditions.hasValue(field)) {
            throw ValidationException("请求参数 ${field.parameterName} 不能为空")
        }
        // 没有传值的条件不参与查询，也不解析属性：元数据里残留的瞬态/已下线字段
        // 不该让每一次列表请求都报错。传了值仍必须显式报错（见 AssociationIdQueryTest），
        // 否则过滤条件会被静默丢弃、分页返回全表。
        if (!conditions.hasValue(field)) {
            return@mapNotNull null
        }
        val resolved = immutableType.resolveQueryProperty(field.propertyName)
        val prop = resolved.valueProp
        if (resolved.isCollectionAssociation) {
            return@mapNotNull resolved.collectionAssociationPredicate(
                table = this,
                operator = field.operator,
                values = conditions.values(field.parameterName),
            )
        }
        when (field.operator) {
            CrudQueryOperator.EQ -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Any>(this) eq value.convertTo(prop) }
            CrudQueryOperator.NE -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Any>(this) ne value.convertTo(prop) }
            CrudQueryOperator.GT -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Comparable<Any>>(this) gt value.convertComparable(prop) }
            CrudQueryOperator.GE -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Comparable<Any>>(this) ge value.convertComparable(prop) }
            CrudQueryOperator.LT -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Comparable<Any>>(this) lt value.convertComparable(prop) }
            CrudQueryOperator.LE -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<Comparable<Any>>(this) le value.convertComparable(prop) }
            CrudQueryOperator.IS_NULL -> conditions.values(field.parameterName).firstOrNull()
                ?.let { resolved.expression<Any>(this).isNull() }
            CrudQueryOperator.IS_NOT_NULL -> conditions.values(field.parameterName).firstOrNull()
                ?.let { resolved.expression<Any>(this).isNotNull() }
            CrudQueryOperator.LIKE -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<String>(this).ilike(value, LikeMode.ANYWHERE) }
            CrudQueryOperator.STARTS_WITH -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<String>(this).like(value, LikeMode.START) }
            CrudQueryOperator.ENDS_WITH -> conditions.values(field.parameterName).firstOrNull()
                ?.let { value -> resolved.expression<String>(this).like(value, LikeMode.END) }
            CrudQueryOperator.KEYWORD -> null
            CrudQueryOperator.IN -> conditions.values(field.parameterName)
                .takeIf(List<String>::isNotEmpty)
                ?.let { values -> resolved.expression<Any>(this) valueIn values.map { value -> value.convertTo(prop) } }
            CrudQueryOperator.NOT_IN -> conditions.values(field.parameterName)
                .takeIf(List<String>::isNotEmpty)
                ?.let { values -> resolved.expression<Any>(this) valueNotIn values.map { value -> value.convertTo(prop) } }
            CrudQueryOperator.BETWEEN -> buildRangePredicate(
                resolved,
                listOf(
                    conditions.values(field.parameterName).firstOrNull(),
                    field.endParameterName?.let(conditions::values)?.firstOrNull(),
                ),
            )
            CrudQueryOperator.TIME_RANGE -> buildRangePredicate(resolved, conditions.rangeValues(field.parameterName))
            CrudQueryOperator.STATE_SWITCH -> conditions.values(field.parameterName).firstOrNull()?.let { parameterValue ->
                val stateCase = field.stateCases.firstOrNull { candidate -> candidate.parameterValue == parameterValue }
                    ?: throw ValidationException("请求参数 ${field.parameterName} 取值无效")
                buildFixedComparison(resolved, stateCase.operator, stateCase.expression)
            }
        }
    }
    val keywordPredicates = queryFields
        .filter { field -> field.operator == CrudQueryOperator.KEYWORD }
        .groupBy(CrudQueryField::parameterName)
        .mapNotNull { (parameterName, fields) ->
            val value = conditions.values(parameterName).firstOrNull()
            if (value == null) {
                if (fields.any(CrudQueryField::required)) {
                    throw ValidationException("请求参数 $parameterName 不能为空")
                }
                return@mapNotNull null
            }
            val expressions = fields.map { field ->
                val property = immutableType.resolveQueryProperty(field.propertyName)
                if (property.isCollectionAssociation) {
                    property.unsupportedCollectionOperator(CrudQueryOperator.KEYWORD)
                }
                property.expression<String>(this).ilike(value, LikeMode.ANYWHERE)
            }
            or(*expressions.toTypedArray())
        }
    return and(*(predicates + keywordPredicates).toTypedArray())
}

private fun ImmutableProp.supportsEntityCondition(): Boolean =
    !isTransient && !isFormula && !isView && !category.isList && !isAssociation(TargetLevel.ENTITY)

/**
 * 解析查询条件字段。
 *
 * 解析失败必须抛 [ValidationException]：调用方是查询构造，失败时若只抛
 * `IllegalStateException`，Jimmer 会在建表达式时把它包成 500，而更糟的是
 * 部分路径会整条丢掉过滤条件，让分页静默返回全表。
 */
private fun ImmutableType.resolveQueryProperty(name: String): ResolvedQueryProperty {
    associationForIdAlias(name)?.let { association ->
        return ResolvedQueryProperty(association.targetType.idProp, association)
    }
    props[name]?.let { property ->
        if (property.isTransient) {
            throw ValidationException(
                "查询条件 ${name} 指向瞬态属性，无法下推到数据库；请在元数据里改用关联编号（如 categoryIds）",
            )
        }
        return ResolvedQueryProperty(property)
    }
    val parts = name.split('.')
    if (parts.size == 2) {
        val reference = props[parts[0]]?.takeIf { it.isReference(TargetLevel.PERSISTENT) }
        val property = reference?.targetType?.props?.get(parts[1])
        if (property != null && !property.isTransient && !property.category.isList &&
            !property.isAssociation(TargetLevel.ENTITY)) {
            return ResolvedQueryProperty(property, referenceProp = reference)
        }
    }
    throw ValidationException(
        "查询条件字段 ${name} 不存在于 ${javaClass.simpleName}；字段名必须与实体属性或关联编号别名一致",
    )
}

private fun <E : Any> ResolvedQueryProperty.collectionAssociationPredicate(
    table: KNonNullTable<E>,
    operator: CrudQueryOperator,
    values: List<String>,
): KNonNullExpression<Boolean>? {
    val association = checkNotNull(associationProp)
    val convertedValues = values.map { value -> value.convertTo(valueProp) }
    return when (operator) {
        CrudQueryOperator.EQ -> convertedValues.firstOrNull()?.let { value ->
            table.exists<Any>(association) { getId<Any>() eq value }
        }
        CrudQueryOperator.IN -> convertedValues.takeIf(List<Any>::isNotEmpty)?.let { ids ->
            table.exists<Any>(association) { getId<Any>() valueIn ids }
        }
        else -> unsupportedCollectionOperator(operator)
    }
}

private fun ResolvedQueryProperty.unsupportedCollectionOperator(operator: CrudQueryOperator): Nothing {
    val association = checkNotNull(associationProp)
    throw IllegalArgumentException("集合关联编号查询仅支持 EQ 和 IN: ${association.name}, 实际操作符: $operator")
}

private fun Map<String, List<String>>.hasValue(field: CrudQueryField): Boolean = when (field.operator) {
    CrudQueryOperator.EQ,
    CrudQueryOperator.NE,
    CrudQueryOperator.GT,
    CrudQueryOperator.GE,
    CrudQueryOperator.LT,
    CrudQueryOperator.LE,
    CrudQueryOperator.IS_NULL,
    CrudQueryOperator.IS_NOT_NULL,
    CrudQueryOperator.LIKE,
    CrudQueryOperator.STARTS_WITH,
    CrudQueryOperator.ENDS_WITH,
    CrudQueryOperator.KEYWORD,
    CrudQueryOperator.IN,
    CrudQueryOperator.NOT_IN -> values(field.parameterName).isNotEmpty()
    CrudQueryOperator.BETWEEN ->
        values(field.parameterName).isNotEmpty() && field.endParameterName?.let(::values).orEmpty().isNotEmpty()
    CrudQueryOperator.TIME_RANGE -> rangeValues(field.parameterName).any { value -> !value.isNullOrBlank() }
    CrudQueryOperator.STATE_SWITCH -> values(field.parameterName).isNotEmpty()
}

private fun <E : Any> KNonNullTable<E>.buildFixedComparison(
    resolved: ResolvedQueryProperty,
    operator: CrudQueryOperator,
    expression: String,
): KNonNullExpression<Boolean> = when (operator) {
    CrudQueryOperator.EQ -> resolved.expression<Any>(this) eq expression.convertTo(resolved.valueProp)
    CrudQueryOperator.NE -> resolved.expression<Any>(this) ne expression.convertTo(resolved.valueProp)
    CrudQueryOperator.GT -> resolved.expression<Comparable<Any>>(this) gt expression.convertComparable(resolved.valueProp)
    CrudQueryOperator.GE -> resolved.expression<Comparable<Any>>(this) ge expression.convertComparable(resolved.valueProp)
    CrudQueryOperator.LT -> resolved.expression<Comparable<Any>>(this) lt expression.convertComparable(resolved.valueProp)
    CrudQueryOperator.LE -> resolved.expression<Comparable<Any>>(this) le expression.convertComparable(resolved.valueProp)
    CrudQueryOperator.IS_NULL -> resolved.expression<Any>(this).isNull()
    CrudQueryOperator.IS_NOT_NULL -> resolved.expression<Any>(this).isNotNull()
    else -> throw IllegalArgumentException("状态开关不支持比较操作符: $operator")
}

private fun Map<String, List<String>>.values(name: String): List<String> =
    (get(name) ?: get("$name[]"))
        .orEmpty()
        .flatMap { value -> value.split(',') }
        .map(String::trim)
        .filter(String::isNotEmpty)

private fun Map<String, List<String>>.rangeValues(name: String): List<String?> {
    val values = values(name)
    if (values.isNotEmpty()) {
        return values
    }
    return listOf(get("$name[0]")?.firstOrNull(), get("$name[1]")?.firstOrNull())
}

@Suppress("UNCHECKED_CAST")
private fun <E : Any> KNonNullTable<E>.buildRangePredicate(
    resolved: ResolvedQueryProperty,
    rawValues: List<String?>,
): KNonNullExpression<Boolean>? {
    val prop = resolved.valueProp
    val start = rawValues.getOrNull(0)?.trim()?.takeIf(String::isNotEmpty)?.convertTo(prop) as? Comparable<Any>
    val end = rawValues.getOrNull(1)?.trim()?.takeIf(String::isNotEmpty)?.convertTo(prop) as? Comparable<Any>
    val expression = resolved.expression<Comparable<Any>>(this)
    return and(start?.let(expression::ge), end?.let(expression::le))
}
