package site.addzero.frontend.compiler

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.generator.LowcodeModelKind
import site.addzero.platform.lowcode.generator.LowcodeModelMeta

class FormSourceRendererTest {
    @Test
    fun `生成表单禁止遮罩关闭并固定滚动区域`() {
        val source = renderForm(
            model = model(),
            fields = emptyList(),
            routePath = "/catalog",
            operations = setOf("CREATE"),
        )

        assertTrue(source.contains(":close-on-click-modal=\"false\""))
        assertTrue(source.contains("max-height=\"60vh\""))
        assertTrue(source.contains("    scroll"))
        assertTrue(source.contains("width=\"min(760px, calc(100vw - 32px))\""))
    }

    private fun model() = LowcodeModelMeta(
        id = 1,
        modelCode = "catalog",
        name = "目录",
        packageName = "example.catalog",
        className = "Catalog",
        tableName = "catalog",
        kind = LowcodeModelKind.ENTITY,
        status = 1,
        version = 1,
        fields = emptyList(),
        queries = emptyList(),
        relations = emptyList(),
    )
}
