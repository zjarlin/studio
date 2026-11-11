package site.addzero.biz.system.user

import org.babyfish.jimmer.DraftObjects
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.runtime.Internal
import site.addzero.biz.system.user.generated.constants.UserConstants.ENABLED_STATUS
import site.addzero.biz.system.user.generated.entity.SystemMenu
import site.addzero.platform.core.ValidationException

internal fun buildMenuTree(
    menus: List<SystemMenu>,
    keyword: String? = null,
): List<SystemMenu> {
    val ids = menus.mapTo(hashSetOf(), SystemMenu::id)
    val childrenByParentId = menus.groupBy { menu -> menu.parent?.id }
    fun buildNode(menu: SystemMenu): SystemMenu? {
        val children = childrenByParentId[menu.id].orEmpty().mapNotNull(::buildNode)
        val matches = keyword == null || menu.name.contains(keyword, ignoreCase = true)
        if (!matches && children.isEmpty()) {
            return null
        }
        return menu.withChildren(children)
    }
    return menus
        .filter { menu ->
            val parentId = menu.parent?.id
            parentId == null || parentId == 0L || parentId !in ids
        }
        .mapNotNull(::buildNode)
}

internal fun buildMenuBreadcrumb(menus: List<SystemMenu>, nodeId: Long): List<SystemMenu> {
    val byId = menus.associateBy(SystemMenu::id)
    val result = mutableListOf<SystemMenu>()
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

/**
 * 校验把 nodeId 挂到 parentId 下不会成环：parentId 不能是自己，也不能是自己的后代。
 * 表单保存上级与 change-parent 共用这一份规则，避免只有一条链路拦住环。
 */
internal fun validateMenuParentChange(menus: List<SystemMenu>, nodeId: Long, parentId: Long?) {
    val byId = menus.associateBy(SystemMenu::id)
    if (nodeId !in byId) {
        throw ValidationException("树节点不存在: $nodeId")
    }
    if (parentId == null || parentId == 0L) {
        return
    }
    if (nodeId == parentId) {
        throw ValidationException("不能设置自己为父节点")
    }
    var current = byId[parentId] ?: throw ValidationException("树节点不存在: $parentId")
    val visited = hashSetOf<Long>()
    while (visited.add(current.id)) {
        if (current.id == nodeId) {
            throw ValidationException("不能设置自己的子节点为父节点")
        }
        current = current.parent?.id?.let(byId::get) ?: break
    }
}

internal fun enabledMenuIds(menus: List<SystemMenu>): List<Long> {
    val byId = menus.associateBy(SystemMenu::id)
    return menus.asSequence()
        .filter { menu -> menu.hasEnabledAncestors(byId) }
        .map(SystemMenu::id)
        .toList()
}

internal fun buildAuthorizedMenuTree(
    allRouteMenus: List<SystemMenu>,
    allowedIds: Set<Long>,
    enabledIds: Set<Long> = enabledMenuIds(allRouteMenus).toSet(),
): List<SystemMenu> = buildMenuTree(
    allRouteMenus.filter { menu -> menu.id in enabledIds && menu.id in allowedIds },
)

private fun SystemMenu.hasEnabledAncestors(byId: Map<Long, SystemMenu>): Boolean {
    val visited = hashSetOf<Long>()
    var current: SystemMenu? = this
    while (current != null && visited.add(current.id)) {
        if (current.status != ENABLED_STATUS) {
            return false
        }
        current = current.parent?.id?.takeIf { id -> id != 0L }?.let(byId::get)
    }
    return current == null
}

@Suppress("UNCHECKED_CAST")
private fun SystemMenu.withChildren(children: List<SystemMenu>): SystemMenu {
    val childrenProperty = MENU_TYPE.props.getValue("children")
    return Internal.produce(MENU_TYPE, this) { draft ->
        DraftObjects.set(draft, childrenProperty, children)
        DraftObjects.show(draft, childrenProperty)
    } as SystemMenu
}

private val MENU_TYPE = ImmutableType.get(SystemMenu::class.java)
