package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeTree

internal fun renderForm(
    model: LowcodeModelMeta,
    fields: List<LowcodeFieldMeta>,
    routePath: String,
    operations: Set<String>,
    tree: LsiLowcodeTree? = null,
): String {
    val controls = fields.joinToString("\n") { field -> field.renderFormControl(tree) }
    val mapFields = fields.filter { field -> field.normalizedFormControl() == "map" }
    val treeParentProperty = tree?.parentIdProperty
    val persistedFields = fields.filter { field -> field.fieldCode != treeParentProperty }
    val defaults = persistedFields.joinToString(",\n") { field -> "  ${field.fieldCode}: ${field.formInitialValue()}" }
    val rules = persistedFields.filter(LowcodeFieldMeta::required).joinToString(",\n") { field ->
        "  ${field.fieldCode}: [{ required: true, message: '${field.label.escapeTypescript()}不能为空', trigger: '${field.validationTrigger()}' }]"
    }
    val dictionaryImport = if (fields.any { field -> field.dictCode != null }) {
        "import { DICT_TYPE, ${dictionaryFunctions(fields).joinToString()} } from '@/utils/dict'\n"
    } else {
        ""
    }
    val customComponentImports = buildList {
        if (fields.any { field -> field.normalizedFormControl() in setOf("image-upload", "imageupload", "upload-image") }) {
            add("import { UploadImg } from '@/components/UploadFile'")
        }
        if (fields.any { field -> field.normalizedFormControl() in setOf("file-upload", "fileupload", "upload-file") }) {
            add("import { UploadFile } from '@/components/UploadFile'")
        }
        if (mapFields.isNotEmpty()) {
            add("import AMap from '@/components/Map/index.vue'")
        }
    }.joinToString("\n")
    val loadDetail = if ("GET" in operations) {
        """
        if (id !== undefined) {
          formLoading.value = true
          try {
            formData.value = await ${model.className}Api.get${model.className}(id)
          } finally {
            formLoading.value = false
          }
        }
        """.trimIndent().prependIndent("  ")
    } else {
        ""
    }
    val loadParentDetail = tree?.let {
        "  if (id !== undefined) parentId.value = findParentId(parentTreeRows.value, id)\n"
    }.orEmpty()
    val parentSync = tree?.let {
        """
        |if (savedId !== undefined) {
        |  await ${model.className}Api.changeParent${model.className}({
        |    nodeId: savedId,
        |    parentId: parentId.value ?? null,
        |  })
        |}
        |""".trimMargin()
    }.orEmpty()
    val submitBranches = when {
        "CREATE" in operations && "UPDATE" in operations -> """
            let savedId: number | undefined
            if (formType.value === 'create') {
              const created = await ${model.className}Api.create${model.className}(formData.value)
              savedId = created.id
              message.success(t('common.createSuccess'))
            } else {
              await ${model.className}Api.update${model.className}(formData.value)
              savedId = editingId.value
              message.success(t('common.updateSuccess'))
            }
        $parentSync
        """.trimIndent().prependIndent("    ")
        "CREATE" in operations -> """
            let savedId: number | undefined
            const created = await ${model.className}Api.create${model.className}(formData.value)
            savedId = created.id
            message.success(t('common.createSuccess'))
        $parentSync
        """.trimIndent().prependIndent("    ")
        else -> """
            let savedId: number | undefined
            await ${model.className}Api.update${model.className}(formData.value)
            savedId = editingId.value
            message.success(t('common.updateSuccess'))
        $parentSync
        """.trimIndent().prependIndent("    ")
    }
    val imports = "${dictionaryImport}${customComponentImports.takeIf(String::isNotBlank)?.plus("\n") ?: ""}import * as ${model.className}Api from '@/api${routePath.escapeTypescript()}'".trimEnd()
    val treeState = tree?.let { value -> renderParentTreeState(model, value) }.orEmpty()
    val loadParentTree = tree?.let { "  await loadParentTree()\n" }.orEmpty()
    val formDataType = if ("CREATE" in operations) {
        "Parameters<typeof ${model.className}Api.create${model.className}>[0]"
    } else {
        "Parameters<typeof ${model.className}Api.update${model.className}>[0]"
    }
    val customControlState = mapFields.joinToString("\n") { field ->
        "const ${field.fieldCode}MapRef = ref<{ form: ${model.className}FormData['${field.fieldCode}'] }>()"
    }
    val syncCustomControls = mapFields.joinToString("\n") { field ->
        "  formData.value.${field.fieldCode} = ${field.fieldCode}MapRef.value?.form ?? formData.value.${field.fieldCode}"
    }
    return """
        |<!-- generated by studio，请勿手工修改。 -->
        |<template>
        |  <Dialog
        |    v-model="dialogVisible"
        |    :close-on-click-modal="false"
        |    :title="dialogTitle"
        |    max-height="60vh"
        |    scroll
        |    width="min(760px, calc(100vw - 32px))"
        |  >
        |    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-position="top">
        |      <el-row class="!mx-0" :gutter="16">
        |$controls
        |      </el-row>
        |    </el-form>
        |    <template #footer>
        |      <el-button :disabled="formLoading" type="primary" @click="submitForm">确定</el-button>
        |      <el-button @click="dialogVisible = false">取消</el-button>
        |    </template>
        |  </Dialog>
        |</template>
        |
        |<script setup lang="ts">
        |$imports
        |
        |type ${model.className}FormData = $formDataType
        |
        |defineOptions({ name: '${model.className}Form' })
        |
        |const emit = defineEmits<{ success: [] }>()
        |const message = useMessage()
        |const { t } = useI18n()
        |const dialogVisible = ref(false)
        |const dialogTitle = ref('')
        |const formLoading = ref(false)
        |const formType = ref<'create' | 'update'>('create')
        |const editingId = ref<number>()
        |const formRef = ref()
        |const initialFormData = (): ${model.className}FormData => ({
        |$defaults
        |})
        |const formData = ref(initialFormData())
        |const formRules = reactive({
        |$rules
        |})
        |${customControlState.takeIf(String::isNotBlank).orEmpty()}
        |
        |$treeState
        |
        |const open = async (type: 'create' | 'update', id?: number) => {
        |  formType.value = type
        |  editingId.value = id
        |${tree?.let { "  parentId.value = undefined\n" }.orEmpty()}
        |  dialogTitle.value = type === 'create' ? '新增${model.name.escapeTypescript()}' : '修改${model.name.escapeTypescript()}'
        |  formData.value = initialFormData()
        |  dialogVisible.value = true
        |$loadParentTree
        |$loadDetail
        |$loadParentDetail
        |}
        |defineExpose({ open })
        |
        |const submitForm = async () => {
        |  const valid = await formRef.value?.validate()
        |  if (!valid) {
        |    return
        |  }
        |${syncCustomControls.takeIf(String::isNotBlank).orEmpty()}
        |  formLoading.value = true
        |  try {
        |$submitBranches
        |    dialogVisible.value = false
        |    emit('success')
        |  } finally {
        |    formLoading.value = false
        |  }
        |}
        |</script>
    """.trimMargin().lines().joinToString("\n") { line -> line.trimEnd() } + "\n"
}

private fun renderParentTreeState(model: LowcodeModelMeta, tree: LsiLowcodeTree): String = """
    |type ParentTreeNode = Awaited<ReturnType<typeof ${model.className}Api.get${model.className}Tree>>[number]
    |
    |const parentTreeRows = ref<ParentTreeNode[]>([])
    |const parentId = ref<number>()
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
    |    parentTreeRows.value = await ${model.className}Api.get${model.className}Tree()
    |  } finally {
    |    parentTreeLoading.value = false
    |  }
    |}
    |
    |const findParentId = (nodes: ParentTreeNode[], childId: number, parent?: number): number | undefined => {
    |  for (const node of nodes) {
    |    if (Number(node.id) === childId) {
    |      return parent
    |    }
    |    const result = findParentId(node.${tree.childrenProperty} ?? [], childId, Number(node.id))
    |    if (result !== undefined) {
    |      return result
    |    }
    |  }
    |  return undefined
    |}
""".trimMargin()
