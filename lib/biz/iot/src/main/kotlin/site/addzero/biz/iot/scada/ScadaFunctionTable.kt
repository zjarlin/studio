package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

internal const val FUNCTION_TABLE_COLUMNS = 6

/**
 * 函数点表列顺序：标识、名称、参数、返回类型、函数体、参数类型。
 * 参数用逗号分隔的标识符；参数类型写成 `名称:类型`（逗号分隔），留空表示不检查；
 * 函数体必须单行，多行函数体请在函数编辑器里维护。
 */
internal val FUNCTION_TABLE_HEADER = listOf("标识", "名称", "参数", "返回类型", "函数体", "参数类型")

/** 解析函数点表；返回类型留空按 number 处理，参数与函数体交给同一份函数校验。 */
internal fun parseFunctionTable(text: String, allowEmpty: Boolean = false): ScadaTableIssues {
    val issues = ScadaTableIssues()
    eachTableRow(text, issues) { line, cells -> functionRow(line, cells, issues) }
    if (issues.rows.isEmpty() && issues.list.isEmpty() && !allowEmpty) {
        throw ValidationException("点表没有可识别的函数行")
    }
    return issues
}

private fun functionRow(line: Int, cells: List<String>, issues: ScadaTableIssues) {
    if (cells.size > FUNCTION_TABLE_COLUMNS * 2) {
        issues.add(line, null, "列数超出点表格式，最多 $FUNCTION_TABLE_COLUMNS 列")
        return
    }
    val code = cells.getOrNull(0)?.trim().orEmpty()
    val name = cells.getOrNull(1)?.trim().orEmpty()
    if (code.isEmpty()) {
        issues.add(line, null, "缺少函数标识")
        return
    }
    if (name.isEmpty()) {
        issues.add(line, code, "缺少函数名称")
        return
    }
    val params = cells.getOrNull(2)?.trim().orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() }
    val returns = cells.getOrNull(3)?.trim().orEmpty().ifEmpty { "number" }
    val body = cells.getOrNull(4)?.trim().orEmpty()
    val typesCell = cells.getOrNull(5)?.trim().orEmpty()
    if (body.isEmpty()) {
        issues.add(line, code, "函数体不能为空")
        return
    }
    val paramTypes = if (typesCell.isEmpty()) emptyMap() else parseFunctionParameterTypes(typesCell, code, issues, line)
    if (paramTypes == null) {
        return
    }
    val content = buildMap<String, Any?> {
        put("params", params)
        put("body", body)
        put("returns", returns)
        // 只有显式写出类型契约时才落库，留空与省略等价，不产生无意义差异。
        if (paramTypes.isNotEmpty()) put("paramTypes", paramTypes)
    }
    val failure = runCatching {
        validateHeader(code, name, "FUNCTION")
        validateResource("FUNCTION", content)
    }.exceptionOrNull()
    if (failure != null) {
        issues.add(line, code, failure.message ?: "函数定义不合法")
        return
    }
    issues.rows += ScadaTableRow(line, code, name, content)
}

/**
 * 解析参数类型列：`x:number, tag:string`；键必须落在同名参数上，类型只接受三基本类型。
 * 返回 null 表示该行已被判定为无效并记录了问题。
 */
private fun parseFunctionParameterTypes(
    text: String,
    code: String,
    issues: ScadaTableIssues,
    line: Int,
): Map<String, String>? {
    val declared = linkedMapOf<String, String>()
    for (entry in text.split(',').map { it.trim() }.filter { it.isNotEmpty() }) {
        val parts = entry.split(':', limit = 2)
        val name = parts[0].trim()
        val type = parts.getOrNull(1)?.trim()?.lowercase().orEmpty()
        if (name.isEmpty() || type.isEmpty()) {
            issues.add(line, code, "参数类型应写成 参数:类型")
            return null
        }
        if (type !in setOf("number", "string", "boolean")) {
            issues.add(line, code, "函数参数类型只支持 number、string 或 boolean")
            return null
        }
        if (declared.put(name, type) != null) {
            issues.add(line, code, "参数类型在点表中重复：$name")
            return null
        }
    }
    return declared
}

