package site.addzero.frontend.compiler

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.lowcode.generator.LowcodeBaseModel
import site.addzero.platform.lowcode.generator.LowcodeEntitySourceMode
import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelKind
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LowcodeQueryConditionMeta
import site.addzero.platform.lowcode.generator.LowcodeQueryLogic
import site.addzero.platform.lowcode.generator.LowcodeQueryMeta
import site.addzero.platform.lowcode.generator.LowcodeQueryOperator
import site.addzero.platform.lowcode.generator.LowcodeQueryValueType
import site.addzero.platform.lowcode.generator.LowcodeRelationKind
import site.addzero.platform.lowcode.generator.LowcodeRelationMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeEntityConfig
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailColumn
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailTab
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailTabSource
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailSummaryItem
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailWorkspace
import site.addzero.platform.lowcode.generator.LsiLowcodeExcel
import site.addzero.platform.lowcode.generator.LsiLowcodeFormStyle
import site.addzero.platform.lowcode.generator.LsiLowcodeProperty
import site.addzero.platform.lowcode.generator.LsiLowcodeRoute
import site.addzero.platform.lowcode.generator.LsiLowcodeMenu
import site.addzero.platform.lowcode.generator.LsiLowcodeTree
import site.addzero.platform.lowcode.generator.LsiLowcodeTreeTable
import java.nio.file.Files
import java.nio.file.Path

class FrontendSourceCompilerTest {
    @TempDir
    lateinit var temporaryDirectory: Path

    @Test
    fun `列表可隐藏继承说明和时间但表单详情仍保留`() {
        val original = model()
        val inherited = site.addzero.platform.lowcode.generator.LsiLowcodeInheritedProperty(
            name = "description", kotlinType = "String?", dbColumn = "description", required = false,
            description = "说明",
        )
        val metadata = original.copy(
            entityConfig = original.entityConfig.copy(inheritedProperties = listOf(inherited)),
            fields = original.fields.map { it.copy(formVisible = true) } + field(9, "name", "名称", "String"),
            routeConfig = original.routeConfig!!.copy(listHiddenFields = setOf("description", "createdAt")),
        )
        val result = FrontendSourceCompiler.compile(metadata)
        val page = result.files.single { it.fileName == "index.vue" }.content
        val form = result.files.single { it.fileName == "CatalogForm.vue" }.content
        val detail = result.files.single { it.fileName == "CatalogDetail.vue" }.content
        assertFalse(page.contains("prop=\"description\""))
        assertFalse(page.contains("dateFormatter"))
        assertTrue(page.contains("prop=\"name\" min-width=\"240\""))
        assertTrue(form.contains("formData.description"))
        assertTrue(form.contains("formData.createdAt"))
        assertTrue(detail.contains("detail?.description"))
        assertEquals(result, FrontendSourceCompiler.compile(metadata))
        val invalid = metadata.copy(routeConfig = metadata.routeConfig!!.copy(listHiddenFields = setOf("missing")))
        assertThrows(IllegalArgumentException::class.java) { FrontendSourceCompiler.compile(invalid) }
    }

    @Test
    fun `隐藏时间列后列表不再导入日期格式化函数`() {
        val original = model()
        val hidden = original.copy(fields = original.fields.map { field ->
            if (field.isTemporal()) field.copy(listVisible = false, formVisible = true) else field
        })
        val compilation = FrontendSourceCompiler.compile(hidden)
        val page = compilation.files.single { it.fileName == "index.vue" }.content
        val form = compilation.files.single { it.fileName == "CatalogForm.vue" }.content

        assertFalse(page.contains("dateFormatter"))
        assertTrue(form.contains("el-date-picker"))
        assertTrue(FrontendSourceCompiler.compile(original).files.single { it.fileName == "index.vue" }.content.contains("dateFormatter"))
    }

    @Test
    fun `业务标识默认拼音联动且允许元数据禁用和指定来源`() {
        val fields = listOf(field(1, "name", "名称", "String"), field(2, "identifier", "标识", "String"), field(3, "title", "标题", "String"))
        val metadata = model().copy(fields = fields)
        val bindings = resolveIdentifierBindings(metadata, fields)
        assertEquals(listOf(IdentifierBinding("identifier", "name")), bindings)
        val form = renderForm(metadata, fields, operations = setOf("CREATE", "GET", "UPDATE"))
        assertTrue(form.contains("import { pinyin } from 'pinyin-pro'"))
        assertTrue(form.contains("@input=\"identifierManual.identifier = true\""))
        assertTrue(form.contains("formType.value !== 'create' || identifierManual.identifier"))
        assertTrue(form.contains("resetIdentifiers()"))
        val disabled = metadata.copy(routeConfig = metadata.routeConfig!!.copy(autoIdentifier = false))
        assertTrue(resolveIdentifierBindings(disabled, fields).isEmpty())
        assertFalse(renderForm(disabled, fields, operations = setOf("CREATE")).contains("pinyin-pro"))
        val override = metadata.copy(routeConfig = metadata.routeConfig!!.copy(identifierSources = mapOf("identifier" to "title")))
        assertEquals(listOf(IdentifierBinding("identifier", "title")), resolveIdentifierBindings(override, fields))
        val excluded = metadata.copy(routeConfig = metadata.routeConfig!!.copy(identifierSources = mapOf("identifier" to null)))
        assertTrue(resolveIdentifierBindings(excluded, fields).isEmpty())
        val invalid = metadata.copy(routeConfig = metadata.routeConfig!!.copy(identifierSources = mapOf("identifier" to "missing")))
        assertThrows(IllegalArgumentException::class.java) { resolveIdentifierBindings(invalid, fields) }
    }

