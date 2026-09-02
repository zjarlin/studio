package site.addzero.biz.system.area

import site.addzero.biz.system.area.controller.buildAreaBreadcrumb
import site.addzero.biz.system.area.controller.buildAreaTree


import site.addzero.biz.system.area.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class AreaTreeTest {
    @Test
    fun `builds tree and keeps ancestors for keyword matches`() {
        val areas = listOf(
            area(0, null, "全球"),
            area(1, 0, "中国"),
            area(11, 1, "北京市"),
            area(1101, 11, "东城区"),
            area(2, 0, "蒙古"),
        )

        val tree = buildAreaTree(areas)
        val filtered = buildAreaTree(areas, "东城")

        assertEquals(listOf(0L, 1L, 2L), tree.map(Area::id))
        assertEquals(listOf(1L, 2L), tree.first().children.map(Area::id))
        assertFalse(tree.first().leafFlag)
        assertEquals(listOf(0L, 1L), filtered.map(Area::id))
        assertEquals(1101L, filtered.first().children.single().children.single().children.single().id)
        assertTrue(filtered.first().children.single().children.single().children.single().leafFlag)
    }

    @Test
    fun `builds breadcrumb from root to selected node`() {
        val areas = listOf(
            area(0, null, "全球"),
            area(1, 0, "中国"),
            area(11, 1, "北京市"),
        )

        val breadcrumb = buildAreaBreadcrumb(areas, 11)

        assertEquals(listOf(0L, 1L, 11L), breadcrumb.map(Area::id))
        assertEquals("全球 / 中国 / 北京市", breadcrumb.joinToString(" / ") { area -> area.name.orEmpty() })
    }
}

private fun area(id: Long, parentId: Long?, name: String): Area = Area {
    this.id = id
    this.name = name
    type = 1
    parent = parentId?.let { value -> Area { this.id = value } }
}
