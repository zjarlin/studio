package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeQueryOperator
import site.addzero.platform.lowcode.generator.LowcodeQueryValueType
import site.addzero.platform.lowcode.generator.LsiLowcodeTree

internal fun FrontendQueryField.renderQueryControl(formItemAttribute: String = ""): String {
    val field = field
    val displayLabel = label.escapeHtml()
    val property = parameterName
    val attribute = formItemAttribute.takeIf(String::isNotBlank)?.let { value -> " $value" }.orEmpty()
    val control = when {
        field.dictCode != null -> {
            val dictionaryFunction = field.dictionaryFunction()
            val dictionaryCode = requireNotNull(field.dictCode).escapeTypescript()
            """
            <el-select v-model="queryParams.$property" clearable placeholder="请选择$displayLabel">
              <el-option v-for="item in $dictionaryFunction('$dictionaryCode')" :key="item.value" :label="item.label" :value="item.value" />
            </el-select>
            """.trimIndent()
        }
        condition.operator in setOf(LowcodeQueryOperator.NULL_STATE, LowcodeQueryOperator.ZERO_STATE) -> """
            <el-select v-model="queryParams.$property" clearable placeholder="请选择$displayLabel">
              <el-option label="是" :value="1" />
              <el-option label="否" :value="0" />
            </el-select>
        """.trimIndent()
        field.isTemporal() && condition.valueType != LowcodeQueryValueType.SINGLE -> """
            <el-date-picker v-model="queryParams.$property" type="${field.dateRangePickerType()}" value-format="${field.dateValueFormat()}" start-placeholder="开始时间" end-placeholder="结束时间" />
        """.trimIndent()
        field.isTemporal() -> """
            <el-date-picker v-model="queryParams.$property" type="${field.datePickerType()}" value-format="${field.dateValueFormat()}" placeholder="请选择$displayLabel" />
        """.trimIndent()
        field.isBoolean() -> """
            <el-select v-model="queryParams.$property" clearable placeholder="请选择$displayLabel">
              <el-option label="是" :value="true" />
              <el-option label="否" :value="false" />
            </el-select>
        """.trimIndent()
        field.isNumber() -> "<el-input-number v-model=\"queryParams.$property\" controls-position=\"right\" />"
        else -> "<el-input v-model=\"queryParams.$property\" clearable placeholder=\"请输入$displayLabel\" @keyup.enter=\"handleQuery\" />"
    }
    val indentedControl = control.prependIndent("  ")
    return """
        |<el-form-item label="$displayLabel" prop="$property"$attribute>
        |$indentedControl
        |</el-form-item>
    """.trimMargin().prependIndent("      ")
}

internal fun LowcodeFieldMeta.renderColumn(): String = when {
    dictCode != null -> """
        |<el-table-column align="center" label="${label.escapeHtml()}" prop="$fieldCode" min-width="120">
        |  <template #default="scope"><dict-tag type="${requireNotNull(dictCode).escapeHtml()}" :value="scope.row.$fieldCode" /></template>
        |</el-table-column>
    """.trimMargin().prependIndent("      ")
    isTemporal() -> "<el-table-column align=\"center\" :formatter=\"dateFormatter\" label=\"${label.escapeHtml()}\" prop=\"$fieldCode\" width=\"180\" />".prependIndent("      ")
    fieldCode == "name" -> "<el-table-column label=\"${label.escapeHtml()}\" prop=\"$fieldCode\" min-width=\"240\" show-overflow-tooltip />".prependIndent("      ")
    else -> "<el-table-column label=\"${label.escapeHtml()}\" prop=\"$fieldCode\" min-width=\"120\" show-overflow-tooltip />".prependIndent("      ")
}

internal fun LowcodeFieldMeta.renderFormControl(tree: LsiLowcodeTree? = null): String {
    val label = label.escapeHtml()
    val control = renderFormInput(tree)
    val indentedControl = control.prependIndent("    ")
    return """
        |<el-col :span="12">
        |  <el-form-item label="$label" prop="$fieldCode">
        |$indentedControl
        |  </el-form-item>
        |</el-col>
    """.trimMargin().prependIndent("        ")
}

