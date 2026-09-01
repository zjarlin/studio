package site.addzero.platform.crud

import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ne
import site.addzero.platform.core.ValidationException
import kotlin.reflect.KClass

/**
 * 按 Jimmer `@Key` 分组校验低代码实体的唯一性。
 */
internal class JimmerKeyUniqueValidator<E : Any>(
    private val entityClass: KClass<E>,
    private val sqlClient: KSqlClient,
) {
    private val immutableType = ImmutableType.get(entityClass.java)

    fun validate(entity: E) {
        val currentId = entity.loadedValue(immutableType.idProp)
        val messages = entity.loadedKeyGroups(immutableType)
            .filter { keyGroup -> keyGroup.existsExcluding(currentId) }
            .map { keyGroup -> keyGroup.duplicateMessage(entityClass) }
        if (messages.isNotEmpty()) {
            throw ValidationException(messages.joinToString("；"))
        }
    }

    private fun LoadedKeyGroup.existsExcluding(currentId: Any?): Boolean =
        sqlClient.createQuery(entityClass) {
            values.forEach { (property, value) ->
                where(table.get<Any>(property.name) eq value)
            }
            currentId?.let { id -> where(table.get<Any>(immutableType.idProp.name) ne id) }
            select(table)
        }.limit(1).execute().isNotEmpty()
}

internal data class LoadedKeyGroup(
    val name: String,
    val values: Map<ImmutableProp, Any>,
)

internal fun Any.loadedKeyGroups(immutableType: ImmutableType): List<LoadedKeyGroup> =
    immutableType.keyMatcher.toMap().mapNotNull { (name, properties) ->
        if (properties.any { property -> !ImmutableObjects.isLoaded(this, property) }) {
            return@mapNotNull null
        }
        val values = properties.associateWith { property -> ImmutableObjects.get(this, property) }
        if (values.values.any { value -> value == null || value is CharSequence && value.isBlank() }) {
            return@mapNotNull null
        }
        LoadedKeyGroup(name, values)
    }

private fun Any.loadedValue(property: ImmutableProp): Any? =
    if (ImmutableObjects.isLoaded(this, property)) ImmutableObjects.get(this, property) else null

private fun LoadedKeyGroup.duplicateMessage(entityClass: KClass<*>): String {
    val valuesText = values.entries.joinToString("，") { (property, value) ->
        "${property.name}=【$value】"
    }
    return "${entityClass.simpleName} 的唯一键 $name 已存在：$valuesText"
}