    @Test
    fun `按字段和查询元数据生成确定性页面`() {
        val first = FrontendSourceCompiler.compile(model())
        val second = FrontendSourceCompiler.compile(model())

        assertEquals(first, second)
        assertEquals(
            listOf("CatalogApi.ts", "CatalogDetail.vue", "CatalogForm.vue", "README.md", "index.vue"),
            first.files.map { it.fileName }.sorted(),
        )
        val page = first.files.single { it.fileName == "index.vue" }.content
        val form = first.files.single { it.fileName == "CatalogForm.vue" }.content
        val detail = first.files.single { it.fileName == "CatalogDetail.vue" }.content
        assertTrue(first.files.all { file -> file.content.firstOrNull()?.isWhitespace() == false })
        assertTrue(first.files.all { file -> file.content.lineSequence().none { line -> line != line.trimEnd() } })
        assertTrue(page.contains("queryParams.title"))
        assertTrue(page.contains("label=\"By Title\""))
        assertTrue(page.contains("type=\"catalog_status\""))
        assertTrue(page.contains("dateFormatter"))
        assertTrue(page.contains("import * as CatalogApi from './CatalogApi'"))
        assertTrue(page.contains("Awaited<ReturnType<typeof CatalogApi.getCatalogPage>>['list'][number]"))
        assertTrue(page.contains("@click=\"openDetail(scope.row.id)\">查看</el-button>"))
        assertTrue(form.contains("名称不能为空"))
        assertTrue(form.contains("Parameters<typeof CatalogApi.createCatalog>[0]"))
        assertFalse(form.contains("defaultParentId"))
        assertTrue(detail.contains("detail.value = await CatalogApi.getCatalog(id)"))
        assertTrue(detail.contains("type=\"catalog_status\""))
        assertTrue(detail.contains("formatDate(new Date(detail.createdAt))"))
        val api = first.files.single { it.fileName == "CatalogApi.ts" }.content
        assertTrue(api.contains("export const getCatalogPage"))
        assertTrue(api.contains("export const createCatalog"))
        assertTrue(api.contains("url: '/catalog/create'"))
    }

    @Test
    fun `配置显示名称统一控制页面菜单和树标题且不更改技术身份`() {
        val category = categoryModel().copy(name = "Internal Category", routeConfig = requireNotNull(categoryModel().routeConfig).copy(displayName = "设备分类"))
        val target = model().copy(name = "Internal Catalog", routeConfig = requireNotNull(model().routeConfig).copy(
            displayName = "  设备  ",
            menu = LsiLowcodeMenu(enabled = true),
            treeTable = LsiLowcodeTreeTable(treeModelCode = "category", queryParameter = "categoryId"),
        ))
        val compilation = FrontendSourceCompiler.compile(target, mapOf(target.modelCode to target, category.modelCode to category))
        val page = compilation.files.single { it.fileName == "index.vue" }.content
        val form = compilation.files.single { it.fileName == "CatalogForm.vue" }.content
        assertTrue(page.contains("<strong>设备列表</strong>"))
        assertTrue(page.contains("<strong>设备分类</strong>"))
        assertTrue(form.contains("'新增设备' : '修改设备'"))
        assertTrue(compilation.files.single { it.fileName == "CatalogDetail.vue" }.content.contains("title=\"查看设备\""))
        val menu = requireNotNull(FrontendMenuMigrationCompiler.compile(listOf(target))).content
        assertTrue(menu.contains("'设备'"))
        assertFalse(menu.contains("Internal Catalog"))
        assertTrue(menu.contains("generated/Catalog/index"))
        assertTrue(compilation.files.single { it.fileName == "CatalogApi.ts" }.content.contains("/catalog/page"))
        val fallback = target.copy(routeConfig = requireNotNull(target.routeConfig).copy(displayName = "  "))
        assertEquals("Internal Catalog", fallback.displayName)
    }

    @Test
    fun `主键列统一显示分页行号且保留业务编号与操作身份`() {
        val target = model().copy(fields = model().fields + listOf(
            field(80, "id", "编号", "Long"),
            field(81, "documentNo", "业务编号", "String"),
        ))
        val page = FrontendSourceCompiler.compile(target).files.single { it.fileName == "index.vue" }.content

        assertEquals(1, Regex("label=\"行号\"").findAll(page).count())
        assertTrue(page.contains("{{ (queryParams.pageNo - 1) * queryParams.pageSize + scope.${'$'}index + 1 }}"))
        assertFalse(page.contains("#{{"))
        assertFalse(page.contains("prop=\"id\""))
        assertTrue(page.contains("label=\"业务编号\" prop=\"documentNo\""))
        assertTrue(page.contains("handleDelete(scope.row.id)"))
        assertTrue(page.contains("openDetail(scope.row.id)"))
    }

    @Test
    fun `生成目录存在时整组跳过`() {
        val compilation = FrontendSourceCompiler.compile(model())
        val target = temporaryDirectory.resolve("generated/Catalog")
        Files.createDirectories(target)
        Files.writeString(target.resolve("index.vue"), "handwritten")

        val result = FrontendSourceWorkspace(temporaryDirectory).materialize(listOf(compilation))

        assertTrue(result.createdFiles.isEmpty())
        assertEquals(listOf("generated/Catalog"), result.skippedDirectories)
        assertEquals("handwritten", Files.readString(target.resolve("index.vue")))
        assertFalse(Files.exists(target.resolve("api.ts")))
    }

