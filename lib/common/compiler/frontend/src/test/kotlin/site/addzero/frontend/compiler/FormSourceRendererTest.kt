package site.addzero.frontend.compiler

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailWorkspace
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailSummaryItem
import site.addzero.platform.lowcode.generator.LsiLowcodeWorkspaceImagePosition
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
            operations = setOf("CREATE"),
        )

        assertTrue(source.contains(":close-on-click-modal=\"false\""))
        assertTrue(source.contains("max-height=\"60vh\""))
        assertTrue(source.contains("    scroll"))
        assertTrue(source.contains("width=\"min(760px, calc(100vw - 32px))\""))
        assertTrue(source.contains("<el-row class=\"!mx-0\" :gutter=\"16\">"))
        assertFalse(source.contains("savedId"))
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
            operations = setOf("CREATE"),
            tree = LsiLowcodeTree("parentId", "children", "name", "sort"),
        )

        assertTrue(source.contains("<el-tree-select"))
        assertTrue(source.contains("filterable"))
        assertTrue(source.contains("loadParentTree()"))
        assertTrue(source.contains("CatalogApi.getCatalogTree()"))
        assertTrue(source.contains("excludeSubtree(rows, editingId.value)"))
        assertTrue(source.contains("String(node.id) === String(childId)"))
        assertFalse(source.contains("Number(node.id)"))
    }

    @Test
    fun `字段控件使用白名单组件渲染`() {
        val source = renderForm(
            model = model(),
            fields = listOf(
                field("image", "图片", "IMAGE_UPLOAD"),
                field("address", "地址", "MAP", required = true),
                field("longitude", "经度", "NUMBER", "BigDecimal", required = true),
                field("latitude", "纬度", "NUMBER", "BigDecimal", required = true),
            ),
            operations = setOf("CREATE"),
        )

        assertTrue(source.contains("import { UploadImg } from '@ui-kit/components/UploadFile'"))
        assertTrue(source.contains("import AMap from '@ui-kit/components/Map/index.vue'"))
        assertTrue(source.contains("<UploadImg v-model=\"formData.image\" />"))
        assertFalse(source.contains("is-show-tip"))
        assertTrue(source.contains("class=\"w-100%\""))
        assertTrue(source.contains("ref=\"addressMapRef\""))
        assertTrue(source.contains("      required\n"))
        assertTrue(source.contains(":lnglat=\"{ address: formData.address ?? '', lng: formData.longitude ?? null, lat: formData.latitude ?? null }\""))
        assertTrue(source.indexOf("</el-form>") < source.indexOf("<AMap"))
        assertFalse(source.contains("v-model=\"formData.longitude\""))
        assertFalse(source.contains("v-model=\"formData.latitude\""))
        assertTrue(source.contains("address: ''"))
        assertTrue(source.contains("longitude: undefined"))
        assertTrue(source.contains("latitude: undefined"))
        assertTrue(source.contains("if (mapForm.address !== undefined) formData.value.address = mapForm.address"))
        assertTrue(source.contains("mapForm.lng === '' || mapForm.lng == null ? undefined"))
        assertTrue(source.contains("formData.value.longitude = mapLongitude"))
        assertTrue(source.contains("formData.value.latitude = mapLatitude"))
        assertTrue(source.contains("message.error('地址不能为空')"))
        assertTrue(source.contains("message.error('经度不能为空')"))
        assertFalse(source.contains("address: [{ required: true"))
        assertTrue(source.indexOf("const mapForm") < source.indexOf("const valid"))
    }

    @Test
    fun `未知字段控件安全回退为输入框`() {
        val source = renderForm(
            model = model(),
            fields = listOf(field("title", "标题", "dangerous-component")),
            operations = setOf("CREATE"),
        )

        assertTrue(source.contains("<el-input v-model=\"formData.title\""))
        assertFalse(source.contains("dangerous-component"))
    }

    @Test
    fun `序列化对象默认生成 JSON 文本控件并在提交前解析`() {
        val source = renderForm(
            model = model(),
            fields = listOf(
                field("config", "连接配置", "", "example.ConnectionConfig").copy(serialized = true),
            ),
            operations = setOf("CREATE"),
        )

        assertTrue(source.contains("v-model=\"configJson\""))
        assertTrue(source.contains("label=\"连接配置\" prop=\"config\""))
        assertTrue(source.contains("config: undefined"))
        assertTrue(source.contains("JSON.stringify(formData.value.config, null, 2)"))
        assertTrue(source.contains("formData.value.config = configJson.value.trim() ? JSON.parse(configJson.value) : undefined"))
        assertTrue(source.contains("连接配置必须是有效 JSON"))
        assertFalse(source.contains("v-model=\"formData.config\""))
    }

    @Test
    fun `json editor 控件生成结构化编辑和独立错误状态`() {
        val source = renderForm(
            model = model(),
            fields = listOf(
                field("config", "连接配置", "json-editor", "example.ConnectionConfig")
                    .copy(serialized = true),
                field("displayConfig", "展示配置", "JSON_EDITOR", "example.DisplayConfig")
                    .copy(serialized = true),
            ),
            operations = setOf("CREATE"),
        )

        assertTrue(source.contains("import Vue3Jsoneditor from 'v3-jsoneditor/src/Vue3Jsoneditor.vue'"))
        assertTrue(source.contains("label=\"连接配置\" prop=\"config\""))
        assertTrue(source.contains("v-model=\"formData.config\""))
        assertTrue(source.contains("v-model=\"formData.displayConfig\""))
        assertTrue(source.contains("height=\"240px\""))
        assertTrue(source.contains("@error=\"jsonEditorErrors.config = true\""))
        assertTrue(source.contains("@change=\"jsonEditorErrors.displayConfig = false\""))
        assertTrue(source.contains("jsonEditorErrors.config = false"))
        assertTrue(source.contains("jsonEditorErrors.displayConfig = false"))
        assertTrue(source.contains("连接配置必须是有效 JSON"))
        assertTrue(source.contains("展示配置必须是有效 JSON"))
        assertFalse(source.contains("configJson"))
        assertFalse(source.contains("JSON.stringify"))
        assertFalse(source.contains("JSON.parse"))
    }

    @Test
    fun `本地日期不生成时分秒`() {
        val source = renderForm(
            model = model(),
            fields = listOf(field("installDate", "安装日期", "date", "java.time.LocalDate")),
            operations = setOf("CREATE"),
        )

        assertTrue(source.contains("type=\"date\" value-format=\"YYYY-MM-DD\""))
        assertFalse(source.contains("YYYY-MM-DD HH:mm:ss"))
    }

    @Test
    fun `空日期不会提交空字符串且日期时间按 ISO 写入`() {
        val source = renderForm(model(), listOf(
            field("installedAt", "安装时间", "datetime", "java.time.LocalDateTime"),
            field("sampledAt", "采样时间", "datetime", "java.time.Instant"),
        ), operations = setOf("CREATE"))
        assertTrue(source.contains("installedAt: undefined"))
        assertTrue(source.contains("formData.value.installedAt ? String(formData.value.installedAt).replace(' ', 'T') : null"))
        assertTrue(source.contains("new Date(formData.value.sampledAt).toISOString() : null"))
    }

    @Test
    fun `地图控件缺少经纬度字段时拒绝生成`() {
        val error = org.junit.jupiter.api.assertThrows<IllegalArgumentException> {
            renderForm(
                model = model(),
                fields = listOf(field("address", "地址", "MAP")),
                operations = setOf("CREATE"),
            )
        }

        assertTrue(error.message.orEmpty().contains("longitude"))
    }

    @Test
    fun `首图位置由元数据控制且字段在基本资料栅格内不重复`() {
        val fields = listOf(field("name", "名称", "input", required = true), field("image", "图片", "image-upload"), field("remark", "备注", "textarea"))
        fun source(position: LsiLowcodeWorkspaceImagePosition) = renderForm(
            model = model().copy(routeConfig = LsiLowcodeRoute(
                className = "Catalog", path = "/catalog", description = "目录", enabledOperations = setOf("GET", "UPDATE"), properties = emptyList(),
                detailWorkspace = LsiLowcodeDetailWorkspace(imageProperty = "image", imagePosition = position,
                    summary = listOf(LsiLowcodeDetailSummaryItem("name", "名称"))),
            )), fields = fields, operations = setOf("GET", "UPDATE"), embedded = true,
        )
        val left = source(LsiLowcodeWorkspaceImagePosition.LEFT)
        val right = source(LsiLowcodeWorkspaceImagePosition.RIGHT)
        assertTrue(left.indexOf("<UploadImg") < left.indexOf("<el-descriptions"))
        assertTrue(right.indexOf("<UploadImg") > right.indexOf("<el-descriptions"))
        // 其余字段并入同一张栅格：不再有「更多信息」折叠区，且字段只渲染一次。
        assertFalse(left.contains("更多信息"))
        assertFalse(left.contains("el-collapse"))
        assertTrue(left.indexOf("formData.remark") < left.indexOf("</el-descriptions>"))
        assertTrue(left.contains("<el-descriptions-item label=\"备注\" :span=\"wideSpan\""))
        assertTrue(left.contains("const wideSpan = computed(() => Math.min(2, summaryColumns.value))"))
        org.junit.jupiter.api.Assertions.assertEquals(1, Regex("v-model=\"formData.image\"").findAll(left).count())
        org.junit.jupiter.api.Assertions.assertEquals(1, Regex("v-model=\"formData.name\"").findAll(left).count())
        assertTrue(left.contains("prop=\"name\""))
        assertTrue(left.contains("formData.value.id = savedId"))
        assertTrue(left.contains("await rememberDraft()"))
    }

    @Test
    fun `工作台摘要标签为必填字段显示必填标识`() {
        val fields = listOf(
            field("name", "名称", "input", required = true),
            field("remark", "备注", "textarea"),
        )
        val source = renderForm(
            model = model().copy(routeConfig = LsiLowcodeRoute(
                className = "Catalog", path = "/catalog", description = "目录", enabledOperations = setOf("GET", "UPDATE"), properties = emptyList(),
                detailWorkspace = LsiLowcodeDetailWorkspace(
                    summary = listOf(
                        LsiLowcodeDetailSummaryItem("name", "名称"),
                        LsiLowcodeDetailSummaryItem("remark", "备注"),
                    ),
                ),
            )), fields = fields, operations = setOf("GET", "UPDATE"), embedded = true,
        )

        assertTrue(source.contains("label=\"名称\" label-class-name=\"workspace-form__label--required\""))
        assertFalse(source.contains("label=\"备注\" label-class-name=\"workspace-form__label--required\""))
        assertTrue(source.contains(".workspace-form__label--required)::before"))
    }

    @Test
    fun `工作台拒绝不存在的图片字段和越界列数`() {
        val workspace = LsiLowcodeDetailWorkspace(imageProperty = "missing")
        org.junit.jupiter.api.assertThrows<IllegalArgumentException> {
            WorkspaceFormLayout(workspace, emptyList(), emptyList(), emptySet())
        }
        org.junit.jupiter.api.assertThrows<IllegalArgumentException> {
            WorkspaceFormLayout(workspace.copy(imageProperty = null, summaryColumns = 5), emptyList(), emptyList(), emptySet()).render("", "")
        }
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

    private fun field(
        code: String,
        label: String,
        control: String,
        type: String = "String",
        required: Boolean = false,
    ) = LowcodeFieldMeta(
        id = code.hashCode().toLong(),
        modelId = 1,
        orderNo = 1,
        fieldCode = code,
        label = label,
        kotlinType = type,
        dbColumn = code,
        required = required,
        listVisible = false,
        formVisible = true,
        formControl = control,
        dictCode = null,
        defaultValue = null,
        remark = null,
    )
}
