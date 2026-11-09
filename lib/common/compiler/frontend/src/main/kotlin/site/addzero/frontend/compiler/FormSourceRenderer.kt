package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeTree

internal fun renderForm(
    model: LowcodeModelMeta,
    fields: List<LowcodeFieldMeta>,
    relations: List<FrontendRelation> = emptyList(),
    operations: Set<String>,
    tree: LsiLowcodeTree? = null,
    embedded: Boolean = false,
): String {
    val identifierBindings = resolveIdentifierBindings(model, fields)
    val mapBinding = resolveMapBinding(fields)
    val jsonBindings = fields.filter { field -> field.serialized && !field.usesJsonEditor() }.map(::JsonControlBinding)
    val jsonEditorBindings = fields.filter(LowcodeFieldMeta::usesJsonEditor).map(::JsonEditorControlBinding)
    val workspace = model.routeConfig?.detailWorkspace?.takeIf { embedded }
    val layout = workspace?.let { WorkspaceFormLayout(it, fields, relations, mapBinding?.fieldCodes.orEmpty()) }
    val jsonControls = fields.filter(LowcodeFieldMeta::serialized).map { field ->
        if (field.usesJsonEditor()) {
            JsonEditorControlBinding(field).renderControl()
        } else {
            JsonControlBinding(field).renderControl()
        }
    }.joinToString("\n")
    // 工作台把普通字段收进同一张栅格，只有 JSON 编辑器这类整块控件走独立行；
    // 普通弹窗表单仍按两列 el-col 排布。
    val controls = if (layout != null) {
        jsonControls
    } else {
        val scalarControls = fields
            .filterNot { field -> field.serialized || field.fieldCode in mapBinding?.fieldCodes.orEmpty() }
            .map { field -> field.renderFormControl(tree) }
        val relationControls = relations.map(FrontendRelation::renderFormControl)
        (scalarControls + relationControls + listOf(jsonControls))
            .filter(String::isNotBlank)
            .joinToString("\n")
    }
    val treeParentProperty = tree?.parentIdProperty
    val persistedFields = fields.filter { field -> field.fieldCode != treeParentProperty }
    val fieldDefaults = persistedFields.map { field -> "  ${field.fieldCode}: ${field.formInitialValue()}" }
    val relationDefaults = relations.map { relation -> "  ${relation.renderInitialValue()}" }
    val defaults = (fieldDefaults + relationDefaults).joinToString(",\n")
    val fieldRules = persistedFields
        .filter { field -> field.required && field.fieldCode !in mapBinding?.fieldCodes.orEmpty() }
        .map { field ->
            "  ${field.fieldCode}: [{ required: true, message: '${field.label.escapeTypescript()}不能为空', trigger: '${field.validationTrigger()}' }]"
        }
    val relationRules = relations.filter(FrontendRelation::formRequired)
        .map { relation -> "  ${relation.renderRule()}" }
    val rules = (fieldRules + relationRules).joinToString(",\n")
    val dictionaryImport = dictionaryFunctions(fields)
        .takeIf(Set<String>::isNotEmpty)
        ?.let { functions -> "import { ${functions.joinToString()} } from '@ui-kit/host'\n" }
        .orEmpty()
    val customComponentImports = buildList {
        if (identifierBindings.isNotEmpty()) add("import { pinyin } from 'pinyin-pro'")
        if (embedded) add("import { useWindowSize } from '@vueuse/core'")
        if (fields.any { field -> field.normalizedFormControl() in setOf("image-upload", "imageupload", "upload-image") }) {
            add("import { UploadImg } from '@ui-kit/components/UploadFile'")
        }
        if (fields.any { field -> field.normalizedFormControl() in setOf("file-upload", "fileupload", "upload-file") }) {
            add("import { UploadFile } from '@ui-kit/components/UploadFile'")
        }
        if (mapBinding != null) {
            add("import AMap from '@ui-kit/components/Map/index.vue'")
        }
        if (jsonEditorBindings.isNotEmpty()) {
            add("import Vue3Jsoneditor from 'v3-jsoneditor/src/Vue3Jsoneditor.vue'")
        }
        if (relations.isNotEmpty()) {
            add("import request from '@ui-kit/http'")
        }
    }.joinToString("\n")
    val loadDetail = if ("GET" in operations) {
        val relationNormalization = relations.joinToString("\n") { relation ->
            relation.renderNormalization().prependIndent("  ")
        }
        """
            |if (id !== undefined) {
            |  formData.value = { ...initialFormData(), ...${if (embedded) "(record ?? await ${model.className}Api.get${model.className}(id))" else "await ${model.className}Api.get${model.className}(id)"} }
            |$relationNormalization
            |}
        """.trimMargin().prependIndent("  ")
    } else {
        ""
    }
    val createFields = (persistedFields.filter { it.createWritable }.map { it.fieldCode } + relations.filter { it.relation.createWritable }.map { it.inputProperty }).distinct()
    val updateFields = (listOf("id") + persistedFields.filter { it.updateWritable }.map { it.fieldCode } + relations.filter { it.relation.updateWritable }.map { it.inputProperty }).distinct()
    val inputFields = "formType.value === 'create' ? [" + createFields.joinToString(", ") { "'${it.escapeTypescript()}'" } + "] : [" + updateFields.joinToString(", ") { "'${it.escapeTypescript()}'" } + "]"
    val temporalFields = persistedFields.filter(LowcodeFieldMeta::isTemporal)
    val normalizeDates = temporalFields.joinToString("\n") { field ->
        val property = field.fieldCode
        val instant = field.kotlinType.substringAfterLast('.').removeSuffix("?") in setOf("Instant", "OffsetDateTime", "ZonedDateTime")
        val normalized = if (instant) "new Date(formData.value.$property).toISOString()" else "String(formData.value.$property).replace(' ', 'T')"
        "  if ('$property' in input) input.$property = formData.value.$property ? $normalized : null"
    }
    val submitBranches = renderSubmitBranches(model, operations, tree, embedded)
    val imports = "${dictionaryImport}${customComponentImports.takeIf(String::isNotBlank)?.plus("\n") ?: ""}import * as ${model.className}Api from './${model.className}Api'".trimEnd()
    val treeState = tree?.let { value -> renderParentTreeState(model, value) }.orEmpty()
    val loadParentTree = tree?.let { "  await loadParentTree()\n" }.orEmpty()
    val parentDefaultArgument = if (tree == null) "" else ", defaultParentId?: EntityId"
    val apiFormDataType = if ("CREATE" in operations) {
        "Parameters<typeof ${model.className}Api.create${model.className}>[0]"
    } else {
        "Parameters<typeof ${model.className}Api.update${model.className}>[0]"
    }
    val formDataType = if (relations.isEmpty()) apiFormDataType else "$apiFormDataType & RelationFormValues"
    // 工作台是整页表单，地图直接摆在字段栅格下方并立即生效；折叠表单仍由弹窗自身控制。
    val mapControl = mapBinding?.renderControl().orEmpty()
    val customControlState = listOfNotNull(
        mapBinding?.renderState(),
        jsonBindings.joinToString("\n", transform = JsonControlBinding::renderState).takeIf(String::isNotBlank),
        renderJsonEditorState(jsonEditorBindings).takeIf(String::isNotBlank),
    ).joinToString("\n")
    val syncCustomControls = listOfNotNull(
        mapBinding?.renderSync(),
        jsonBindings.joinToString("\n", transform = JsonControlBinding::renderSync).takeIf(String::isNotBlank),
    ).joinToString("\n")
    val validateCustomControls = listOfNotNull(
        mapBinding?.renderValidation(),
        jsonEditorBindings.joinToString("\n", transform = JsonEditorControlBinding::renderValidation)
            .takeIf(String::isNotBlank),
    ).joinToString("\n")
    val loadCustomControls = jsonBindings.joinToString("\n", transform = JsonControlBinding::renderLoad)
    val resetCustomControls = jsonEditorBindings
        .joinToString("\n", transform = JsonEditorControlBinding::renderReset)
        .takeIf(String::isNotBlank)
        ?.plus("\n")
        .orEmpty()
    val relationState = relations.renderRelationState()
    val relationValueTypes = relations.renderFormValueTypes()
    val loadRelations = if (relations.isNotEmpty()) "  await loadRelationOptions()\n" else ""
    val body = layout?.render(controls, mapControl) ?: """
        |<el-row class="!mx-0" :gutter="16">
        |$controls
        |</el-row>
    """.trimMargin()
    val draftValues = buildList {
        addAll(jsonBindings.map { "${it.field.fieldCode}Json.value" })
        if (mapBinding != null) add("addressMapRef.value?.form")
    }
    val workspaceState = if (embedded) {
        workspaceFormState(workspace?.summaryColumns ?: 3, draftValues, layout?.hasReadOnlySummary == true, layout?.hasWideFields == true)
    } else {
        ""
    }
    val recordArgument = if (embedded) ", record?: Awaited<ReturnType<typeof ${model.className}Api.get${model.className}>>" else ""
    val containerStart = if (embedded) {
        """
            |  <section v-if="dialogVisible" class="generated-form--embedded">
            |    <header v-if="!readonly" class="generated-form__header">
            |      <strong v-if="showTitle">基本信息</strong>
            |      <div class="generated-form__actions">
            |        <el-button :disabled="!formReady" :loading="formLoading" type="primary" @click="submitForm">保存基本信息</el-button>
            |        <el-button :disabled="formLoading || !formReady" @click="resetForm">重置修改</el-button>
            |      </div>
            |    </header>
        """.trimMargin()
    } else {
        """
            |  <Dialog
            |    v-model="dialogVisible"
            |    :close-on-click-modal="false"
            |    :title="dialogTitle"
            |    max-height="60vh"
            |    scroll
            |    width="min(760px, calc(100vw - 32px))"
            |  >
        """.trimMargin()
    }
    val actions = if (embedded) {
        ""
    } else {
        """
            |    <template #footer>
            |      <el-button :disabled="formLoading" type="primary" @click="submitForm">确定</el-button>
            |      <el-button @click="dialogVisible = false">取消</el-button>
            |    </template>
        """.trimMargin()
    }
    val containerEnd = if (embedded) "  </section>" else "  </Dialog>"
    val emitDeclaration = if (embedded) {
        "const emit = defineEmits<{ success: [id: EntityId | undefined] }>()"
    } else {
        "const emit = defineEmits<{ success: [] }>()"
    }
    val emitSuccess = if (embedded) "emit('success', savedId)" else "emit('success')"
    val embeddedStyles = if (embedded) workspaceFormStyles() else ""
    return """
        |<!-- generated by studio，请勿手工修改。 -->
        |<template>
        |$containerStart
        |    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules"${if (embedded) " :disabled=\"readonly || formLoading || !formReady\"" else ""} label-position="top">
        |$body
        |    </el-form>
        |${if (layout == null) mapControl else ""}
        |$actions
        |$containerEnd
        |</template>
        |
        |<script setup lang="ts">
        |$imports
        |
        |type ${model.className}FormData = $formDataType
        |type EntityId = string | number
        |$relationValueTypes
        |
        |defineOptions({ name: '${model.className}Form' })
        |
        |$emitDeclaration
        |const message = useMessage()
        |const { t } = useI18n()
        |const dialogVisible = ref(false)
        |const dialogTitle = ref('')
        |const formLoading = ref(false)
        |const formType = ref<'create' | 'update'>('create')
        |const editingId = ref<EntityId>()
        |const formRef = ref()
        |const initialFormData = () => ({
        |$defaults
        |}) as ${model.className}FormData
        |const formData = ref(initialFormData())
        |const formRules = reactive({
        |$rules
        |})
        |${customControlState.takeIf(String::isNotBlank).orEmpty()}
        |${relationState.takeIf(String::isNotBlank).orEmpty()}
        |
        |${renderIdentifierState(identifierBindings)}
        |$workspaceState
        |$treeState
        |
        |const open = async (type: 'create' | 'update', id?: EntityId, defaults?: Partial<${model.className}FormData>$parentDefaultArgument$recordArgument) => {
        |${if (embedded) "  formReady.value = false" else ""}
        |  formLoading.value = true
        |${if (identifierBindings.isNotEmpty()) "  identifierSuppress.value = true" else ""}
        |  formType.value = type
        |  editingId.value = id
        |${tree?.let { "  parentId.value = defaultParentId\n" }.orEmpty()}
        |  dialogTitle.value = type === 'create' ? '新增${model.displayName.escapeTypescript()}' : '修改${model.displayName.escapeTypescript()}'
        |  formData.value = { ...initialFormData(), ...defaults }
        |${resetCustomControls}  dialogVisible.value = true
        |  try {
        |${loadRelations.prependIndent("  ")}
        |${loadParentTree.prependIndent("  ")}
        |${loadDetail.prependIndent("  ")}
        |${loadCustomControls.prependIndent("  ")}
        |${if (embedded) "    formReady.value = true" else ""}
        |  } finally {
        |${if (identifierBindings.isNotEmpty()) "    resetIdentifiers()\n    identifierSuppress.value = false" else ""}
        |    formLoading.value = false
        |    await nextTick()
        |    formRef.value?.clearValidate()
        |${if (embedded) "    await rememberDraft()" else ""}
        |  }
        |}
        |defineExpose({ open${if (embedded) ", beforeLeave" else ""} })
        |
        |
        |const submitForm = async () => {
        |  if (formLoading.value) return
        |${if (embedded) "  if (props.readonly || !formReady.value) return" else ""}
        |$syncCustomControls
        |$validateCustomControls
        |  const valid = await formRef.value?.validate().catch(() => false)
        |  if (!valid) {
        |${if (embedded) "    await nextTick()\n    formRef.value?.scrollToField(Object.keys(formRules).find((key) => formRef.value?.getField?.(key)?.validateState === 'error'))" else ""}
        |    return
        |  }
        |  const inputFields = $inputFields
        |  const input = Object.fromEntries(inputFields.map((key) => [key, formData.value[key]]))
        |$normalizeDates
        |  formLoading.value = true
        |  try {
        |$submitBranches
        |${if (embedded) "    editingId.value = savedId\n    formType.value = 'update'\n    formData.value.id = savedId\n    formLoading.value = false\n    await rememberDraft()" else "    dialogVisible.value = false"}
        |    $emitSuccess
        |  } finally {
        |    formLoading.value = false
        |  }
        |}
        |</script>
        |$embeddedStyles
    """.trimMargin().let { source ->
        identifierBindings.fold(source) { content, binding ->
            content.replace("v-model=\"formData.${binding.target}\"", "v-model=\"formData.${binding.target}\" @input=\"identifierManual.${binding.target} = true\"")
        }
    }.lines().joinToString("\n") { line -> line.trimEnd() }.trimEnd() + "\n"
}