/** 生成函数点表计划：校验重名与容量，按当前项目函数判定新增、修改或未变化。 */
internal fun planFunctionTable(text: String, existing: List<ScadaAsset>, revision: String, deleteMissing: Boolean = false): ScadaTablePlan {
    val parsed = parseFunctionTable(text, allowEmpty = deleteMissing)
    val issues = parsed.list.toMutableList()
    val functions = existing.filter { it.kind == "FUNCTION" }.associateBy { it.code }
    // 与单项保存一致：画面另有命名空间，变量、函数与大屏共用标识。
    val others = existing.filter { it.kind != "FUNCTION" && it.kind != "SCREEN" }.map { it.code }.toSet()
    val seen = mutableSetOf<String>()
    var creates = 0
    var updates = 0
    var unchanged = 0
    var invalid = 0
    val rows = mutableListOf<ScadaTableRowPlan>()
    for (item in parsed.rows) {
        var action = "INVALID"
        when {
            !seen.add(item.code) -> issues += ScadaTableIssue(item.line, item.code, "标识在点表中重复")
            item.code in others -> issues += ScadaTableIssue(item.line, item.code, "标识与当前项目的变量或大屏重名")
            else -> {
                val current = functions[item.code]
                action = when {
                    current == null -> { creates += 1; "CREATE" }
                    sameAsset(item.name, current, item) -> { unchanged += 1; "UNCHANGED" }
                    else -> { updates += 1; "UPDATE" }
                }
            }
        }
        if (action == "INVALID") {
            invalid += 1
        }
        rows += ScadaTableRowPlan(item.line, item.code, item.name, action)
    }
    val capacity = existing.count { it.kind == "VARIABLE" || it.kind == "FUNCTION" } + creates
    if (capacity > 1000) {
        issues += ScadaTableIssue(0, null, "一个项目最多保存 1000 个变量与函数")
    }
    val deleted = missingFunctionRows(parsed, existing, rows, issues, deleteMissing)
    return ScadaTablePlan(revision, rows, issues, creates, updates, unchanged, deleted, invalid, issues.isEmpty() && rows.isNotEmpty())
}

/** 函数点表的删除语义与变量一致：仍被表达式或函数体引用的函数不进入删除计划。 */
private fun missingFunctionRows(
    parsed: ScadaTableIssues,
    existing: List<ScadaAsset>,
    rows: MutableList<ScadaTableRowPlan>,
    issues: MutableList<ScadaTableIssue>,
    deleteMissing: Boolean,
): Int {
    if (!deleteMissing) {
        return 0
    }
    val kept = parsed.rows.map { it.code }.toSet()
    val missing = existing.filter { it.kind == "FUNCTION" && it.code !in kept }
    if (missing.isEmpty()) {
        return 0
    }
    val survivors = parsed.rows.map { ScadaAsset("draft:${it.code}", it.code, it.name, "FUNCTION", "0", it.content) }
    val others = existing.filter { it.kind != "FUNCTION" }
    var deleted = 0
    for (asset in missing.sortedBy { it.code }) {
        val users = (others + survivors).filter { references(it, asset) }
        if (users.isNotEmpty()) {
            issues += ScadaTableIssue(0, asset.code, "函数仍被引用，未列入删除：${users.joinToString("、") { it.name }.take(120)}")
            continue
        }
        rows += ScadaTableRowPlan(0, asset.code, asset.name, "DELETE")
        deleted += 1
    }
    return deleted
}

/** 导出为可再次导入的函数点表；多行函数体明确拒绝而不是静默改写。 */
internal fun exportFunctionTable(assets: List<ScadaAsset>): String {
    val rows = assets.filter { it.kind == "FUNCTION" }.sortedBy { it.code }
    val lines = mutableListOf(FUNCTION_TABLE_HEADER.joinToString("\t") { escapeCell(it, '\t') })
    for (asset in rows) {
        val content = asset.content
        val params = (content["params"] as? List<*>)?.joinToString(", ") { it.toString() }.orEmpty()
        val body = content["body"]?.toString().orEmpty()
        val types = (content["paramTypes"] as? Map<*, *>)
            ?.entries?.joinToString(", ") { (key, value) -> "$key:$value" }.orEmpty()
        if (body.contains('\n') || body.contains('\r')) {
            throw ValidationException("函数 ${asset.code} 的函数体含换行，无法导出为点表，请在函数编辑器中处理")
        }
        val cells = listOf(
            asset.code,
            asset.name,
            params,
            content["returns"]?.toString().orEmpty(),
            body,
            types,
        )
        lines += cells.joinToString("\t") { escapeCell(it, '\t') }
    }
    return lines.joinToString("\n") + "\n"
}