    @Test
    fun `带生成标记的已有目录同样保留，生成器不再覆盖源码`() {
        val compilation = FrontendSourceCompiler.compile(model())
        val target = temporaryDirectory.resolve("generated/Catalog")
        Files.createDirectories(target)
        Files.writeString(target.resolve("index.vue"), "<!-- $FRONTEND_GENERATED_NOTICE -->\nold\n")
        Files.writeString(target.resolve("obsolete.vue"), "<!-- $FRONTEND_GENERATED_NOTICE -->\n")

        val result = FrontendSourceWorkspace(temporaryDirectory).materialize(listOf(compilation))

        assertTrue(result.createdFiles.isEmpty())
        assertEquals(listOf("generated/Catalog"), result.skippedDirectories)
        assertTrue(Files.readString(target.resolve("index.vue")).contains("old"))
        assertTrue(Files.exists(target.resolve("obsolete.vue")))
    }

    @Test
    fun `带旧版生成标记的已有目录同样保留`() {
        val compilation = FrontendSourceCompiler.compile(model())
        val target = temporaryDirectory.resolve("generated/Catalog")
        Files.createDirectories(target)
        Files.writeString(target.resolve("index.vue"), "<!-- $LEGACY_FRONTEND_GENERATED_NOTICE -->\nold\n")
        Files.writeString(target.resolve("README.md"), "$LEGACY_FRONTEND_GENERATED_NOTICE\n")

        val result = FrontendSourceWorkspace(temporaryDirectory).materialize(listOf(compilation))

        assertTrue(result.createdFiles.isEmpty())
        assertEquals(listOf("generated/Catalog"), result.skippedDirectories)
        assertTrue(Files.readString(target.resolve("index.vue")).contains("old"))
    }

    @Test
    fun `全新模型目录一次写入全部文件`() {
        val compilation = FrontendSourceCompiler.compile(model())

        val result = FrontendSourceWorkspace(temporaryDirectory).materialize(listOf(compilation))

        assertEquals(
            listOf(
                "generated/Catalog/CatalogApi.ts",
                "generated/Catalog/CatalogDetail.vue",
                "generated/Catalog/CatalogForm.vue",
                "generated/Catalog/README.md",
                "generated/Catalog/index.vue",
            ),
            result.createdFiles,
        )
        assertTrue(result.skippedDirectories.isEmpty())
    }

    @Test
    fun `显式菜单排序优先并排除隐藏菜单`() {
        val base = model()
        fun menuModel(code: String, className: String, sort: Int?, enabled: Boolean = true) = base.copy(
            modelCode = code,
            className = className,
            routeConfig = requireNotNull(base.routeConfig).copy(
                className = className,
                menu = LsiLowcodeMenu(enabled = enabled, sort = sort),
            ),
        )
        val models = listOf(
            menuModel("device", "Device", 2),
            menuModel("product", "Product", 1),
            menuModel("simulator", "Simulator", null, enabled = false),
        )
        val content = requireNotNull(FrontendMenuMigrationCompiler.compile(models)).content
        assertTrue(content.indexOf("'generated/Product/index', 'ProductGenerated'") <
            content.indexOf("'generated/Device/index', 'DeviceGenerated'"))
        assertTrue(content.contains("AND \"component\" NOT IN ('generated/Product/index', 'generated/Device/index')"))
        assertEquals(content, requireNotNull(FrontendMenuMigrationCompiler.compile(models.reversed())).content)
    }

    @Test
    fun `菜单迁移指向生成页面并可重复写入`() {
        val migration = requireNotNull(FrontendMenuMigrationCompiler.compile(listOf(model())))
        assertEquals("R__generated_frontend_menus.sql", migration.fileName)
        assertTrue(migration.content.startsWith("-- $FRONTEND_GENERATED_NOTICE"))
        assertTrue(migration.content.contains("generated/Catalog/index"))
        assertTrue(migration.content.contains("role_menu_mapping"))
        assertTrue(migration.content.contains("NOT EXISTS"))
        assertTrue(migration.content.contains("WHERE existing.\"component\" = menu.component"))
        assertTrue(migration.content.contains("\"path\" = menu.path"))
        assertTrue(migration.content.contains("WHERE \"component\" IN ('generated/Catalog/index')"))
        assertTrue(migration.content.contains("JOIN menu_seed menu ON existing.\"component\" = menu.component"))
        assertTrue(migration.content.contains("ORDER BY COUNT(*) DESC, existing.\"parent_id\""))

        val target = FrontendMenuMigrationWorkspace(temporaryDirectory).materialize(migration)

        assertEquals(temporaryDirectory.resolve(migration.fileName).toString(), target)
        assertEquals(migration.content, Files.readString(Path.of(target)))
        Files.writeString(Path.of(target), "-- $FRONTEND_GENERATED_NOTICE\nstale")
        assertEquals(target, FrontendMenuMigrationWorkspace(temporaryDirectory).materialize(migration))
        assertEquals(migration.content, Files.readString(Path.of(target)))
        Files.writeString(Path.of(target), "handwritten")
        assertThrows(IllegalArgumentException::class.java) {
            FrontendMenuMigrationWorkspace(temporaryDirectory).materialize(migration)
        }
    }

