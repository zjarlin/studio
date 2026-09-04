package site.addzero.frontend.compiler

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.lowcode.generator.LowcodeEntitySourceMode
import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelKind
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LowcodeQueryConditionMeta
import site.addzero.platform.lowcode.generator.LowcodeQueryLogic
import site.addzero.platform.lowcode.generator.LowcodeQueryMeta
import site.addzero.platform.lowcode.generator.LowcodeQueryOperator
import site.addzero.platform.lowcode.generator.LowcodeQueryValueType
import site.addzero.platform.lowcode.generator.LsiLowcodeEntityConfig
import site.addzero.platform.lowcode.generator.LsiLowcodeProperty
import site.addzero.platform.lowcode.generator.LsiLowcodeRoute
import site.addzero.platform.lowcode.generator.LsiLowcodeTree
import site.addzero.platform.lowcode.generator.LsiLowcodeTreeTable
import java.nio.file.Files
import java.nio.file.Path

class FrontendSourceCompilerTest {
    @TempDir
    lateinit var temporaryDirectory: Path

    @Test
    fun `按字段和查询元数据生成确定性页面`() {
        val first = FrontendSourceCompiler.compile(model())
        val second = FrontendSourceCompiler.compile(model())

        assertEquals(first, second)
        assertEquals(
            listOf("CatalogDetail.vue", "CatalogForm.vue", "README.md", "index.vue"),
            first.files.map { it.fileName }.sorted(),
        )
        val page = first.files.single { it.fileName == "index.vue" }.content
        val form = first.files.single { it.fileName == "CatalogForm.vue" }.content
        val detail = first.files.single { it.fileName == "CatalogDetail.vue" }.content
        assertTrue(first.files.all { file -> file.content.firstOrNull()?.isWhitespace() == false })
        assertTrue(first.files.all { file -> file.content.lineSequence().none { line -> line != line.trimEnd() } })
        assertTrue(page.contains("queryParams.title"))
        assertTrue(page.contains("label=\"By Title\""))
        assertTrue(page.contains("DICT_TYPE.CATALOG_STATUS"))
        assertTrue(page.contains("dateFormatter"))
        assertTrue(page.contains("import * as CatalogApi from '@/api/catalog'"))
        assertTrue(page.contains("Awaited<ReturnType<typeof CatalogApi.getCatalogPage>>['list'][number]"))
        assertTrue(page.contains("@click=\"openDetail(scope.row.id)\">查看</el-button>"))
        assertTrue(form.contains("名称不能为空"))
        assertTrue(form.contains("Parameters<typeof CatalogApi.createCatalog>[0]"))
        assertTrue(detail.contains("detail.value = await CatalogApi.getCatalog(id)"))
        assertTrue(detail.contains("DICT_TYPE.CATALOG_STATUS"))
        assertTrue(detail.contains("formatDate(new Date(detail.createdAt))"))
        assertFalse(first.files.any { it.fileName == "api.ts" })
    }

    @Test
    fun `模型目录存在时整组跳过且不覆盖`() {
        val compilation = FrontendSourceCompiler.compile(model())
        val target = temporaryDirectory.resolve("Catalog")
        Files.createDirectories(target)
        Files.writeString(target.resolve("index.vue"), "handwritten")

        val result = FrontendSourceWorkspace(temporaryDirectory).materialize(listOf(compilation))

        assertEquals(emptyList<String>(), result.createdFiles)
        assertEquals(listOf("Catalog"), result.skippedDirectories)
        assertEquals("handwritten", Files.readString(target.resolve("index.vue")))
        assertFalse(Files.exists(target.resolve("api.ts")))
    }

    @Test
    fun `全新模型目录一次写入全部文件`() {
        val compilation = FrontendSourceCompiler.compile(model())

        val result = FrontendSourceWorkspace(temporaryDirectory).materialize(listOf(compilation))

        assertEquals(
            listOf("Catalog/CatalogDetail.vue", "Catalog/CatalogForm.vue", "Catalog/README.md", "Catalog/index.vue"),
            result.createdFiles,
        )
        assertTrue(result.skippedDirectories.isEmpty())
    }

    @Test
    fun `按配置生成可拖拽的左树右表页面`() {
        val target = model().copy(
            fields = model().fields.filter { field -> field.dictCode == null },
            routeConfig = requireNotNull(model().routeConfig).copy(
                treeTable = LsiLowcodeTreeTable(
                    treeModelCode = "category",
                    queryParameter = "categoryId",
                    queryValueProperty = "rawId",
                    nodeTypeProperty = "nodeType",
                    queryParameterByNodeType = mapOf(
                        "project" to "projectId",
                        "category" to "categoryId",
                    ),
                ),
            ),
        )
        val category = categoryModel()

        val compilation = FrontendSourceCompiler.compile(
            target,
            mapOf(target.modelCode to target, category.modelCode to category),
        )
        val page = compilation.files.single { file -> file.fileName == "index.vue" }.content

        assertTrue(page.contains("class=\"tree-table-layout\""))
        assertTrue(page.contains("CategoryApi.getCategoryTree()"))
        assertTrue(page.contains("CategoryApi.moveCategory({"))
        assertTrue(page.contains("queryParams.categoryId = nodeType !== 'project' ? treeValue : undefined"))
        assertTrue(page.contains("queryParams.projectId = nodeType === 'project' ? treeValue : undefined"))
        assertTrue(page.contains("categoryId: undefined as TreeNode['rawId'] | undefined"))
        assertTrue(page.contains("projectId: undefined as TreeNode['rawId'] | undefined"))
        assertTrue(page.contains("node-key=\"id\" draggable :allow-drag=\"allowTreeDrag\""))
        assertTrue(page.contains("<template #default=\"{ node, data }\">"))
        assertTrue(page.contains("import { DICT_TYPE } from '@/utils/dict'"))
        assertTrue(page.contains("<dict-tag v-if=\"data.nodeType\" :type=\"DICT_TYPE.NODE_TYPE\" :value=\"data.nodeType\" />"))
        assertFalse(page.contains("{{ data.nodeType }}"))
        assertTrue(page.contains("return node.data.nodeType !== 'project'"))
        assertTrue(page.contains("dropType === 'inner' && allowTreeDrag(dropNode)"))
        assertTrue(page.contains("onMounted(() => loadTree(true))"))
    }

