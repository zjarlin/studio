package site.addzero.biz.system


import site.addzero.biz.system.post.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.biz.system.post.generated.entity.Post
import site.addzero.biz.system.post.toPostExportRow
import site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption

class PostExcelExportImplTest {
    @Test
    fun `projects runtime status label by metadata field name`() {
        val post = Post {
            code = "DEV"
            name = "设备岗"
            sort = 10
            status = 1
        }
        val row = post.toPostExportRow(
            mapOf("1" to CrudExcelDictionaryOption("1", "开启")),
        )

        assertEquals(
            mapOf("code" to "DEV", "name" to "设备岗", "sort" to 10, "status" to "开启"),
            row,
        )
    }
}