    @Test
    fun `未显式开启菜单时生成停用迁移`() {
        val modelWithoutMenu = model().copy(routeConfig = requireNotNull(model().routeConfig).copy(menu = null))
        val migration = requireNotNull(FrontendMenuMigrationCompiler.compile(listOf(modelWithoutMenu)))

        assertTrue(migration.content.contains("SET \"status\" = 0"))
        assertTrue(migration.content.contains("WHERE \"component\" IN ('generated/Catalog/index')"))
        assertFalse(migration.content.contains("SET \"component_name\""))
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
                    nodeTypeDisplayValues = listOf("project"),
                ),
            ),
        )
        val category = categoryModel().copy(
            routeConfig = requireNotNull(categoryModel().routeConfig).copy(
                enabledOperations = setOf("CREATE", "DELETE", "GET", "PAGE", "TREE", "UPDATE"),
            ),
        )

        val compilation = FrontendSourceCompiler.compile(
            target,
            mapOf(target.modelCode to target, category.modelCode to category),
        )
        val page = compilation.files.single { file -> file.fileName == "index.vue" }.content

        assertTrue(page.contains("class=\"tree-table-layout\""))
        assertTrue(page.contains("CategoryApi.getCategoryTree()"))
        assertTrue(page.contains("CategoryApi.moveCategory({"))
        assertTrue(page.contains("<el-dropdown"))
        assertTrue(page.contains("ep:more-filled"))
        assertTrue(page.contains("handleTreeAction(command, data)"))
        assertTrue(page.contains("queryParams.categoryId = nodeType !== 'project' ? treeValue : undefined"))
        assertTrue(page.contains("queryParams.projectId = nodeType === 'project' ? treeValue : undefined"))
        assertTrue(page.contains("categoryId: undefined as TreeNode['rawId'] | undefined"))
        assertTrue(page.contains("projectId: undefined as TreeNode['rawId'] | undefined"))
        assertTrue(page.contains("node-key=\"id\" draggable :allow-drag=\"allowTreeDrag\""))
        assertTrue(page.contains("<template #default=\"{ node, data }\">"))
        assertFalse(page.contains("import { DICT_TYPE } from '@/utils/dict'"))
        assertTrue(page.contains("<dict-tag v-if=\"data.nodeType && ['project'].includes(data.nodeType)\" type=\"node_type\" :value=\"data.nodeType\" />"))
        assertFalse(page.contains("{{ data.nodeType }}"))
        assertTrue(page.contains("return node.data.nodeType !== 'project'"))
        assertTrue(page.contains("dropNode: { data: TreeNode }"))
        assertTrue(page.contains(") => dropType === 'inner' || allowTreeDrag(dropNode)"))
        assertFalse(page.contains("if (dropType !== 'inner')"))
        assertTrue(page.contains("message.success(dropType === 'inner' ? '上级分类已更新' : '分类排序已更新')"))
        assertTrue(page.contains(".tree-table-layout__node-actions {\n  display: inline-flex;"))
        assertTrue(page.contains("import CategoryTreeForm from '../Category/CategoryForm.vue'"))
        assertTrue(page.contains("import * as CategoryApi from '../Category/CategoryApi'"))
        assertTrue(page.contains("<CategoryTreeForm ref=\"treeFormRef\""))
        assertTrue(page.contains("新增子级"))
        assertTrue(page.contains("编辑与调整上级"))
        assertTrue(page.contains("deleteTreeNode(data.rawId)"))
        assertTrue(page.contains("moveTreeNode(data.rawId, -1)"))
        assertTrue(page.contains("dropType: offset < 0 ? 'before' : 'after'"))
        assertTrue(page.contains("onMounted(() => loadTree())"))
        assertFalse(page.contains("onMounted(() => loadTree(true))"))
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
    fun `左树依赖模型即使无独立树页也生成图操作 API`() {
        val compilation = FrontendSourceCompiler.compile(
            categoryModel().copy(
                routeConfig = requireNotNull(categoryModel().routeConfig).copy(tree = null),
            ),
            treeApiRequired = true,
        )
        val api = compilation.files.single { file -> file.fileName == "CategoryApi.ts" }.content

        assertTrue(api.contains("export const getCategoryTree"))
        assertTrue(api.contains("export const moveCategory"))
        assertTrue(api.contains("children: TreeNode[]"))
    }

    @Test
    fun `列表表单包含可编辑的继承业务字段`() {
        val target = model().copy(
            name = "IoT 设备",
            fields = model().fields.filterNot { field -> field.fieldCode == "status" },
            entityConfig = LsiLowcodeEntityConfig(
                sourceMode = LowcodeEntitySourceMode.GENERATED,
                baseModels = listOf(LowcodeBaseModel.NODE, LowcodeBaseModel.STATUS),
            ),
            routeConfig = requireNotNull(model().routeConfig).copy(displayName = "设备", formRequiredFields = setOf("name")),
        )

        val compilation = FrontendSourceCompiler.compile(target)
        val page = compilation.files.single { file -> file.fileName == "index.vue" }.content
        val form = compilation.files.single { file -> file.fileName == "CatalogForm.vue" }.content

        assertTrue(page.contains("label=\"设备名称\" prop=\"name\""))
        assertTrue(form.contains("label=\"设备状态\" prop=\"status\""))
        assertTrue(form.contains("name: [{ required: true, message: '设备名称不能为空'"))
        assertTrue(form.contains("getIntDictOptions('common_status')"))
        assertFalse(form.contains("formData.namespace"))
        assertFalse(form.contains("formData.nodeType"))
        assertFalse(form.contains("formData.deleted"))
    }

    @Test
    fun `关联字段生成可搜索选择器并继承左树新增上下文`() {
        val category = categoryModel().copy(
            routeConfig = requireNotNull(categoryModel().routeConfig).copy(
                enabledOperations = setOf("PAGE", "SIMPLE_LIST", "TREE"),
            ),
        )
        val project = category.copy(
            id = 9,
            modelCode = "project",
            name = "项目",
            className = "Project",
            tableName = "project",
            routeConfig = requireNotNull(category.routeConfig).copy(
                className = "Project",
                path = "/project",
                enabledOperations = setOf("PAGE", "SIMPLE_LIST"),
                tree = null,
            ),
        )
        val target = model().copy(
            relations = listOf(
                relation(10, "categories", "分类", LowcodeRelationKind.MANY_TO_MANY, category),
                relation(11, "project", "所属项目", LowcodeRelationKind.MANY_TO_ONE, project),
            ),
            queries = model().queries + listOf(
                query(20, "categoryId", "categoryIds"),
                query(21, "projectId", "projectId"),
            ),
            routeConfig = requireNotNull(model().routeConfig).copy(
                formRequiredFields = setOf("projectId"),
                treeTable = LsiLowcodeTreeTable(
                    treeModelCode = category.modelCode,
                    queryParameter = "categoryId",
                    queryValueProperty = "id",
                    nodeTypeProperty = "nodeType",
                    queryParameterByNodeType = mapOf("PROJECT" to "projectId"),
                ),
            ),
        )

        val compilation = FrontendSourceCompiler.compile(
            target,
            mapOf(target.modelCode to target, category.modelCode to category, project.modelCode to project),
        )
        val page = compilation.files.single { file -> file.fileName == "index.vue" }.content
        val form = compilation.files.single { file -> file.fileName == "CatalogForm.vue" }.content

        assertTrue(form.contains("v-model=\"formData.categoryIds\""))
        assertTrue(form.contains("v-model=\"formData.projectId\""))
        assertTrue(form.contains("projectId: [{ required: true, message: '所属项目不能为空'"))
        assertTrue(form.contains("filterable multiple"))
        assertTrue(form.contains("request.get({ url: '/category/simple-list' })"))
        assertTrue(form.contains("formData.value.categoryIds = Array.isArray(formData.value.categories)"))
        assertTrue(form.contains("Parameters<typeof CatalogApi.createCatalog>[0] & RelationFormValues"))
        assertTrue(page.contains("defaults.categoryIds = [queryParams.categoryId]"))
        assertTrue(page.contains("defaults.projectId = queryParams.projectId"))
        assertTrue(page.contains("relationDisplay(scope.row.categories)"))
        assertFalse(form.contains("Number("))
        assertFalse(page.contains("map(Number)"))
    }

    @Test
    fun `树模型的多对一关联生成树选择器`() {
        val category = categoryModel().copy(
            routeConfig = requireNotNull(categoryModel().routeConfig).copy(
                enabledOperations = setOf("PAGE", "SIMPLE_LIST", "TREE"),
            ),
        )
        val target = model().copy(
            relations = listOf(
                relation(10, "category", "分类", LowcodeRelationKind.MANY_TO_ONE, category),
            ),
        )

        val compilation = FrontendSourceCompiler.compile(
            target,
            mapOf(target.modelCode to target, category.modelCode to category),
        )
        val form = compilation.files.single { file -> file.fileName == "CatalogForm.vue" }.content

        assertTrue(form.contains("v-model=\"formData.categoryId\""))
        assertTrue(form.contains("<el-tree-select"))
        assertTrue(form.contains(":data=\"categoryOptions\""))
        assertTrue(form.contains(":props=\"categoryOptionsProps\""))
        assertTrue(form.contains(":filter-node-method=\"filterCategoryIdTreeNode\""))
        assertTrue(form.contains("request.get({ url: '/category/tree' })"))
        assertTrue(form.contains("filterCategoryIdTreeNode = (value: string, data: RelationTreeNode)"))
        assertFalse(form.contains("/category/simple-list"))
    }

    @Test
    fun `区间查询拆分结束参数并按元数据生成导出`() {
        val dateField = field(4, "activeTime", "激活时间", "java.time.LocalDateTime")
        val exportColumn = requireNotNull(model().routeConfig).properties.first()
        val target = model().copy(
            fields = model().fields + dateField,
            queries = model().queries + LowcodeQueryMeta(
                id = 30,
                modelId = 7,
                orderNo = 30,
                queryCode = "activeTime",
                label = "激活时间",
                logic = LowcodeQueryLogic.AND,
                items = listOf(
                    LowcodeQueryConditionMeta(
                        id = 30,
                        queryId = 30,
                        orderNo = 1,
                        fieldCode = "activeTime",
                        operator = LowcodeQueryOperator.BETWEEN,
                        valueType = LowcodeQueryValueType.DATETIME_RANGE,
                        paramName = "activeTime",
                    ),
                ),
            ),
            routeConfig = requireNotNull(model().routeConfig).copy(
                excel = LsiLowcodeExcel(
                    importEnabled = false,
                    exportEnabled = true,
                    customExport = false,
                    fileName = "catalog.xlsx",
                    templateFileName = "catalog-template.xlsx",
                    sheetName = "目录",
                    importColumns = emptyList(),
                    exportColumns = listOf(exportColumn),
                ),
            ),
        )

        val page = FrontendSourceCompiler.compile(target).files.single { file -> file.fileName == "index.vue" }.content

        assertTrue(page.contains("activeTime: queryParams.activeTime[0]"))
        assertTrue(page.contains("activeTimeEnd: queryParams.activeTime[1]"))
        assertTrue(page.contains("getCatalogPage(normalizedQueryParams())"))
        assertTrue(page.contains("request.download({ url: '/catalog/export-excel'"))
        assertTrue(page.contains("import download from '@/utils/download'"))
        assertTrue(page.contains("download.excel(data, 'catalog.xlsx')"))
    }

    @Test
    fun `树模型生成分类维护页面和可搜索上级选择`() {
        val source = categoryModel()
        val treeModel = source.copy(
            routeConfig = requireNotNull(source.routeConfig).copy(
                enabledOperations = setOf("CREATE", "DELETE", "DELETE_LIST", "GET", "PAGE", "TREE", "UPDATE"),
            ),
        )

        val compilation = FrontendSourceCompiler.compile(treeModel)
        val page = compilation.files.single { file -> file.fileName == "index.vue" }.content
        val form = compilation.files.single { file -> file.fileName == "CategoryForm.vue" }.content

        assertTrue(page.contains("新增分类"))
        assertTrue(page.contains(":allow-drop=\"allowTreeDrop\""))
        assertTrue(page.contains("@node-drop=\"handleTreeDrop\""))
        assertTrue(page.contains("deleteCategoryList"))
        assertTrue(page.contains("type EntityId = string | number"))
        assertTrue(page.contains("id?: EntityId"))
        assertFalse(page.contains("id?: number"))
        assertFalse(page.contains("map(Number)"))
        assertTrue(form.contains("v-model=\"parentId\""))
        assertTrue(form.contains("changeParentCategory"))
        assertTrue(form.contains("filterable clearable check-strictly"))
        assertTrue(form.contains("formData.name"))
        assertTrue(form.contains("defaultParentId?: EntityId"))
        assertTrue(form.contains("parentId.value = defaultParentId"))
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

        assertEquals(listOf("CatalogApi.ts", "CatalogDetail.vue", "README.md", "index.vue"), compilation.files.map { it.fileName }.sorted())
        assertTrue(page.contains("<CatalogDetail ref=\"detailRef\" />"))
        assertFalse(page.contains("const message = useMessage()"))
        assertFalse(page.contains("const { t } = useI18n()"))
    }

    @Test
    fun `编辑表单仅提交元数据字段而非详情关联图`() {
        val form = FrontendSourceCompiler.compile(model()).files.single { it.fileName == "CatalogForm.vue" }.content
        assertTrue(form.contains("const input = Object.fromEntries(inputFields.map"))
        assertTrue(form.contains("Api.updateCatalog(input)"))
        assertFalse(form.contains("Api.updateCatalog(formData.value)"))
        val open = form.substringAfter("const open = async").substringBefore("defineExpose")
        assertTrue(open.indexOf("formLoading.value = true") < open.indexOf("dialogVisible.value = true"))
        assertTrue(open.indexOf("formLoading.value = false") > open.indexOf("await CatalogApi.getCatalog(id)"))
        assertTrue(form.contains("if (formLoading.value) return"))
    }

    @Test
    fun `自定义详情面板只使用注册键并接收聚合标识`() {
        val target = model().copy(routeConfig = requireNotNull(model().routeConfig).copy(
            detailWorkspace = LsiLowcodeDetailWorkspace(tabs = listOf(
                LsiLowcodeDetailTab("workspace", "工作台", LsiLowcodeDetailTabSource.CUSTOM_PANEL, componentKey = "example.assembly"),
            )),
        ))
        val detail = FrontendSourceCompiler.compile(target).files.single { it.fileName == "CatalogDetail.vue" }.content
        assertTrue(detail.contains("import DetailWorkspacePanel from '@/components/DetailWorkspacePanel/index.vue'"))
        assertTrue(detail.contains("panel-key=\"example.assembly\""))
        assertTrue(detail.contains(":before-leave=\"leavePanel\""))
        assertTrue(detail.contains(":before-close=\"closeWorkspace\""))
        assertTrue(detail.contains("ref=\"activePanel\""))
        assertTrue(detail.contains("id: detail.id"))
        assertFalse(detail.contains("loadWorkspace()"))
        assertTrue(detail.contains("@refresh=\"refreshPanel\""))
        assertTrue(detail.contains(":record=\"detail\""))
        // 详情工作区必须是确定高度的纵向 flex 容器，否则内部 AG Grid 的外层 wrapper 会塌缩、
        // 行被裁掉（属性计数正常但表格空白）。锁定该渲染契约，避免回归。
        assertTrue(detail.contains("height: calc(100vh - 110px);"))
        assertTrue(detail.contains("min-height: 0;"))
        assertTrue(detail.contains(".detail-workspace__tabs :deep(.el-tabs__content)"))
        assertFalse(detail.contains("min-height: calc(100vh - 150px);"))
        assertFalse(detail.contains("min-height: 420px;"))
        val refresh = detail.substringAfter("const refreshPanel = async").substringBefore("\n}")
        assertTrue(refresh.contains("emit('success')"))
        assertFalse(refresh.contains("formRef"))
        val form = FrontendSourceCompiler.compile(target.copy(routeConfig = target.routeConfig!!.copy(
            detailWorkspace = target.routeConfig!!.detailWorkspace!!.copy(summary = listOf(
                LsiLowcodeDetailSummaryItem("id", "身份"),
            )),
        ))).files.single { it.fileName == "CatalogForm.vue" }.content
        assertTrue(form.contains("props.record ?? formData.value"))
        val invalid = target.copy(routeConfig = target.routeConfig!!.copy(detailWorkspace = LsiLowcodeDetailWorkspace(tabs = listOf(
            LsiLowcodeDetailTab("invalid", "不合法", LsiLowcodeDetailTabSource.CUSTOM_PANEL, componentKey = "../../untrusted.vue"),
        ))))
        kotlin.test.assertFailsWith<IllegalArgumentException> { FrontendSourceCompiler.compile(invalid) }
    }

    @Test
    fun `详情工作台生成全屏摘要和多来源页签`() {
        val source = model().copy(
            id = 9,
            modelCode = "telemetry",
            name = "遥测",
            className = "Telemetry",
            routeConfig = requireNotNull(model().routeConfig).copy(
                className = "Telemetry",
                path = "/telemetry",
                enabledOperations = setOf("GET", "PAGE"),
            ),
        )
        val target = model().copy(
            routeConfig = requireNotNull(model().routeConfig).copy(
                treeTable = LsiLowcodeTreeTable(treeModelCode = "category", queryParameter = "categoryId"),
                detailWorkspace = LsiLowcodeDetailWorkspace(
                    summary = listOf(LsiLowcodeDetailSummaryItem("title", "名称")),
                    tabs = listOf(
                        LsiLowcodeDetailTab(
                            tabCode = "relation",
                            label = "关联数据",
                            source = LsiLowcodeDetailTabSource.RELATION,
                            propertyPath = "items",
                            columns = listOf(LsiLowcodeDetailColumn("id", "编号"), LsiLowcodeDetailColumn("title", "名称")),
                        ),
                        LsiLowcodeDetailTab(
                            tabCode = "monitoring",
                            label = "数据监测",
                            source = LsiLowcodeDetailTabSource.MODEL_PAGE,
                            sourceModelCode = "telemetry",
                            queryParameter = "deviceId",
                            columns = listOf(LsiLowcodeDetailColumn("title", "名称")),
                        ),
                        LsiLowcodeDetailTab(
                            tabCode = "logs",
                            label = "操作日志",
                            source = LsiLowcodeDetailTabSource.REST_PAGE,
                            path = "/system/operate-log/page-list",
                            queryParameter = "bizId",
                            columns = listOf(LsiLowcodeDetailColumn("action", "操作")),
                        ),
                    ),
                ),
            ),
        )

        val compilation = FrontendSourceCompiler.compile(
            target,
            mapOf(target.modelCode to target, source.modelCode to source, "category" to categoryModel()),
        )
        val page = compilation.files.single { file -> file.fileName == "index.vue" }.content
        val form = compilation.files.single { file -> file.fileName == "CatalogForm.vue" }.content
        val detail = compilation.files.single { file -> file.fileName == "CatalogDetail.vue" }.content

        assertTrue(detail.contains("fullscreen"))
        // 基本信息是工作台的第一个页签，新建时也能直接填写；子对象页签依赖已保存记录才可用。
        assertTrue(detail.contains("<el-tab-pane label=\"基本信息\" name=\"basic\">"))
        assertTrue(detail.contains("ref=\"formRef\""))
        assertTrue(detail.contains(":show-title=\"false\""))
        assertTrue(detail.contains("const activeTab = ref('basic')"))
        assertTrue(detail.contains("<el-tab-pane label=\"关联数据\" name=\"relation\" :disabled=\"detail?.id == null\">"))
        assertTrue(detail.contains("activeTab.value = 'basic'"))
        // 基本信息较长（含地图），操作条吸顶，滚动时仍可保存/重置。
        assertTrue(detail.contains(".detail-workspace__pane-scroll :deep(.generated-form__header)"))
        assertFalse(detail.contains("保存基本信息后可维护子对象"))
        assertFalse(detail.contains("el-empty v-else"))
        // 元数据不得占用基本信息页签编码，否则会与生成的基本信息页重名。
        val conflicting = target.copy(routeConfig = target.routeConfig!!.copy(
            detailWorkspace = target.routeConfig!!.detailWorkspace!!.copy(
                tabs = listOf(
                    LsiLowcodeDetailTab("basic", "基本信息", LsiLowcodeDetailTabSource.CUSTOM_PANEL, componentKey = "example.assembly"),
                ),
            ),
        ))
        kotlin.test.assertFailsWith<IllegalArgumentException> { FrontendSourceCompiler.compile(conflicting) }
        assertFalse(detail.contains("<el-descriptions"))
        assertTrue(detail.contains("type WorkspaceMode = 'view' | 'create' | 'update'"))
        assertTrue(detail.contains("defaults?: Record<string, unknown>"))
        assertTrue(detail.contains("id, defaults, detail.value)"))
        assertFalse(detail.contains("startEdit"))
        assertFalse(page.contains("openDetail"))
        assertTrue(form.contains("workspace-form__summary"))
        assertTrue(form.contains("captureDraft() === savedDraft.value"))
        assertTrue(detail.contains("await formRef.value?.beforeLeave?.()"))
        assertTrue(form.contains("props.readonly || !formReady.value"))
        assertTrue(detail.contains("label=\"关联数据\""))
        assertTrue(detail.contains("label=\"数据监测\""))
        assertTrue(detail.contains("label=\"操作日志\""))
        assertTrue(detail.contains("TelemetryApi.getTelemetryPage"))
        assertTrue(detail.contains("url: '/system/operate-log/page-list'"))
        assertTrue(detail.contains("Number(data.total)"))
        assertEquals(3, Regex("label=\"行号\"").findAll(detail).count())
        assertTrue(detail.contains("{{ scope.${'$'}index + 1 }}"))
        assertTrue(detail.contains("{{ (monitoringParams.pageNo - 1) * monitoringParams.pageSize + scope.${'$'}index + 1 }}"))
        assertTrue(detail.contains("{{ (logsParams.pageNo - 1) * logsParams.pageSize + scope.${'$'}index + 1 }}"))
        assertFalse(detail.contains("#{{"))
        assertFalse(detail.contains("readValue(scope.row, 'id')"))
        assertTrue(page.contains("{{ (queryParams.pageNo - 1) * queryParams.pageSize + scope.${'$'}index + 1 }}"))
        assertFalse(page.contains("#{{"))
        assertTrue(page.contains("@click=\"openWorkspace('create')\""))
        assertTrue(page.contains("@click=\"openWorkspace('update', scope.row.id)\""))
        assertTrue(page.contains("detailRef.value?.open(type, id, type === 'create' ? createFormDefaults() : undefined)"))
        assertFalse(page.contains("import CatalogForm"))
        assertTrue(form.contains("class=\"generated-form--embedded\""))
        assertFalse(form.contains("<Dialog"))
        assertFalse(form.contains("changeParentCatalog"))
        assertFalse(form.endsWith("\n\n"))
        assertTrue(form.indexOf("generated-form__actions") < form.indexOf("<el-form"))
    }

    @Test
    fun `显式普通表单覆盖聚合工作台自动编辑风格`() {
        val target = model().copy(
            routeConfig = requireNotNull(model().routeConfig).copy(
                formStyle = LsiLowcodeFormStyle.FORM,
                detailWorkspace = LsiLowcodeDetailWorkspace(
                    tabs = listOf(
                        LsiLowcodeDetailTab(
                            tabCode = "relation",
                            label = "关联数据",
                            source = LsiLowcodeDetailTabSource.RELATION,
                            propertyPath = "items",
                            columns = listOf(LsiLowcodeDetailColumn("title", "名称")),
                        ),
                    ),
                ),
            ),
        )

        val compilation = FrontendSourceCompiler.compile(target)
        val page = compilation.files.single { file -> file.fileName == "index.vue" }.content
        val form = compilation.files.single { file -> file.fileName == "CatalogForm.vue" }.content

        assertTrue(page.contains("@click=\"openForm('create')\""))
        assertTrue(page.contains("import CatalogForm"))
        assertTrue(form.contains("<Dialog"))
        assertFalse(form.contains("generated-form--embedded"))
        assertFalse(form.endsWith("\n\n"))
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
            menu = LsiLowcodeMenu(enabled = true),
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
        entityConfig = LsiLowcodeEntityConfig(
            sourceMode = LowcodeEntitySourceMode.GENERATED,
            baseModels = listOf(LowcodeBaseModel.NODE),
        ),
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

    private fun relation(
        id: Long,
        code: String,
        label: String,
        kind: LowcodeRelationKind,
        target: LowcodeModelMeta,
    ) = LowcodeRelationMeta(
        id = id,
        modelId = 7,
        orderNo = id.toInt(),
        relationCode = code,
        label = label,
        relationKind = kind,
        targetModelId = target.id,
        targetModelCode = target.modelCode,
        targetPackageName = target.packageName,
        targetClassName = target.className,
        joinColumn = null,
        mappedBy = null,
        joinTable = null,
        joinTableJoinColumn = null,
        joinTableInverseColumn = null,
        required = false,
        listVisible = true,
        formVisible = true,
    )

    @Test
    fun `查询条件过多时折叠为展开仅在超过常显上限后出现`() {
        val base = model()
        val extraFields = listOf(
            field(20, "owner", "负责人", "String"),
            field(21, "region", "区域", "String"),
            field(22, "level", "等级", "String"),
        )
        val extraQueries = listOf(
            query(20, "owner", "owner"),
            query(21, "region", "region"),
            query(22, "level", "level"),
        )
        val single = FrontendSourceCompiler.compile(base)
            .files.single { file -> file.fileName == "index.vue" }.content
        assertFalse(single.contains("queryExpanded"))
        assertFalse(single.contains(">收起<"))

        val expanded = FrontendSourceCompiler.compile(
            base.copy(fields = base.fields + extraFields, queries = base.queries + extraQueries),
        ).files.single { file -> file.fileName == "index.vue" }.content
        assertTrue(expanded.contains("const queryExpanded = ref(false)"))
        assertTrue(expanded.contains("v-show=\"queryExpanded\""))
        assertTrue(expanded.contains("{{ queryExpanded ? '收起' : '展开' }}"))
        assertEquals(1, Regex("v-show=\"queryExpanded\"").findAll(expanded).count())
    }

    @Test
    fun `名称查询条件在条件过多时仍然常显`() {
        val base = model()
        val extraFields = listOf(
            field(30, "name", "名称", "String"),
            field(31, "owner", "负责人", "String"),
            field(32, "region", "区域", "String"),
            field(33, "level", "等级", "String"),
        )
        val extraQueries = listOf(
            query(30, "owner", "owner"),
            query(31, "region", "region"),
            query(32, "level", "level"),
            query(33, "name", "name"),
        )
        val page = FrontendSourceCompiler.compile(
            base.copy(fields = base.fields + extraFields, queries = base.queries + extraQueries),
        ).files.single { file -> file.fileName == "index.vue" }.content

        // 名称字段排在常显上限之外，仍必须常显，不得折叠到「展开」。
        assertTrue(page.contains("<el-form-item label=\"name\" prop=\"name\">"))
        assertFalse(page.contains("<el-form-item label=\"name\" prop=\"name\" v-show=\"queryExpanded\">"))
        assertTrue(page.contains("<el-form-item label=\"level\" prop=\"level\" v-show=\"queryExpanded\">"))
    }

    private fun query(id: Long, parameter: String, field: String) = LowcodeQueryMeta(
        id = id,
        modelId = 7,
        orderNo = id.toInt(),
        queryCode = parameter,
        label = parameter,
        logic = LowcodeQueryLogic.AND,
        items = listOf(
            LowcodeQueryConditionMeta(
                id = id,
                queryId = id,
                orderNo = 1,
                fieldCode = field,
                operator = LowcodeQueryOperator.EQ,
                valueType = LowcodeQueryValueType.SINGLE,
                paramName = parameter,
            ),
        ),
    )
}
