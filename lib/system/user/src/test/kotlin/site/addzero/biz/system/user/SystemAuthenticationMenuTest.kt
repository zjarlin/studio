package site.addzero.biz.system.user


import site.addzero.biz.system.user.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class SystemAuthenticationMenuTest {
    @Test
    fun `excludes disabled menu descendants and keeps authorized hierarchy`() {
        val menus = listOf(
            menu(id = 1, parentId = 0, status = 1, sort = 1),
            menu(id = 2, parentId = 1, status = 1, sort = 1),
            menu(id = 3, parentId = 0, status = 0, sort = 2),
            menu(id = 4, parentId = 3, status = 1, sort = 1),
        )

        val result = buildAuthorizedMenuTree(menus, allowedIds = setOf(1, 2, 3, 4))

        assertEquals(listOf(1L), result.map(SystemMenu::id))
        assertEquals(listOf(2L), result.single().children.map(SystemMenu::id))
    }
}

private fun menu(
    id: Long,
    parentId: Long,
    status: Int,
    sort: Int,
): SystemMenu = SystemMenu {
    this.id = id
    name = "menu-$id"
    type = 1
    this.status = status
    this.sort = sort
    parent = parentId.takeIf { value -> value != 0L }?.let { value ->
        SystemMenu { this.id = value }
    }
}
