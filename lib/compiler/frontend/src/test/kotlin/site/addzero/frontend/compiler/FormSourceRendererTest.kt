package site.addzero.frontend.compiler

import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelKind
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeRoute
import site.addzero.platform.lowcode.generator.LsiLowcodeTree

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
        assertTrue(source.contains("<el-row class=\"!mx-0\" :gutter=\"16\">"))
    }

    @Test
    fun `树模型的上级字段生成可搜索树选择器`() {
        val source = renderForm(
            model = model().copy(
                routeConfig = LsiLowcodeRoute(
                    className = "Catalog",
                    description = "目录。",
                    path = "/catalog",
                    enabledOperations = setOf("CREATE"),
                    tree = LsiLowcodeTree("parentId", "children", "name", "sort"),
                    properties = emptyList(),
                ),
            ),
            fields = listOf(
                LowcodeFieldMeta(
                    id = 2,
                    modelId = 1,
                    orderNo = 1,
                    fieldCode = "parentId",
                    label = "上级目录",
                    kotlinType = "Long?",
                    dbColumn = "parent_id",
                    required = false,
                    listVisible = false,
                    formVisible = true,
                    formControl = "tree-select",
                    dictCode = null,
                    defaultValue = null,
                    remark = null,
                ),
            ),
            routePath = "/catalog",
            operations = setOf("CREATE"),
            tree = LsiLowcodeTree("parentId", "children", "name", "sort"),
        )

        assertTrue(source.contains("<el-tree-select"))
        assertTrue(source.contains("filterable"))
        assertTrue(source.contains("loadParentTree()"))
        assertTrue(source.contains("CatalogApi.getCatalogTree()"))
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
