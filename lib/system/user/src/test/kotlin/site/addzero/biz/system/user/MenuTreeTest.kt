package site.addzero.biz.system.user


import site.addzero.biz.system.user.generated.entity.*
import tools.jackson.module.kotlin.jacksonObjectMapper
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.platformObjectMapper

class MenuTreeTest {
    @Test
    fun `builds menu tree and serializes recursive children`() {
        val root = menu(1, "系统管理")
        val user = menu(2, "用户管理", 1)
        val userQuery = menu(3, "用户查询", 2)
        val role = menu(4, "角色管理", 1)

        val tree = buildMenuTree(listOf(role, userQuery, root, user), "用户查询")

        assertEquals(listOf(1L), tree.map(SystemMenu::id))
        assertEquals(listOf(2L), tree.single().children.map(SystemMenu::id))
        assertEquals(listOf(3L), tree.single().children.single().children.map(SystemMenu::id))
        val mapper = platformObjectMapper()
        val json = mapper.readTree(mapper.writeValueAsString(tree))
        assertEquals(2L, json[0]["children"][0]["id"].asLong())
    }

    @Test
    fun `simple menu ids exclude descendants of disabled ancestors`() {
        val menus = listOf(
            menu(1, "启用根节点", status = 1),
            menu(2, "启用子节点", parentId = 1, status = 1),
            menu(3, "禁用根节点", status = 0),
            menu(4, "表面启用子节点", parentId = 3, status = 1),
        )

        assertEquals(listOf(1L, 2L), enabledMenuIds(menus))
    }

    @Test
    fun `隐藏视图（visible=false）仍进入角色授权树`() {
        // 视图 ≠ 侧栏菜单：详情页 hidden 只是不在侧栏渲染，授权数据源必须照常给出，
        // 否则角色分配弹窗里根本选不到详情页。enabledMenuIds 只看 status，不看 visible。
        val menus = listOf(
            menu(1, "维修管理", status = 1),
            menu(2, "故障上报记录", parentId = 1, status = 1, visible = false),
            menu(3, "故障详情", parentId = 1, status = 1, visible = false),
        )

        assertEquals(listOf(1L, 2L, 3L), enabledMenuIds(menus))
    }

    @Test
    fun `builds breadcrumb and rejects missing menu`() {
        val menus = listOf(menu(1, "系统管理"), menu(2, "用户管理", 1))

        assertEquals(listOf(1L, 2L), buildMenuBreadcrumb(menus, 2).map(SystemMenu::id))
        assertThrows(ValidationException::class.java) {
            buildMenuBreadcrumb(menus, 99)
        }
        assertFalse(buildMenuTree(menus).single().children.isEmpty())
    }

    @Test
    fun `parent change rejects self and own descendants`() {
        val menus = listOf(
            menu(1, "系统管理"),
            menu(2, "用户管理", 1),
            menu(3, "用户查询", 2),
            menu(4, "角色管理", 1),
        )
        // 挂到自己名下直接拒绝。
        assertThrows(ValidationException::class.java) { validateMenuParentChange(menus, 2, 2) }
        // 挂到自己的后代名下会成环，同样拒绝。
        assertThrows(ValidationException::class.java) { validateMenuParentChange(menus, 1, 3) }
        // 挂到兄弟或顶级是合法的。
        validateMenuParentChange(menus, 2, 4)
        validateMenuParentChange(menus, 2, null)
        validateMenuParentChange(menus, 2, 0)
        // 不存在的节点不能当上级。
        assertThrows(ValidationException::class.java) { validateMenuParentChange(menus, 2, 99) }
    }
}

private fun menu(
    id: Long,
    name: String,
    parentId: Long? = null,
    status: Int = 1,
    visible: Boolean = true,
): SystemMenu = SystemMenu {
    this.id = id
    this.name = name
    type = 2
    sort = id.toInt()
    this.status = status
    this.visible = visible
    parent = parentId?.let { value -> SystemMenu { this.id = value } }
}
