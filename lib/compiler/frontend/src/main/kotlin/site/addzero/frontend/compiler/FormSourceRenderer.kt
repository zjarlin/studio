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
    val mapBinding = resolveMapBinding(fields)
    val jsonBindings = fields.filter { field -> field.serialized && !field.usesJsonEditor() }.map(::JsonControlBinding)
    val jsonEditorBindings = fields.filter(LowcodeFieldMeta::usesJsonEditor).map(::JsonEditorControlBinding)
    val scalarControls = fields
        .filterNot { field -> field.serialized || field.fieldCode in mapBinding?.fieldCodes.orEmpty() }
        .map { field -> field.renderFormControl(tree) }
    val relationControls = relations.map(FrontendRelation::renderFormControl)
    val jsonControls = fields.filter(LowcodeFieldMeta::serialized).map { field ->
        if (field.usesJsonEditor()) {
            JsonEditorControlBinding(field).renderControl()
        } else {
            JsonControlBinding(field).renderControl()
        }
    }
    val controls = (scalarControls + relationControls + jsonControls).joinToString("\n")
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
        ?.let { functions -> "import { ${functions.joinToString()} } from '@/utils/dict'\n" }
        .orEmpty()
    val customComponentImports = buildList {
        if (fields.any { field -> field.normalizedFormControl() in setOf("image-upload", "imageupload", "upload-image") }) {
            add("import { UploadImg } from '@/components/UploadFile'")
        }
        if (fields.any { field -> field.normalizedFormControl() in setOf("file-upload", "fileupload", "upload-file") }) {
            add("import { UploadFile } from '@/components/UploadFile'")
        }
        if (mapBinding != null) {
            add("import AMap from '@/components/Map/index.vue'")
        }
        if (jsonEditorBindings.isNotEmpty()) {
            add("import Vue3Jsoneditor from 'v3-jsoneditor/src/Vue3Jsoneditor.vue'")
        }
        if (relations.isNotEmpty()) {
            add("import request from '@/config/axios'")
        }
    }.joinToString("\n")
    val loadDetail = if ("GET" in operations) {
        val relationNormalization = relations.joinToString("\n") { relation ->
            relation.renderNormalization().prependIndent("    ")
        }
        """
            |if (id !== undefined) {
            |  formLoading.value = true
            |  try {
            |    formData.value = { ...initialFormData(), ...await ${model.className}Api.get${model.className}(id) }
            |$relationNormalization
            |  } finally {
            |    formLoading.value = false
            |  }
            |}
        """.trimMargin().prependIndent("  ")
    } else {
        ""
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
    val containerStart = if (embedded) {
        """
            |  <section v-if="dialogVisible" class="generated-form--embedded">
            |    <header class="generated-form__header">
            |      <strong>基本信息</strong>
            |      <div class="generated-form__actions">
            |        <el-button :disabled="formLoading" type="primary" @click="submitForm">保存</el-button>
            |        <el-button @click="cancelForm">取消</el-button>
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
        "const emit = defineEmits<{ success: [id: EntityId | undefined]; cancel: [] }>()"
    } else {
        "const emit = defineEmits<{ success: [] }>()"
    }
    val emitSuccess = if (embedded) "emit('success', savedId)" else "emit('success')"
    val cancelState = if (embedded) {
        """
            |const cancelForm = () => {
            |  dialogVisible.value = false
            |  emit('cancel')
            |}
        """.trimMargin()
    } else {
        ""
    }
    val embeddedStyles = if (embedded) {
        """
            |<style scoped>
            |.generated-form--embedded {
            |  padding: 16px;
            |  border: 1px solid var(--el-border-color-light);
            |}
            |
            |.generated-form__header {
            |  display: flex;
            |  align-items: center;
            |  justify-content: space-between;
            |  margin-bottom: 16px;
            |}
            |
            |.generated-form__actions {
            |  display: flex;
            |  gap: 8px;
            |}
            |</style>
        """.trimMargin()
    } else {
        ""
    }
    return """
        |<!-- generated by studio，请勿手工修改。 -->
        |<template>
        |$containerStart
        |    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-position="top">
        |      <el-row class="!mx-0" :gutter="16">
        |$controls
        |      </el-row>
        |    </el-form>
        |$mapControl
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
        |$treeState
        |
        |const open = async (type: 'create' | 'update', id?: EntityId, defaults?: Partial<${model.className}FormData>$parentDefaultArgument) => {
        |  formType.value = type
        |  editingId.value = id
        |${tree?.let { "  parentId.value = defaultParentId\n" }.orEmpty()}
        |  dialogTitle.value = type === 'create' ? '新增${model.name.escapeTypescript()}' : '修改${model.name.escapeTypescript()}'
        |  formData.value = { ...initialFormData(), ...defaults }
        |${resetCustomControls}  dialogVisible.value = true
        |$loadRelations
        |$loadParentTree
        |$loadDetail
        |$loadCustomControls
        |}
        |defineExpose({ open })
        |
        |$cancelState
        |
        |const submitForm = async () => {
        |$syncCustomControls
        |$validateCustomControls
        |  const valid = await formRef.value?.validate()
        |  if (!valid) {
        |    return
        |  }
        |  formLoading.value = true
        |  try {
        |$submitBranches
        |    dialogVisible.value = false
        |    $emitSuccess
        |  } finally {
        |    formLoading.value = false
        |  }
        |}
        |</script>
        |$embeddedStyles
    """.trimMargin().lines().joinToString("\n") { line -> line.trimEnd() }.trimEnd() + "\n"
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
                    add("  const created = await ${model.className}Api.create${model.className}(formData.value)")
                    add("  savedId = created.id")
                } else {
                    add("  await ${model.className}Api.create${model.className}(formData.value)")
                }
                add("  message.success(t('common.createSuccess'))")
                add("} else {")
                add("  await ${model.className}Api.update${model.className}(formData.value)")
                if (tracksSavedId) add("  savedId = editingId.value")
                add("  message.success(t('common.updateSuccess'))")
                add("}")
            }

            "CREATE" in operations -> {
                if (tracksSavedId) {
                    add("const created = await ${model.className}Api.create${model.className}(formData.value)")
                    add("savedId = created.id")
                } else {
                    add("await ${model.className}Api.create${model.className}(formData.value)")
                }
                add("message.success(t('common.createSuccess'))")
            }

            else -> {
                add("await ${model.className}Api.update${model.className}(formData.value)")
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
    val optionStates = joinToString("\n") { relation ->
        "const ${relation.optionsProperty} = ref<RelationOption[]>([])"
    }
    val requests = joinToString(",\n") { relation ->
        val path = requireNotNull(relation.targetModel.routeConfig).path
        "    request.get({ url: '${path.escapeTypescript()}/simple-list' })"
    }
    val assignments = joinToString("\n") { relation ->
        "  ${relation.optionsProperty}.value = Array.isArray(${relation.optionsProperty}Result) ? ${relation.optionsProperty}Result : []"
    }
    val resultNames = joinToString(", ") { relation -> "${relation.optionsProperty}Result" }
    return """
        |interface RelationOption {
        |  id: EntityId
        |  name?: string
        |}
        |
        |$optionStates
        |const relationOptionLabel = (item: RelationOption) => item.name ?? String(item.id)
        |
        |const loadRelationOptions = async () => {
        |  const [$resultNames] = await Promise.all([
        |$requests
        |  ])
        |$assignments
        |}
    """.trimMargin()
}