private fun renderSubmitBranches(
    model: LowcodeModelMeta,
    operations: Set<String>,
    tree: LsiLowcodeTree?,
    embedded: Boolean,
): String {
    val tracksSavedId = tree != null || embedded
    val lines = buildList {
        if (tracksSavedId) add("let savedId: EntityId | undefined")
        when {
            "CREATE" in operations && "UPDATE" in operations -> {
                add("if (formType.value === 'create') {")
                if (tracksSavedId) {
                    add("  const created = await ${model.className}Api.create${model.className}(input)")
                    add("  savedId = created.id")
                } else {
                    add("  await ${model.className}Api.create${model.className}(input)")
                }
                add("  message.success(t('common.createSuccess'))")
                add("} else {")
                add("  await ${model.className}Api.update${model.className}(input)")
                if (tracksSavedId) add("  savedId = editingId.value")
                add("  message.success(t('common.updateSuccess'))")
                add("}")
            }

            "CREATE" in operations -> {
                if (tracksSavedId) {
                    add("const created = await ${model.className}Api.create${model.className}(input)")
                    add("savedId = created.id")
                } else {
                    add("await ${model.className}Api.create${model.className}(input)")
                }
                add("message.success(t('common.createSuccess'))")
            }

            else -> {
                add("await ${model.className}Api.update${model.className}(input)")
                if (tracksSavedId) add("savedId = editingId.value")
                add("message.success(t('common.updateSuccess'))")
            }
        }
        if (tree != null) {
            add("if (savedId !== undefined) {")
            add("  await ${model.className}Api.changeParent${model.className}({")
            add("    nodeId: savedId,")
            add("    parentId: parentId.value ?? null,")
            add("  })")
            add("}")
        }
    }
    return lines.joinToString("\n").prependIndent("    ")
}

