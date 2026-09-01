package site.addzero.biz.system

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.toCrudExcelSpec

class PostLowcodeGenerationTest {
    @Test
    fun `generates post excel contract from lowcode annotation and kdoc`() {
        val contract = runtimeModelContract("post")
        val excel = checkNotNull(contract.excel)
        val spec = excel.toCrudExcelSpec()

        assertTrue(excel.importEnabled)
        assertTrue(excel.exportEnabled)
        assertTrue(excel.customExport)
        assertEquals("post.xls", excel.fileName)
        assertEquals("Post导入模板.xls", excel.templateFileName)
        assertEquals("data", excel.sheetName)
        assertEquals(listOf("code", "name", "sort", "remark", "status"), excel.importColumns.map { it.name })
        assertEquals(listOf("code", "name", "sort", "status"), excel.exportColumns.map { it.name })
        assertEquals(
            listOf("编码", "名称", "顺序", "备注", "状态（0: 关闭, 1: 开启）"),
            spec.importColumns.map { it.title },
        )
        assertEquals(
            listOf("编码", "名称", "顺序", "状态（0: 关闭, 1: 开启）"),
            spec.exportColumns.map { it.title },
        )
        assertEquals("common_status", spec.importColumns.single { column -> column.propertyName == "status" }.dictionaryCode)
    }
}