internal fun LowcodeFieldMeta.renderFormInput(tree: LsiLowcodeTree? = null): String {
    val label = label.escapeHtml()
    val controlName = normalizedFormControl()
    val valuePath = if (tree != null && fieldCode == tree.parentIdProperty) "parentId" else "formData.$fieldCode"
    return when {
        tree != null && fieldCode == tree.parentIdProperty ->
            "<el-tree-select v-model=\"$valuePath\" v-loading=\"parentTreeLoading\" :data=\"parentTreeRows\" :props=\"parentTreeProps\" :filter-node-method=\"filterParentTreeNode\" filterable clearable check-strictly node-key=\"id\" placeholder=\"请选择$label\" />"
        dictCode != null -> {
            val dictionaryFunction = dictionaryFunction()
            val dictionaryCode = requireNotNull(dictCode).escapeTypescript()
            """
            <el-select v-model="formData.$fieldCode" clearable placeholder="请选择$label">
              <el-option v-for="item in $dictionaryFunction('$dictionaryCode')" :key="item.value" :label="item.label" :value="item.value" />
            </el-select>
            """.trimIndent()
        }
        controlName == "textarea" || fieldCode in setOf("content", "description", "remark") ->
            "<el-input v-model=\"formData.$fieldCode\" :rows=\"4\" placeholder=\"请输入$label\" type=\"textarea\" />"
        controlName in setOf("date", "datetime") || isTemporal() ->
            "<el-date-picker v-model=\"formData.$fieldCode\" class=\"!w-100%\" type=\"${datePickerType()}\" value-format=\"${dateValueFormat()}\" placeholder=\"请选择$label\" />"
        controlName == "switch" || isBoolean() -> "<el-switch v-model=\"formData.$fieldCode\" />"
        controlName == "number" || isNumber() -> "<el-input-number v-model=\"formData.$fieldCode\" class=\"!w-100%\" controls-position=\"right\" />"
        controlName in setOf("image-upload", "imageupload", "upload-image") -> "<UploadImg v-model=\"formData.$fieldCode\" />"
        controlName in setOf("file-upload", "fileupload", "upload-file") -> "<UploadFile v-model=\"formData.$fieldCode\" :is-show-tip=\"false\" :limit=\"1\" />"
        else -> "<el-input v-model=\"formData.$fieldCode\" placeholder=\"请输入$label\" />"
    }
}

internal fun LowcodeFieldMeta.isTemporal(): Boolean {
    val type = kotlinType.substringAfterLast('.').removeSuffix("?")
    return type in setOf("Instant", "LocalDate", "LocalDateTime", "LocalTime", "OffsetDateTime", "ZonedDateTime")
}

private fun LowcodeFieldMeta.datePickerType(): String = when (temporalType()) {
    "LocalDate" -> "date"
    "LocalTime" -> "time"
    else -> "datetime"
}

private fun LowcodeFieldMeta.dateRangePickerType(): String = when (temporalType()) {
    "LocalDate" -> "daterange"
    "LocalTime" -> "timerange"
    else -> "datetimerange"
}

private fun LowcodeFieldMeta.dateValueFormat(): String = when (temporalType()) {
    "LocalDate" -> "YYYY-MM-DD"
    "LocalTime" -> "HH:mm:ss"
    else -> "YYYY-MM-DD HH:mm:ss"
}

private fun LowcodeFieldMeta.temporalType(): String = kotlinType.substringAfterLast('.').removeSuffix("?")

private fun LowcodeFieldMeta.isBoolean(): Boolean = kotlinType.substringAfterLast('.').removeSuffix("?") == "Boolean"

private fun LowcodeFieldMeta.isNumber(): Boolean {
    val type = kotlinType.substringAfterLast('.').removeSuffix("?")
    return type in setOf("Byte", "Short", "Int", "Float", "Double", "BigDecimal")
}

internal fun FrontendQueryField.initialValue(): String = when {
    condition.valueType != LowcodeQueryValueType.SINGLE -> "[]"
    field.isBoolean() || field.isNumber() || condition.operator in setOf(LowcodeQueryOperator.NULL_STATE, LowcodeQueryOperator.ZERO_STATE) -> "undefined"
    else -> "''"
}

internal fun LowcodeFieldMeta.formInitialValue(): String {
    val value = defaultValue?.trim()?.takeIf(String::isNotEmpty)
    return when {
        kotlinType.startsWith("List<") || kotlinType.startsWith("Set<") || kotlinType.endsWith("Array") -> "[]"
        serialized -> "undefined"
        isTemporal() && value == null -> "undefined"
        isBoolean() -> value?.toBooleanStrictOrNull()?.toString() ?: "false"
        isNumber() -> value?.takeIf { candidate -> candidate.toDoubleOrNull() != null } ?: "undefined"
        kotlinType.substringAfterLast('.').removeSuffix("?") in setOf("Long", "BigInteger") ->
            value?.removeSurrounding("\"")?.let { candidate -> "'${candidate.escapeTypescript()}'" } ?: "undefined"
        value != null -> "'${value.removeSurrounding("\"").escapeTypescript()}'"
        else -> "''"
    }
}

internal fun LowcodeFieldMeta.normalizedFormControl(): String = formControl.lowercase().replace('_', '-')

private fun LowcodeFieldMeta.dictionaryFunction(): String = if (isNumber()) "getIntDictOptions" else "getStrDictOptions"

internal fun LowcodeFieldMeta.validationTrigger(): String = if (dictCode != null || isBoolean()) "change" else "blur"

internal fun dictionaryFunctions(fields: List<LowcodeFieldMeta>): Set<String> = fields
    .filter { field -> field.dictCode != null }
    .mapTo(sortedSetOf(), LowcodeFieldMeta::dictionaryFunction)

internal fun String.escapeTypescript(): String = replace("\\", "\\\\").replace("'", "\\'")

internal fun String.escapeHtml(): String = replace("&", "&amp;")
    .replace("\"", "&quot;")
    .replace("<", "&lt;")
    .replace(">", "&gt;")
