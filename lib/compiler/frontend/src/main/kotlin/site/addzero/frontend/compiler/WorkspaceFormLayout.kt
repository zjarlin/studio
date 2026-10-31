package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailSummaryItem
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailWorkspace
import site.addzero.platform.lowcode.generator.LsiLowcodeWorkspaceImagePosition

/**
 * 详情与编辑共享字段控件，只改变布局。
 * 基本资料与其余表单字段合并进同一张栅格：屏幕越宽列数越多，长文本占两列，
 * 用户不必先展开折叠区再填资料。
 */
internal class WorkspaceFormLayout(
    private val workspace: LsiLowcodeDetailWorkspace,
    fields: List<LowcodeFieldMeta>,
    private val relations: List<FrontendRelation>,
    mapFields: Set<String>,
) {
    private val inputs = fields.filterNot { it.serialized || it.fieldCode in mapFields }
    private val image = workspace.imageProperty?.let { property ->
        requireNotNull(inputs.find { it.fieldCode == property && it.normalizedFormControl() in IMAGE_CONTROLS }) {
            "工作台图片字段 $property 必须是可编辑的图片上传字段"
        }
    }
    private val summary = buildList {
        addAll(workspace.summary.filterNot { it.propertyPath == image?.fieldCode })
        inputs.filter { it.required && it != image }.forEach { field ->
            if (none { it.propertyPath == field.fieldCode }) add(LsiLowcodeDetailSummaryItem(field.fieldCode, field.label))
        }
        relations.filter { it.formRequired }.forEach { relation ->
            if (none { resolveRelation(it.propertyPath) == relation }) {
                add(LsiLowcodeDetailSummaryItem(relation.inputProperty, relation.relation.label))
            }
        }
    }
    val primaryFields = summary.mapNotNull { item -> inputs.find { it.fieldCode == item.propertyPath }?.fieldCode }.toSet() + listOfNotNull(image?.fieldCode)
    val hasReadOnlySummary = summary.any { item -> inputs.none { it.fieldCode == item.propertyPath } && resolveRelation(item.propertyPath) == null }
    val primaryRelations = summary.mapNotNull { resolveRelation(it.propertyPath)?.inputProperty }.toSet()

    private fun resolveRelation(path: String) = relations.find {
        path == it.inputProperty || path == "${it.relation.relationCode}.name"
    }

    /**
     * 必填标识与校验规则同源：只有真正参与必填校验的可编辑字段才显示星号，
     * 只读摘要项不显示，避免用户看到无法填写的必填提示。
     */
    private fun labelClassName(required: Boolean): String =
        if (required) " label-class-name=\"$REQUIRED_LABEL_CLASS\"" else ""

    /**
     * 长文本占两列：既不被压成看不清内容的窄列，也不会因为占满整行而在中间留下空格。
     * 单列布局时仍占满整行。
     */
    private fun spanAttribute(field: LowcodeFieldMeta?): String {
        val wide = field != null && (field.normalizedFormControl() in FULL_WIDTH_CONTROLS || field.fieldCode in FULL_WIDTH_FIELDS)
        return if (wide) " :span=\"wideSpan\"" else ""
    }

    /** 是否有需要两列宽度的字段，用于决定要不要生成 wideSpan 计算属性。 */
    val hasWideFields: Boolean = inputs.any { field ->
        field.normalizedFormControl() in FULL_WIDTH_CONTROLS || field.fieldCode in FULL_WIDTH_FIELDS
    }

    fun render(jsonControls: String, mapControl: String): String {
        require(workspace.summaryColumns in 1..4) { "工作台摘要列数必须为 1 到 4" }
        val summaryItems = summary.map { item -> item.render() }
        val remainingItems = inputs
            .filterNot { it.fieldCode in primaryFields }
            .map { field -> field.renderTile() }
        val relationItems = relations
            .filterNot { it.inputProperty in primaryRelations }
            .map { relation -> relation.renderTile() }
        val items = (summaryItems + remainingItems + relationItems).joinToString("\n")
        val imageControl = image?.let {
            """
                |<div class="workspace-form__image">
                |  <el-form-item label="${it.label.escapeHtml()}" prop="${it.fieldCode}">
                |    <UploadImg v-model="formData.${it.fieldCode}" :disabled="readonly || formLoading" width="112px" height="112px" />
                |  </el-form-item>
                |</div>
            """.trimMargin()
        }.orEmpty()
        val overview = """
            |<el-descriptions class="workspace-form__summary" :column="summaryColumns" border>
            |$items
            |</el-descriptions>
        """.trimMargin()
        val primary = if (workspace.imagePosition == LsiLowcodeWorkspaceImagePosition.LEFT) "$imageControl\n$overview" else "$overview\n$imageControl"
        val customControls = buildList {
            if (jsonControls.isNotBlank()) {
                add("""
                    |<el-row class="workspace-form__custom !mx-0" :gutter="12">
                    |$jsonControls
                    |</el-row>
                """.trimMargin())
            }
            if (mapControl.isNotBlank()) add(mapControl)
        }.joinToString("\n")
        return """
            |<div :inert="readonly || formLoading">
            |  <div class="workspace-form__overview">
            |$primary
            |  </div>
            |$customControls
            |</div>
        """.trimMargin()
    }

    private fun LsiLowcodeDetailSummaryItem.render(): String {
        val field = inputs.find { it.fieldCode == propertyPath }
        val relation = resolveRelation(propertyPath)
        val property = field?.fieldCode ?: relation?.inputProperty
        val input = (field?.renderFormInput() ?: relation?.renderFormInput())
            ?.replaceFirst(" v-model=", " aria-label=\"${label.escapeHtml()}\" v-model=")
        val content = if (input != null) {
            "<el-form-item prop=\"$property\">$input</el-form-item>"
        } else {
            "{{ readSummary('${propertyPath.escapeTypescript().escapeHtml()}') }}"
        }
        val required = field?.required == true || relation?.formRequired == true
        return "<el-descriptions-item label=\"${label.escapeHtml()}\"${labelClassName(required)}${spanAttribute(field)}>$content</el-descriptions-item>"
    }

    private fun LowcodeFieldMeta.renderTile(): String {
        val control = renderFormInput().trim()
        return "<el-descriptions-item label=\"${label.escapeHtml()}\"${labelClassName(required)}${spanAttribute(this)}>" +
            "<el-form-item prop=\"$fieldCode\">$control</el-form-item></el-descriptions-item>"
    }

    private fun FrontendRelation.renderTile(): String {
        val control = renderFormInput().trim()
        return "<el-descriptions-item label=\"${relation.label.escapeHtml()}\"${labelClassName(formRequired)}>" +
            "<el-form-item prop=\"$inputProperty\">$control</el-form-item></el-descriptions-item>"
    }

    companion object {
        private val IMAGE_CONTROLS = setOf("image-upload", "imageupload", "upload-image")

        /** 需要两列宽度的控件：多行文本内容较多，单列会看不清。 */
        private val FULL_WIDTH_CONTROLS = setOf("textarea")

        /** 历史数据仍以字段名判定多行文本，与渲染器保持一致。 */
        private val FULL_WIDTH_FIELDS = setOf("content", "description", "remark")

        /** 工作台摘要标签的必填样式类，与 Element Plus 的必填星号保持同一视觉语言。 */
        private const val REQUIRED_LABEL_CLASS = "workspace-form__label--required"
    }
}

internal fun workspaceFormStyles(): String = """
    |<style scoped>
    |.generated-form__header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
    |.generated-form__actions { display: flex; gap: 8px; margin-left: auto; }
    |.workspace-form__overview { display: flex; align-items: flex-start; gap: 12px; }
    |.workspace-form__image { flex: 0 0 112px; }
    |.workspace-form__summary { flex: 1; min-width: 0; }
    |.workspace-form__summary :deep(.el-form-item) { margin: 0; }
    |.workspace-form__summary :deep(.el-form-item__error) { position: static; }
    |.workspace-form__summary :deep(.el-select) { width: 100%; }
    |.workspace-form__summary :deep(.workspace-form__label--required)::before { margin-right: 4px; color: var(--el-color-danger); content: '*'; }
    |.workspace-form__custom { margin-top: 12px; }
    |@media (max-width: 640px) { .workspace-form__overview { flex-wrap: wrap; } .workspace-form__summary { flex-basis: 100%; } }
    |</style>
""".trimMargin()
