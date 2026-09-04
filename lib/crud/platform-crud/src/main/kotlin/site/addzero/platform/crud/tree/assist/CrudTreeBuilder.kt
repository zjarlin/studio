package site.addzero.platform.crud.tree.assist

import org.babyfish.jimmer.DraftObjects
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.runtime.Internal
import site.addzero.platform.crud.metadata.assist.compareNullableNumbers
import site.addzero.platform.crud.metadata.assist.loadedAssociationId
import site.addzero.platform.crud.metadata.assist.loadedNumber
import site.addzero.platform.crud.metadata.assist.loadedValue
import site.addzero.platform.crud.metadata.assist.resolvePropertyOrIdAlias
import site.addzero.platform.crud.tree.model.CrudTreeSpec
import kotlin.reflect.KClass

fun <E : Any> buildCrudTree(
    rows: List<E>,
    entityClass: KClass<E>,
    spec: CrudTreeSpec,
    keyword: String? = null,
): List<E> {
    val immutableType = ImmutableType.get(entityClass.java)
    val idProp = immutableType.idProp
    val parentProp = immutableType.resolvePropertyOrIdAlias(spec.parentIdProperty)
    val childrenProp = immutableType.props.getValue(spec.childrenProperty)
    val keywordProp = immutableType.props.getValue(spec.keywordProperty)
    val sortProp = spec.sortProperty?.let(immutableType.props::get)
    val leafFlagProp = immutableType.props["leafFlag"]
    val breadcrumbsProp = immutableType.props["breadcrumbs"]
    val breadcrumbIdsProp = immutableType.props["breadcrumbIds"]
    val normalizedKeyword = keyword?.trim()?.takeIf(String::isNotEmpty)
    val sortedRows = rows.sortedWith { left, right ->
        val sortCompare = compareNullableNumbers(left.loadedNumber(sortProp), right.loadedNumber(sortProp))
        if (sortCompare != 0) {
            sortCompare
        } else {
            compareNullableNumbers(left.loadedNumber(idProp), right.loadedNumber(idProp))
        }
    }
    val ids = sortedRows.mapNotNullTo(hashSetOf()) { row -> row.loadedNumber(idProp) }
    val childrenByParentId = sortedRows.groupBy { row -> row.loadedAssociationId(parentProp) }

    fun buildNode(row: E, ancestorIds: List<Long>, ancestorNames: List<String>): E? {
        val id = row.loadedNumber(idProp) ?: return null
        if (id in ancestorIds) {
            return null
        }
        val ownText = row.loadedValue(keywordProp)?.toString().orEmpty()
        val currentIds = ancestorIds + id
        val currentNames = ancestorNames + ownText.takeIf(String::isNotBlank).orEmpty()
        val children = childrenByParentId[id].orEmpty().mapNotNull { child ->
            buildNode(child, currentIds, currentNames)
        }
        val matches = normalizedKeyword == null || ownText.contains(normalizedKeyword, ignoreCase = true)
        if (!matches && children.isEmpty()) {
            return null
        }
        @Suppress("UNCHECKED_CAST")
        return Internal.produce(immutableType, row) { draft ->
            DraftObjects.set(draft, childrenProp, children)
            DraftObjects.show(draft, childrenProp)
            leafFlagProp?.let { property -> DraftObjects.show(draft, property) }
            breadcrumbsProp?.let { property ->
                DraftObjects.set(draft, property, currentNames.filter(String::isNotBlank).joinToString(">"))
                DraftObjects.show(draft, property)
            }
            breadcrumbIdsProp?.let { property ->
                DraftObjects.set(draft, property, currentIds)
                DraftObjects.show(draft, property)
            }
        } as E
    }

    return sortedRows
        .filter { row ->
            val parentId = row.loadedAssociationId(parentProp)
            parentId == null || parentId == ROOT_TREE_NODE_ID || parentId !in ids
        }
        .mapNotNull { row -> buildNode(row, emptyList(), emptyList()) }
}

private const val ROOT_TREE_NODE_ID = 0L
