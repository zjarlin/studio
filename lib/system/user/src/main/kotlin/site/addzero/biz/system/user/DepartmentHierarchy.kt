package site.addzero.biz.system.user

import org.babyfish.jimmer.DraftObjects
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.runtime.Internal
import site.addzero.biz.system.user.generated.entity.SystemDept
import site.addzero.platform.core.ValidationException

internal fun buildDepartmentTree(
    departments: List<SystemDept>,
    keyword: String? = null,
): List<SystemDept> {
    val ids = departments.mapTo(hashSetOf(), SystemDept::id)
    val childrenByParentId = departments.groupBy { department -> department.parent?.id }
    fun buildNode(department: SystemDept): SystemDept? {
        val children = childrenByParentId[department.id].orEmpty().mapNotNull(::buildNode)
        val matches = keyword == null || department.name?.contains(keyword, ignoreCase = true) == true
        if (!matches && children.isEmpty()) {
            return null
        }
        return department.withChildren(children)
    }
    return departments
        .filter { department ->
            val parentId = department.parent?.id
            parentId == null || parentId == 0L || parentId !in ids
        }
        .mapNotNull(::buildNode)
}

internal fun buildDepartmentBreadcrumb(
    departments: List<SystemDept>,
    nodeId: Long,
): List<SystemDept> {
    val byId = departments.associateBy(SystemDept::id)
    val result = mutableListOf<SystemDept>()
    val visited = hashSetOf<Long>()
    var current = byId[nodeId]
    while (current != null && visited.add(current.id)) {
        result += current.withChildren(emptyList())
        current = current.parent?.id?.let(byId::get)
    }
    if (result.isEmpty()) {
        throw ValidationException("树节点不存在: $nodeId")
    }
    return result.asReversed()
}

@Suppress("UNCHECKED_CAST")
private fun SystemDept.withChildren(children: List<SystemDept>): SystemDept {
    val childrenProperty = DEPARTMENT_TYPE.props.getValue("children")
    val leafFlagProperty = DEPARTMENT_TYPE.props.getValue("leafFlag")
    return Internal.produce(DEPARTMENT_TYPE, this) { draft ->
        DraftObjects.set(draft, childrenProperty, children)
        DraftObjects.set(draft, leafFlagProperty, children.isEmpty())
        DraftObjects.show(draft, childrenProperty)
        DraftObjects.show(draft, leafFlagProperty)
    } as SystemDept
}

private val DEPARTMENT_TYPE = ImmutableType.get(SystemDept::class.java)