    @Test
    fun `简单分类树不生成未使用参数`() {
        val target = model().copy(
            routeConfig = requireNotNull(model().routeConfig).copy(
                treeTable = LsiLowcodeTreeTable(treeModelCode = "category", queryParameter = "categoryId"),
            ),
        )

        val page = FrontendSourceCompiler.compile(
            target,
            mapOf(target.modelCode to target, "category" to categoryModel()),
        ).files.single { file -> file.fileName == "index.vue" }.content

        assertTrue(page.contains("<template #default=\"{ node }\">"))
        assertTrue(page.contains("const allowTreeDrag = (_node: { data: TreeNode })"))
        assertTrue(page.contains("categoryId: undefined as TreeNode['id'] | undefined"))
        assertFalse(page.contains("<template #default=\"{ node, data }\">"))
        assertFalse(page.contains("const allowTreeDrag = (node:"))
    }

    @Test
    fun `只读分页模型生成查看弹窗且不生成无用状态`() {
        val readOnly = model().copy(
            routeConfig = requireNotNull(model().routeConfig).copy(
                enabledOperations = setOf("GET", "PAGE"),
            ),
        )

        val compilation = FrontendSourceCompiler.compile(readOnly)
        val page = compilation.files.single { file -> file.fileName == "index.vue" }.content

        assertEquals(listOf("CatalogDetail.vue", "README.md", "index.vue"), compilation.files.map { it.fileName }.sorted())
        assertTrue(page.contains("<CatalogDetail ref=\"detailRef\" />"))
        assertFalse(page.contains("const message = useMessage()"))
        assertFalse(page.contains("const { t } = useI18n()"))
    }

    private fun model() = LowcodeModelMeta(
        id = 7,
        modelCode = "catalog",
        name = "目录",
        packageName = "example.catalog",
        className = "Catalog",
        tableName = "catalog",
        kind = LowcodeModelKind.ENTITY,
        status = 1,
        version = 1,
        entityConfig = LsiLowcodeEntityConfig(sourceMode = LowcodeEntitySourceMode.GENERATED),
        routeConfig = LsiLowcodeRoute(
            className = "Catalog",
            description = "目录。",
            path = "/catalog",
            enabledOperations = setOf("CREATE", "DELETE", "GET", "PAGE", "UPDATE"),
            properties = listOf(
                LsiLowcodeProperty(
                    name = "title",
                    type = "string",
                    format = null,
                    required = true,
                    arrayItemType = null,
                    description = "名称。",
                ),
                LsiLowcodeProperty(
                    name = "status",
                    type = "integer",
                    format = "int32",
                    required = false,
                    arrayItemType = null,
                    description = "状态。",
                    dictionaryCode = "catalog_status",
                ),
            ),
        ),
        fields = listOf(
            field(1, "title", "名称", "String", required = true),
            field(2, "status", "状态", "Int", dictCode = "catalog_status"),
            field(3, "createdAt", "创建时间", "java.time.LocalDateTime", formVisible = false),
        ),
        queries = listOf(
            LowcodeQueryMeta(
                id = 1,
                modelId = 7,
                orderNo = 1,
                queryCode = "title",
                label = "By Title",
                logic = LowcodeQueryLogic.AND,
                items = listOf(
                    LowcodeQueryConditionMeta(
                        id = 1,
                        queryId = 1,
                        orderNo = 1,
                        fieldCode = "title",
                        operator = LowcodeQueryOperator.LIKE,
                        valueType = LowcodeQueryValueType.SINGLE,
                        paramName = "title",
                    ),
                ),
            ),
        ),
        relations = emptyList(),
    )

    private fun categoryModel() = model().copy(
        id = 8,
        modelCode = "category",
        name = "分类",
        packageName = "example.category",
        className = "Category",
        tableName = "category",
        routeConfig = LsiLowcodeRoute(
            className = "Category",
            description = "分类。",
            path = "/category",
            enabledOperations = setOf("PAGE"),
            tree = LsiLowcodeTree(
                parentIdProperty = "parentId",
                childrenProperty = "children",
                keywordProperty = "name",
                sortProperty = "sort",
            ),
            properties = listOf(
                LsiLowcodeProperty(
                    name = "nodeType",
                    type = "string",
                    format = null,
                    required = true,
                    arrayItemType = null,
                    description = "节点类型。",
                    dictionaryCode = "node_type",
                ),
            ),
        ),
        fields = emptyList(),
        queries = emptyList(),
    )

    private fun field(
        order: Int,
        code: String,
        label: String,
        type: String,
        required: Boolean = false,
        dictCode: String? = null,
        formVisible: Boolean = true,
    ) = LowcodeFieldMeta(
        id = order.toLong(),
        modelId = 7,
        orderNo = order,
        fieldCode = code,
        label = label,
        kotlinType = type,
        dbColumn = code,
        required = required,
        listVisible = true,
        formVisible = formVisible,
        formControl = "input",
        dictCode = dictCode,
        defaultValue = null,
        remark = null,
    )
}
