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
    fun `接受按钮与递归嵌套的虚拟目录`() {
        // 运维中心 → 巡检管理（目录套目录）→ 巡检路线（页面）→ 新增（按钮）
        val root = directory("@example/items:directory:/yun-wei", "运维中心", "/yun-wei", null)
        val nested = directory("@example/items:directory:/yun-wei/xun-jian", "巡检管理", "xun-jian", root.metaId)
        val route = declaration().copy(parentMetaId = nested.metaId, path = "xun-jian-lu-xian")
        val button = MenuDeclaration(
            metaId = "${route.metaId}#btn-xin-zeng", packageName = "@example/items", name = "新增",
            component = "", path = "", parentMetaId = route.metaId, icon = "", sort = 1,
            type = 3, visible = true, status = 1, keepAlive = true, alwaysShow = true,
            permission = "inspection:route:add",
        )
        validateCatalog(MenuCatalog(1, "host", listOf("@example/items"), listOf(root, nested, route, button)))
    }

    @Test
    fun `按钮必须有父级、不许声明路径与组件`() {
        val route = declaration()
        val orphan = MenuDeclaration(
            metaId = "${route.metaId}#btn", packageName = "@example/items", name = "新增",
            component = "", path = "", parentMetaId = null, icon = "", sort = 1,
            type = 3, visible = true, status = 1, keepAlive = true, alwaysShow = true, permission = "",
        )
        assertThrows(IllegalArgumentException::class.java) {
            validateCatalog(MenuCatalog(1, "host", listOf("@example/items"), listOf(route, orphan)))
        }
        val withPath = orphan.copy(parentMetaId = route.metaId, path = "/x")
        assertThrows(IllegalArgumentException::class.java) {
            validateCatalog(MenuCatalog(1, "host", listOf("@example/items"), listOf(route, withPath)))
        }
    }

    @Test
    fun `拒绝父级成环`() {
        val a = directory("@example/items:directory:/a", "甲", "/a", "@example/items:directory:/b")
        val b = directory("@example/items:directory:/b", "乙", "/b", "@example/items:directory:/a")
        assertThrows(IllegalArgumentException::class.java) {
            validateCatalog(MenuCatalog(1, "host", listOf("@example/items"), listOf(a, b)))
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

internal fun directory(metaId: String, name: String, path: String, parentMetaId: String?) = MenuDeclaration(
    metaId = metaId, packageName = "", name = name, component = "", path = path,
    parentMetaId = parentMetaId, icon = "", sort = 0, type = 1, visible = true, status = 1,
    keepAlive = true, alwaysShow = true, permission = "",
)
