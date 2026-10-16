package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LowcodeRelationKind
import site.addzero.platform.lowcode.generator.LowcodeRelationMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeTree
import site.addzero.platform.lowcode.generator.isReference

internal data class FrontendRelation(
    val relation: LowcodeRelationMeta,
    val targetModel: LowcodeModelMeta,
    val formRequired: Boolean = relation.required,
) {
    val inputProperty: String = if (relation.relationKind.isReference()) {
        "${relation.relationCode}Id"
    } else {
        relation.relationCode.toCollectionIdProperty()
    }
    val multiple: Boolean = !relation.relationKind.isReference()
    val optionsProperty: String = "${relation.relationCode}Options"
    val tree: LsiLowcodeTree? = targetModel.routeConfig
        ?.let { route -> route.tree?.takeIf { !multiple && "TREE" in route.enabledOperations } }
    val supportsOptions: Boolean = targetModel.routeConfig?.let { route ->
        "SIMPLE_LIST" in route.enabledOperations || tree != null
    } == true

    fun renderFormControl(): String {
        val label = relation.label.escapeHtml()
        return """
            |<el-col :span="12">
            |  <el-form-item label="$label" prop="$inputProperty">
            |${renderFormInput().prependIndent("    ")}
            |  </el-form-item>
            |</el-col>
        """.trimMargin().prependIndent("        ")
    }

    fun renderFormInput(): String {
        if (tree != null) {
            return """
                |<el-tree-select v-model="formData.$inputProperty" :data="$optionsProperty" :props="${optionsProperty}Props" :filter-node-method="${treeFilterName()}" check-strictly default-expand-all filterable clearable node-key="id" placeholder="请选择${relation.label.escapeHtml()}" />
            """.trimMargin()
        }
        val multipleBinding = if (multiple) " multiple" else ""
        return """
            |<el-select v-model="formData.$inputProperty" clearable filterable$multipleBinding placeholder="请选择${relation.label.escapeHtml()}">
            |  <el-option v-for="item in $optionsProperty" :key="item.id" :label="relationOptionLabel(item)" :value="item.id" />
            |</el-select>
        """.trimMargin()
    }

    fun renderColumn(): String = """
        |<el-table-column label="${relation.label.escapeHtml()}" min-width="120" show-overflow-tooltip>
        |  <template #default="scope">{{ relationDisplay(scope.row.${relation.relationCode}) }}</template>
        |</el-table-column>
    """.trimMargin().prependIndent("      ")

    fun renderInitialValue(): String = "$inputProperty: ${if (multiple) "[]" else "undefined"}"

    fun renderRule(): String =
        "$inputProperty: [{ required: true, message: '${relation.label.escapeTypescript()}不能为空', trigger: 'change' }]"

    fun renderNormalization(): String {
        val source = "formData.value.${relation.relationCode}"
        val fallback = if (multiple) {
            "Array.isArray($source) ? $source.map((item: RelationOption) => item.id) : []"
        } else {
            "$source?.id"
        }
        return "if (formData.value.$inputProperty == null) formData.value.$inputProperty = $fallback"
    }
}

internal fun resolveFrontendRelations(
    model: LowcodeModelMeta,
    modelsByCode: Map<String, LowcodeModelMeta>,
): List<FrontendRelation> {
    val modelsById = modelsByCode.values.associateBy(LowcodeModelMeta::id)
    return model.relations
        .sortedWith(compareBy(LowcodeRelationMeta::orderNo, LowcodeRelationMeta::relationCode))
        .mapNotNull { relation ->
            val target = relation.targetModelCode?.let(modelsByCode::get) ?: modelsById[relation.targetModelId]
            require(target != null || (!relation.formVisible && !relation.listVisible)) {
                "模型 ${model.modelCode} 的关联 ${relation.relationCode} 缺少目标模型"
            }
            target?.let { FrontendRelation(relation, it) }
        }
}

internal fun List<FrontendRelation>.editableForForm(): List<FrontendRelation> = filter { item ->
    item.relation.formVisible &&
        (item.relation.createWritable || item.relation.updateWritable) &&
        item.relation.relationKind != LowcodeRelationKind.ONE_TO_MANY &&
        item.supportsOptions
}

internal fun List<FrontendRelation>.renderFormValueTypes(): String {
    if (isEmpty()) return ""
    val properties = joinToString("\n") { item ->
        val relationType = if (item.multiple) "RelationOption[]" else "RelationOption"
        "  ${item.inputProperty}?: ${if (item.multiple) "EntityId[]" else "EntityId"}\n" +
            "  ${item.relation.relationCode}?: $relationType"
    }
    return """
        |interface RelationFormValues {
        |$properties
        |}
    """.trimMargin()
}

private fun String.toCollectionIdProperty(): String = when {
    endsWith("ies") -> dropLast(3) + "yIds"
    endsWith('s') -> dropLast(1) + "Ids"
    else -> this + "Ids"
}