private fun renderParentTreeState(model: LowcodeModelMeta, tree: LsiLowcodeTree): String = """
    |type ParentTreeNode = Awaited<ReturnType<typeof ${model.className}Api.get${model.className}Tree>>[number]
    |
    |const parentTreeRows = ref<ParentTreeNode[]>([])
    |const parentId = ref<EntityId>()
    |const parentTreeLoading = ref(false)
    |const parentTreeProps = { children: '${tree.childrenProperty}', label: '${tree.keywordProperty}' }
    |
    |const filterParentTreeNode = (value: string, data: ParentTreeNode) => {
    |  return !value || String(data.${tree.keywordProperty} ?? '').includes(value)
    |}
    |
    |const loadParentTree = async () => {
    |  parentTreeLoading.value = true
    |  try {
    |    const rows = await ${model.className}Api.get${model.className}Tree()
    |    if (editingId.value === undefined) {
    |      parentTreeRows.value = rows
    |    } else {
    |      parentId.value = findParentId(rows, editingId.value)
    |      parentTreeRows.value = excludeSubtree(rows, editingId.value)
    |    }
    |  } finally {
    |    parentTreeLoading.value = false
    |  }
    |}
    |
    |const findParentId = (nodes: ParentTreeNode[], childId: EntityId, parent?: EntityId): EntityId | undefined => {
    |  for (const node of nodes) {
    |    if (String(node.id) === String(childId)) {
    |      return parent
    |    }
    |    const result = findParentId(node.${tree.childrenProperty} ?? [], childId, node.id)
    |    if (result !== undefined) {
    |      return result
    |    }
    |  }
    |  return undefined
    |}
    |
    |const excludeSubtree = (nodes: ParentTreeNode[], excludedId: EntityId): ParentTreeNode[] => nodes
    |  .filter((node) => String(node.id) !== String(excludedId))
    |  .map((node) => ({ ...node, ${tree.childrenProperty}: excludeSubtree(node.${tree.childrenProperty} ?? [], excludedId) }))
""".trimMargin()

