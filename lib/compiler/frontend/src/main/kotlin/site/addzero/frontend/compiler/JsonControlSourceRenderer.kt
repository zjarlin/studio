package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta

internal data class JsonControlBinding(
    val field: LowcodeFieldMeta,
) {
    private val stateProperty = "${field.fieldCode}Json"

    fun renderControl(): String = """
        |<el-col :span="24">
        |  <el-form-item label="${field.label.escapeHtml()}">
        |    <el-input v-model="$stateProperty" :rows="5" placeholder="请输入 JSON" type="textarea" />
        |  </el-form-item>
        |</el-col>
    """.trimMargin().prependIndent("        ")

    fun renderState(): String = "const $stateProperty = ref('')"

    fun renderLoad(): String =
        "  $stateProperty.value = formData.value.${field.fieldCode} == null ? '' : JSON.stringify(formData.value.${field.fieldCode}, null, 2)"

    fun renderSync(): String {
        val requiredCheck = if (field.required) {
            """
            |  if (!$stateProperty.value.trim()) {
            |    message.error('${field.label.escapeTypescript()}不能为空')
            |    return
            |  }
            """.trimMargin()
        } else {
            ""
        }
        return """
        |$requiredCheck
        |  try {
        |    formData.value.${field.fieldCode} = $stateProperty.value.trim() ? JSON.parse($stateProperty.value) : undefined
        |  } catch {
        |    message.error('${field.label.escapeTypescript()}必须是有效 JSON')
        |    return
        |  }
        """.trimMargin()
    }
}
