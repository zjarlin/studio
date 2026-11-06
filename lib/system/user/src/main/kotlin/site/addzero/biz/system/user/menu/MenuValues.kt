package site.addzero.biz.system.user.menu

import site.addzero.biz.system.user.generated.entity.*
import java.security.MessageDigest

internal fun stableMenuId(identity: String): Long {
    val bytes = MessageDigest.getInstance("SHA-256").digest(identity.toByteArray(Charsets.UTF_8))
    val hex = bytes.take(6).joinToString("") { "%02x".format(it) }
    return -(hex.toLong(16) + 1)
}

internal fun MenuDeclaration.values(parentId: Long): Map<String, String> = linkedMapOf(
    "componentName" to componentName,
    "name" to name, "component" to component, "path" to path,
    "parentId" to parentId.toString(), "icon" to icon, "sort" to sort.toString(),
    "type" to type.toString(), "visible" to visible.toString(), "status" to status.toString(),
    "keepAlive" to keepAlive.toString(), "alwaysShow" to alwaysShow.toString(), "permission" to permission,
)

internal fun SystemMenu.values(): Map<String, String> = linkedMapOf(
    "componentName" to componentName.orEmpty(),
    "name" to name, "component" to component.orEmpty(), "path" to path.orEmpty(),
    "parentId" to (parent?.id ?: 0L).toString(), "icon" to icon.orEmpty(), "sort" to sort.toString(),
    "type" to type.toString(), "visible" to (visible ?: true).toString(), "status" to status.toString(),
    "keepAlive" to (keepAlive ?: true).toString(), "alwaysShow" to (alwaysShow ?: true).toString(), "permission" to permission.orEmpty(),
)

internal fun menuDraft(menuId: Long, values: Map<String, String>): SystemMenu = SystemMenu {
    id = menuId
    name = values.getValue("name")
    component = values.getValue("component")
    componentName = values.getValue("componentName")
    path = values.getValue("path")
    parent = values.getValue("parentId").toLong().takeIf { it != 0L }?.let { parentId ->
        SystemMenu { id = parentId }
    }
    icon = values.getValue("icon")
    sort = values.getValue("sort").toInt()
    type = values.getValue("type").toInt()
    visible = values.getValue("visible").toBooleanStrict()
    status = values.getValue("status").toInt()
    keepAlive = values.getValue("keepAlive").toBooleanStrict()
    alwaysShow = values.getValue("alwaysShow").toBooleanStrict()
    permission = values.getValue("permission")
}