private fun List<FrontendRelation>.renderRelationState(): String {
    if (isEmpty()) return ""
    val treeRelations = filter { relation -> relation.tree != null }
    val lines = mutableListOf<String>()
    if (treeRelations.isNotEmpty()) {
        lines += "interface RelationTreeNode {"
        lines += "  id: EntityId"
        lines += "  name?: string"
        lines += "  children?: RelationTreeNode[]"
        lines += "}"
        lines += ""
    }
    lines += "interface RelationOption {"
    lines += "  id: EntityId"
    lines += "  name?: string"
    lines += "}"
    lines += ""
    forEach { relation ->
        val type = if (relation.tree != null) "RelationTreeNode" else "RelationOption"
        lines += "const ${relation.optionsProperty} = ref<$type[]>([])"
    }
    lines += "const relationOptionLabel = (item: RelationOption) => item.name ?? String(item.id)"
    treeRelations.forEach { relation ->
        val tree = requireNotNull(relation.tree)
        val keywordProperty = tree.keywordProperty.escapeTypescript()
        lines += ""
        lines += "const ${relation.optionsProperty}Props = { children: '${tree.childrenProperty.escapeTypescript()}', label: '$keywordProperty' }"
        lines += "const ${relation.treeFilterName()} = (value: string, data: RelationTreeNode) => {"
        lines += "  return !value || String(data.$keywordProperty ?? '').includes(value)"
        lines += "}"
    }
    val requests = joinToString(",\n") { relation ->
        val path = requireNotNull(relation.targetModel.routeConfig).path
        val suffix = if (relation.tree != null) "tree" else "simple-list"
        "    request.get({ url: '${path.escapeTypescript()}/$suffix' })"
    }
    val assignments = joinToString("\n") { relation ->
        "  ${relation.optionsProperty}.value = Array.isArray(${relation.optionsProperty}Result) ? ${relation.optionsProperty}Result : []"
    }
    val resultNames = joinToString(", ") { relation -> "${relation.optionsProperty}Result" }
    lines += ""
    lines += "const loadRelationOptions = async () => {"
    lines += "  const [$resultNames] = await Promise.all(["
    lines += requests
    lines += "  ])"
    lines += assignments
    lines += "}"
    return lines.joinToString("\n")
}

internal fun FrontendRelation.treeFilterName(): String =
    "filter${inputProperty.replaceFirstChar(Char::uppercaseChar)}TreeNode"
