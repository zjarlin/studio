package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta

internal fun renderDetail(
    model: LowcodeModelMeta,
    fields: List<LowcodeFieldMeta>,
    routePath: String,
): String {
    val visibleFields = fields.filter(LowcodeFieldMeta::listVisible).ifEmpty { fields }
    val items = visibleFields.joinToString("\n") { field -> field.renderDetailItem() }
    val dictionaryImport = if (visibleFields.any { field -> field.dictCode != null }) {
        "import { DICT_TYPE } from '@/utils/dict'\n"
    } else {
        ""
    }
    val dateImport = if (visibleFields.any(LowcodeFieldMeta::isTemporal)) {
        "import { formatDate } from '@/utils/formatTime'\n"
    } else {
        ""
    }
    val imports = "${dictionaryImport}${dateImport}import * as ${model.className}Api from '@/api${routePath.escapeTypescript()}'"

    return """
        |<!-- 由 Studio 首次生成，后续由业务代码维护。 -->
        |<template>
        |  <Dialog v-model="dialogVisible" title="查看${model.name.escapeHtml()}" width="760">
        |    <el-descriptions v-loading="loading" :column="2" border>
        |$items
        |    </el-descriptions>
        |  </Dialog>
        |</template>
        |
        |<script setup lang="ts">
        |$imports
        |
        |type ${model.className}Detail = Awaited<ReturnType<typeof ${model.className}Api.get${model.className}>>
        |
        |defineOptions({ name: '${model.className}Detail' })
        |
        |const dialogVisible = ref(false)
        |const loading = ref(false)
        |const detail = ref<${model.className}Detail>()
        |
        |const open = async (id: number) => {
        |  detail.value = undefined
        |  dialogVisible.value = true
        |  loading.value = true
        |  try {
        |    detail.value = await ${model.className}Api.get${model.className}(id)
        |  } finally {
        |    loading.value = false
        |  }
        |}
        |defineExpose({ open })
        |</script>
    """.trimMargin() + "\n"
}

private fun LowcodeFieldMeta.renderDetailItem(): String {
    val value = when {
        dictCode != null -> "<dict-tag :type=\"DICT_TYPE.${dictionaryConstant()}\" :value=\"detail?.$fieldCode\" />"
        isTemporal() -> "{{ detail?.$fieldCode ? formatDate(new Date(detail.$fieldCode)) : '-' }}"
        else -> "{{ detail?.$fieldCode ?? '-' }}"
    }
    return """
        |<el-descriptions-item label="${label.escapeHtml()}">
        |  $value
        |</el-descriptions-item>
    """.trimMargin().prependIndent("      ")
}
