package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailSummaryItem
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailWorkspace
import site.addzero.platform.lowcode.generator.LsiLowcodeWorkspaceImagePosition

/** 详情与编辑共享字段控件，只改变布局；非摘要字段仍保留在同一表单中。 */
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

    fun render(remainingControls: String, mapControl: String): String {
        require(workspace.summaryColumns in 1..4) { "工作台摘要列数必须为 1 到 4" }
        val items = summary.joinToString("\n") { item ->
            val field = inputs.find { it.fieldCode == item.propertyPath }
            val relation = resolveRelation(item.propertyPath)
            val property = field?.fieldCode ?: relation?.inputProperty
            val input = (field?.renderFormInput() ?: relation?.renderFormInput())
                ?.replaceFirst(" v-model=", " aria-label=\"${item.label.escapeHtml()}\" v-model=")
            val content = if (input != null) {
                "<el-form-item prop=\"$property\">$input</el-form-item>"
            } else {
                "{{ readSummary('${item.propertyPath.escapeTypescript().escapeHtml()}') }}"
            }
            "<el-descriptions-item label=\"${item.label.escapeHtml()}\">$content</el-descriptions-item>"
        }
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
        val more = if (remainingControls.isNotBlank() || mapControl.isNotBlank()) """
            |<el-collapse v-model="expandedSections" class="workspace-form__more">
            |  <el-collapse-item title="更多信息" name="more">
            |    <el-row class="!mx-0" :gutter="16">
            |$remainingControls
            |    </el-row>
            |$mapControl
            |  </el-collapse-item>
            |</el-collapse>
        """.trimMargin() else ""
        return """
            |<div :inert="readonly || formLoading">
            |  <div class="workspace-form__overview">
            |$primary
            |  </div>
            |$more
            |</div>
        """.trimMargin()
    }

    companion object {
        private val IMAGE_CONTROLS = setOf("image-upload", "imageupload", "upload-image")
    }
}

internal fun workspaceFormStyles(): String = """
    |<style scoped>
    |.generated-form__header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
    |.generated-form__actions { display: flex; gap: 8px; }
    |.workspace-form__overview { display: flex; align-items: flex-start; gap: 16px; }
    |.workspace-form__image { flex: 0 0 112px; }
    |.workspace-form__summary { flex: 1; min-width: 0; }
    |.workspace-form__summary :deep(.el-form-item) { margin: 0; }
    |.workspace-form__summary :deep(.el-form-item__error) { position: static; }
    |.workspace-form__summary :deep(.el-select) { width: 100%; }
    |.workspace-form__more { margin-top: 12px; }
    |@media (max-width: 640px) { .workspace-form__overview { flex-wrap: wrap; } .workspace-form__summary { flex-basis: 100%; } }
    |</style>
""".trimMargin()
