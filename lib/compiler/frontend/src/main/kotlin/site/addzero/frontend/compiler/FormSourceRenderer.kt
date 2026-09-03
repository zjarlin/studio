package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta

internal fun renderForm(
    model: LowcodeModelMeta,
    fields: List<LowcodeFieldMeta>,
    routePath: String,
    operations: Set<String>,
): String {
    val controls = fields.joinToString("\n") { field -> field.renderFormControl() }
    val defaults = fields.joinToString(",\n") { field -> "  ${field.fieldCode}: ${field.formInitialValue()}" }
    val rules = fields.filter(LowcodeFieldMeta::required).joinToString(",\n") { field ->
        "  ${field.fieldCode}: [{ required: true, message: '${field.label.escapeTypescript()}不能为空', trigger: '${field.validationTrigger()}' }]"
    }
    val dictionaryImport = if (fields.any { field -> field.dictCode != null }) {
        "import { DICT_TYPE, ${dictionaryFunctions(fields).joinToString()} } from '@/utils/dict'\n"
    } else {
        ""
    }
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
    val submitBranches = when {
        "CREATE" in operations && "UPDATE" in operations -> """
            if (formType.value === 'create') {
              await ${model.className}Api.create${model.className}(formData.value)
              message.success(t('common.createSuccess'))
            } else {
              await ${model.className}Api.update${model.className}(formData.value)
              message.success(t('common.updateSuccess'))
            }
        """.trimIndent().prependIndent("    ")
        "CREATE" in operations -> """
            await ${model.className}Api.create${model.className}(formData.value)
            message.success(t('common.createSuccess'))
        """.trimIndent().prependIndent("    ")
        else -> """
            await ${model.className}Api.update${model.className}(formData.value)
            message.success(t('common.updateSuccess'))
        """.trimIndent().prependIndent("    ")
    }
    val imports = "${dictionaryImport}import * as ${model.className}Api from '@/api${routePath.escapeTypescript()}'".trimEnd()
    val formDataType = if ("CREATE" in operations) {
        "Parameters<typeof ${model.className}Api.create${model.className}>[0]"
    } else {
        "Parameters<typeof ${model.className}Api.update${model.className}>[0]"
    }
    return """
        |<!-- 由 Studio 首次生成，后续由业务代码维护。 -->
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
        |      <el-row :gutter="16">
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
        |const formRef = ref()
        |const initialFormData = (): ${model.className}FormData => ({
        |$defaults
        |})
        |const formData = ref(initialFormData())
        |const formRules = reactive({
        |$rules
        |})
        |
        |const open = async (type: 'create' | 'update', id?: number) => {
        |  formType.value = type
        |  dialogTitle.value = type === 'create' ? '新增${model.name.escapeTypescript()}' : '修改${model.name.escapeTypescript()}'
        |  formData.value = initialFormData()
        |  dialogVisible.value = true
        |$loadDetail
        |}
        |defineExpose({ open })
        |
        |const submitForm = async () => {
        |  const valid = await formRef.value?.validate()
        |  if (!valid) {
        |    return
        |  }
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
    """.trimMargin() + "\n"
}
