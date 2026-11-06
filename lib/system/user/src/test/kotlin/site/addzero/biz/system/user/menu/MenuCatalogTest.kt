package site.addzero.biz.system.user.menu

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class MenuCatalogTest {
    @Test
    fun `默认值升级时保留名称显隐和排序的人工覆盖`() {
        val old = mapOf("name" to "设备", "visible" to "true", "sort" to "1", "icon" to "old")
        val edited = old + mapOf("name" to "生产设备", "visible" to "false", "sort" to "5")
        val overrides = captureOverrides(emptyMap(), old, edited)
        val next = old + mapOf("name" to "产品与设备", "icon" to "new")
        assertEquals("生产设备", (next + overrides)["name"])
        assertEquals("false", (next + overrides)["visible"])
        assertEquals("5", (next + overrides)["sort"])
        assertEquals("new", (next + overrides)["icon"])
        assertEquals(overrides, captureOverrides(overrides, next + overrides, next + overrides))
    }

    @Test
    fun `人工覆盖与新默认值恰好相等也不丢失覆盖意图`() {
        val overrides = mapOf("name" to "人工名称")
        val applied = mapOf("name" to "人工名称", "sort" to "1")
        assertEquals(overrides, captureOverrides(overrides, applied, applied))
    }

    @Test
    fun `拒绝未安装包的声明及重复稳定标识`() {
        val page = declaration()
        assertThrows(IllegalArgumentException::class.java) {
            validateCatalog(MenuCatalog(1, "host", emptyList(), listOf(page)))
        }
        assertThrows(IllegalArgumentException::class.java) {
            validateCatalog(MenuCatalog(1, "host", listOf("@example/items"), listOf(page, page)))
        }
    }

    @Test
    fun `拒绝循环或缺失的菜单父目录`() {
        val page = declaration().copy(parentMetaId = "absent", path = "items")
        assertThrows(IllegalArgumentException::class.java) {
            validateCatalog(MenuCatalog(1, "host", listOf("@example/items"), listOf(page)))
        }
    }

    @Test
    fun `稳定标识确定且保持 JavaScript 整数精度`() {
        val id = stableMenuId("host:@example/items:items")
        assertEquals(id, stableMenuId("host:@example/items:items"))
        check(id < 0 && id > -9007199254740991L)
    }
}

internal fun declaration() = MenuDeclaration(
    metaId = "@example/items:items", packageName = "@example/items", name = "设备",
    component = "items/index", path = "/items", parentMetaId = null, icon = "", sort = 1,
    type = 2, visible = true, status = 1, keepAlive = true, alwaysShow = true, permission = "",
)
