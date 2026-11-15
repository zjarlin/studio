package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

internal const val VARIABLE_TABLE_COLUMNS = 26

/** 变量点表列顺序；导出写表头，导入识别同名表头后跳过。末尾是归档配置、位号工程属性、告警限、换算与接口取值。 */
internal val VARIABLE_TABLE_HEADER = listOf("标识", "名称", "类型", "来源", "值/表达式", "设备", "点位", "有效秒数", "归档", "死区", "归档周期(秒)", "保留天数", "单位", "小数位", "量程下限", "量程上限", "说明", "低低限", "低限", "高限", "高高限", "告警等级", "换算系数", "换算偏移", "接口", "取值路径")

internal val VARIABLE_TABLE_TYPE_ALIASES = mapOf(
    "" to "number", "number" to "number", "数值" to "number", "数字" to "number",
    "string" to "string", "文本" to "string", "字符串" to "string",
    "boolean" to "boolean", "布尔" to "boolean", "开关" to "boolean",
)

internal val VARIABLE_TABLE_SOURCE_ALIASES = mapOf(
    "" to "INTERNAL", "internal" to "INTERNAL", "内部" to "INTERNAL", "内部变量" to "INTERNAL",
    "device" to "DEVICE", "设备" to "DEVICE", "设备变量" to "DEVICE", "点位" to "DEVICE",
    "api" to "API", "接口" to "API", "接口变量" to "API", "接口取值" to "API",
    "expression" to "EXPRESSION", "expr" to "EXPRESSION", "计算" to "EXPRESSION", "计算变量" to "EXPRESSION",
)

internal val VARIABLE_TABLE_ARCHIVE_ALIASES = mapOf(
    "" to true, "true" to true, "1" to true, "是" to true, "开启" to true, "归档" to true,
    "false" to false, "0" to false, "否" to false, "关闭" to false, "不归档" to false,
)

/**
 * 解析变量点表；类型与来源接受中英文别名，归档配置默认按旧行为取值。
 * `allowEmpty` 只在点表用于“删除缺失项”时打开：空表表示把当前位号全部交给删除计划判断。
 */
internal fun parseVariableTable(text: String, allowEmpty: Boolean = false): ScadaTableIssues {
    val issues = ScadaTableIssues()
    eachTableRow(text, issues) { line, cells -> variableRow(line, cells, issues) }
    if (issues.rows.isEmpty() && issues.list.isEmpty() && !allowEmpty) {
        throw ValidationException("点表没有可识别的变量行")
    }
    return issues
}

private fun variableRow(line: Int, cells: List<String>, issues: ScadaTableIssues) {
    if (cells.size > VARIABLE_TABLE_COLUMNS * 2) {
        issues.add(line, null, "列数超出点表格式，最多 $VARIABLE_TABLE_COLUMNS 列")
        return
    }
    val code = cells.getOrNull(0)?.trim().orEmpty()
    val name = cells.getOrNull(1)?.trim().orEmpty()
    if (code.isEmpty()) {
        issues.add(line, null, "缺少变量标识")
        return
    }
    if (name.isEmpty()) {
        issues.add(line, code, "缺少变量名称")
        return
    }
    val expected = cells.getOrNull(2)?.trim().orEmpty()
    val type = VARIABLE_TABLE_TYPE_ALIASES[expected.lowercase()]
    if (type == null) {
        issues.add(line, code, "类型应为 number、string 或 boolean")
        return
    }
    val expectedSource = cells.getOrNull(3)?.trim().orEmpty()
    val source = VARIABLE_TABLE_SOURCE_ALIASES[expectedSource.lowercase()]
    if (source == null) {
        issues.add(line, code, "来源应为内部、设备、计算或接口")
        return
    }
    val value = cells.getOrNull(4)?.trim().orEmpty()
    val content = mutableMapOf<String, Any?>("type" to type, "source" to source)
    when (source) {
        "INTERNAL" -> {
            val parsed = internalValue(type, value)
            if (parsed == null) {
                issues.add(line, code, "内部变量的值需与声明类型一致")
                return
            }
            content["value"] = parsed
        }
        "DEVICE" -> {
            val deviceId = cells.getOrNull(5)?.trim().orEmpty()
            val key = cells.getOrNull(6)?.trim().orEmpty()
            if (deviceId.isEmpty() || key.isEmpty()) {
                issues.add(line, code, "设备变量需同时填写设备标识与点位标识")
                return
            }
            val seconds = cells.getOrNull(7)?.trim().orEmpty()
            val maxAgeMillis = if (seconds.isEmpty()) 30000L else seconds.toLongOrNull()?.times(1000)
            if (maxAgeMillis == null || maxAgeMillis !in 1000..3600000) {
                issues.add(line, code, "有效秒数应为 1 至 3600 的整数")
                return
            }
            content["deviceId"] = deviceId
            content["key"] = key
            content["maxAgeMillis"] = maxAgeMillis
        }
        "API" -> {
            val api = cells.getOrNull(24)?.trim().orEmpty()
            val path = cells.getOrNull(25)?.trim().orEmpty()
            if (api.isEmpty() || path.isEmpty()) {
                issues.add(line, code, "接口变量需同时填写接口标识与取值路径")
                return
            }
            val seconds = cells.getOrNull(7)?.trim().orEmpty()
            val maxAgeMillis = if (seconds.isEmpty()) 30000L else seconds.toLongOrNull()?.times(1000)
            if (maxAgeMillis == null || maxAgeMillis !in 1000..3600000) {
                issues.add(line, code, "有效秒数应为 1 至 3600 的整数")
                return
            }
            content["api"] = api
            content["path"] = path
            content["maxAgeMillis"] = maxAgeMillis
        }
        else -> {
            if (value.isEmpty()) {
                issues.add(line, code, "计算变量需填写表达式")
                return
            }
            content["expression"] = value
        }
    }
    val archiveCell = cells.getOrNull(8)?.trim()
    // 旧格式没有归档四列，缺列与留空都按“归档”处理，保持向后兼容。
    val archived = if (archiveCell.isNullOrEmpty()) true else VARIABLE_TABLE_ARCHIVE_ALIASES[archiveCell.lowercase()]
    if (archived == null) {
        issues.add(line, code, "归档开关应为 是 或 否")
        return
    }
    val deadbandCell = cells.getOrNull(9)?.trim().orEmpty()
    val deadband = if (deadbandCell.isEmpty()) null else deadbandCell.toDoubleOrNull()
    if (deadbandCell.isNotEmpty() && deadband == null) {
        issues.add(line, code, "归档死区应为数值")
        return
    }
    val intervalCell = cells.getOrNull(10)?.trim().orEmpty()
    val interval = if (intervalCell.isEmpty()) null else intervalCell.toDoubleOrNull()
    if (intervalCell.isNotEmpty() && interval == null) {
        issues.add(line, code, "归档周期应为整数秒")
        return
    }
    val retentionCell = cells.getOrNull(11)?.trim().orEmpty()
    val retention = if (retentionCell.isEmpty()) null else retentionCell.toDoubleOrNull()
    if (retentionCell.isNotEmpty() && retention == null) {
        issues.add(line, code, "保留天数应为整数")
        return
    }
    // 只在非默认配置时写入 history 块；填了的列交给同一份校验判定范围与变量类型。
    if (!archived || deadband != null || interval != null || retention != null) {
        content["history"] = buildMap<String, Any?> {
            put("enabled", archived)
            deadband?.let { put("deadband", it) }
            // 整数保持整数形态，避免与后台保存的数值产生无意义的类型差异。
            interval?.let { put("intervalSeconds", if (it == Math.floor(it)) it.toLong() else it) }
            retention?.let { put("retentionDays", if (it == Math.floor(it)) it.toLong() else it) }
        }
    }
    engineeringRow(line, cells, code, content, issues) ?: return
    alarmRow(line, cells, code, content, issues) ?: return
    val failure = runCatching {
        validateHeader(code, name, "VARIABLE")
        validateResource("VARIABLE", content)
    }.exceptionOrNull()
    if (failure != null) {
        issues.add(line, code, failure.message ?: "变量定义不合法")
        return
    }
    issues.rows += ScadaTableRow(line, code, name, content)
}

/**
 * 告警限列（低低限、低限、高限、高高限、告警等级）；全部留空表示不配置告警。
 * 返回 null 表示该行已被判定为无效并记录了问题。
 */
private fun alarmRow(line: Int, cells: List<String>, code: String, content: MutableMap<String, Any?>, issues: ScadaTableIssues): Unit? {
    val loloCell = cells.getOrNull(17)?.trim().orEmpty()
    val loCell = cells.getOrNull(18)?.trim().orEmpty()
    val hiCell = cells.getOrNull(19)?.trim().orEmpty()
    val hihiCell = cells.getOrNull(20)?.trim().orEmpty()
    val levelCell = cells.getOrNull(21)?.trim().orEmpty()
    fun number(cell: String, label: String): Double? {
        if (cell.isEmpty()) {
            return null
        }
        val value = cell.toDoubleOrNull()
        if (value == null) {
            issues.add(line, code, "$label 应为数值")
            return null
        }
        return value
    }
    val lolo = number(loloCell, "低低限")
    if (loloCell.isNotEmpty() && lolo == null) return null
    val lo = number(loCell, "低限")
    if (loCell.isNotEmpty() && lo == null) return null
    val hi = number(hiCell, "高限")
    if (hiCell.isNotEmpty() && hi == null) return null
    val hihi = number(hihiCell, "高高限")
    if (hihiCell.isNotEmpty() && hihi == null) return null
    val level = levelCell.uppercase().takeIf { it.isNotEmpty() }
    if (level != null && level !in SCADA_ALARM_LEVELS) {
        issues.add(line, code, "告警等级应为 WARN、ALARM 或 CRITICAL")
        return null
    }
    if (lolo != null || lo != null || hi != null || hihi != null || level != null) {
        content["alarm"] = buildMap<String, Any?> {
            level?.let { put("level", it) }
            // 限值保持整数形态，避免文本写 0 存成 0.0 造成无意义的往返差异。
            lolo?.let { put("lolo", if (it == Math.floor(it)) it.toLong() else it) }
            lo?.let { put("lo", if (it == Math.floor(it)) it.toLong() else it) }
            hi?.let { put("hi", if (it == Math.floor(it)) it.toLong() else it) }
            hihi?.let { put("hihi", if (it == Math.floor(it)) it.toLong() else it) }
        }
    }
    return Unit
}

/**
 * 位号工程属性列（单位、小数位、量程上下限、说明）；空列不写入，保持未配置状态。
 * 返回 null 表示该行已被判定为无效并记录了问题。
 */
private fun engineeringRow(line: Int, cells: List<String>, code: String, content: MutableMap<String, Any?>, issues: ScadaTableIssues): Unit? {
    val unitCell = cells.getOrNull(12)?.trim().orEmpty()
    val decimalsCell = cells.getOrNull(13)?.trim().orEmpty()
    val minCell = cells.getOrNull(14)?.trim().orEmpty()
    val maxCell = cells.getOrNull(15)?.trim().orEmpty()
    val descriptionCell = cells.getOrNull(16)?.trim().orEmpty()
    val scaleCell = cells.getOrNull(22)?.trim().orEmpty()
    val offsetCell = cells.getOrNull(23)?.trim().orEmpty()
    val decimals = if (decimalsCell.isEmpty()) null else decimalsCell.toDoubleOrNull()
    if (decimalsCell.isNotEmpty() && decimals == null) {
        issues.add(line, code, "小数位应为整数")
        return null
    }
    val rangeMin = if (minCell.isEmpty()) null else minCell.toDoubleOrNull()
    if (minCell.isNotEmpty() && rangeMin == null) {
        issues.add(line, code, "量程下限应为数值")
        return null
    }
    val rangeMax = if (maxCell.isEmpty()) null else maxCell.toDoubleOrNull()
    if (maxCell.isNotEmpty() && rangeMax == null) {
        issues.add(line, code, "量程上限应为数值")
        return null
    }
    // 换算列接受数值；写默认值（系数 1、偏移 0）与留空等价，避免点表里写出无意义差异。
    val scale = if (scaleCell.isEmpty()) null else scaleCell.toDoubleOrNull()
    if (scaleCell.isNotEmpty() && scale == null) {
        issues.add(line, code, "换算系数应为数值")
        return null
    }
    val offset = if (offsetCell.isEmpty()) null else offsetCell.toDoubleOrNull()
    if (offsetCell.isNotEmpty() && offset == null) {
        issues.add(line, code, "换算偏移应为数值")
        return null
    }
    val configuredScale = scale?.takeIf { it != SCADA_SCALING_DEFAULT_SCALE }
    val configuredOffset = offset?.takeIf { it != SCADA_SCALING_DEFAULT_OFFSET }
    if (unitCell.isNotEmpty() || decimals != null || rangeMin != null || rangeMax != null || descriptionCell.isNotEmpty() ||
        configuredScale != null || configuredOffset != null
    ) {
        content["engineering"] = buildMap<String, Any?> {
            if (descriptionCell.isNotEmpty()) put("description", descriptionCell)
            if (unitCell.isNotEmpty()) put("unit", unitCell)
            decimals?.let { put("decimals", if (it == Math.floor(it)) it.toLong() else it) }
            // 量程与换算的整数保持整数形态：文本写 0 就存 0，不产生 0.0 这类无意义差异。
            rangeMin?.let { put("rangeMin", if (it == Math.floor(it)) it.toLong() else it) }
            rangeMax?.let { put("rangeMax", if (it == Math.floor(it)) it.toLong() else it) }
            configuredScale?.let { put("scale", if (it == Math.floor(it)) it.toLong() else it) }
            configuredOffset?.let { put("offset", if (it == Math.floor(it)) it.toLong() else it) }
        }
    }
    return Unit
}

/** 内部值按声明类型解析；整数保持整数形态，避免导入导出产生虚假差异。 */
private fun internalValue(type: String, value: String): Any? = when (type) {
    "boolean" -> when (value.lowercase()) {
        "true", "1", "是", "开" -> true
        "false", "0", "否", "关" -> false
        else -> null
    }
    "string" -> if (value.length > 16384) null else value
    else -> {
        val number = value.toDoubleOrNull()
        when {
            number == null || !number.isFinite() -> null
            number == Math.floor(number) && kotlin.math.abs(number) < 1e15 -> number.toLong()
            else -> number
        }
    }
}

/**
 * 生成变量点表计划：校验设备归属与重名，按当前租户变量判定新增、修改或未变化。
 * 计划只读，不写资产；提交时用同一规则在同一事务内重新计算。
 */
internal fun planVariableTable(
    text: String,
    existing: List<ScadaAsset>,
    deviceIds: Set<String>,
    revision: String,
    deleteMissing: Boolean = false,
): ScadaTablePlan {
    val parsed = parseVariableTable(text, allowEmpty = deleteMissing)
    val issues = parsed.list.toMutableList()
    val variables = existing.filter { it.kind == "VARIABLE" }.associateBy { it.code }
    // 画面标识与变量各用一套命名空间（与单项保存一致），函数和大屏则与变量共用标识。
    val others = existing.filter { it.kind != "VARIABLE" && it.kind != "SCREEN" }.map { it.code }.toSet()
    val seen = mutableSetOf<String>()
    var creates = 0
    var updates = 0
    var unchanged = 0
    var invalid = 0
    val rows = mutableListOf<ScadaTableRowPlan>()
    for (item in parsed.rows) {
        var action = "INVALID"
        val duplicated = !seen.add(item.code)
        val conflicting = item.code in others
        val deviceId = item.content["deviceId"]?.toString()
        val missingDevice = deviceId != null && deviceId !in deviceIds
        when {
            duplicated -> issues += ScadaTableIssue(item.line, item.code, "标识在点表中重复")
            conflicting -> issues += ScadaTableIssue(item.line, item.code, "标识与当前租户的函数或大屏重名")
            missingDevice -> issues += ScadaTableIssue(item.line, item.code, "设备不属于当前租户或尚未装配")
            else -> {
                val current = variables[item.code]
                action = when {
                    current == null -> { creates += 1; "CREATE" }
                    sameVariable(current, item) -> { unchanged += 1; "UNCHANGED" }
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
        issues += ScadaTableIssue(0, null, "一个租户最多保存 1000 个变量与函数")
    }
    val deleted = missingRows(parsed, existing, rows, issues, deleteMissing)
    return ScadaTablePlan(revision, rows, issues, creates, updates, unchanged, deleted, invalid, issues.isEmpty() && rows.isNotEmpty())
}

/**
 * 点表删除语义：只有显式勾选删除时，才把点表中缺失的现有资产列为 DELETE。
 * 仍被别的资产（画面、函数、大屏，以及同一次导入里保留的行）引用的资产不进入计划，
 * 而是给出可读原因，绝不静默级联删除。
 */
private fun missingRows(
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
    val missing = existing.filter { it.kind == "VARIABLE" && it.code !in kept }
    if (missing.isEmpty()) {
        return 0
    }
    // 保留行按本次点表里的新内容参与引用判断：同一次导入里改过的表达式同样能阻止删除。
    val survivors = parsed.rows.map { ScadaAsset("draft:${it.code}", it.code, it.name, "VARIABLE", "0", it.content) }
    val others = existing.filter { it.kind != "VARIABLE" }
    var deleted = 0
    for (asset in missing.sortedBy { it.code }) {
        val users = (others + survivors).filter { references(it, asset) }
        if (users.isNotEmpty()) {
            issues += ScadaTableIssue(
                0,
                asset.code,
                "位号仍被引用，未列入删除：${users.joinToString("、") { it.name }.take(120)}",
            )
            continue
        }
        rows += ScadaTableRowPlan(0, asset.code, asset.name, "DELETE")
        deleted += 1
    }
    return deleted
}

/** 导出为可再次导入的变量点表；列顺序与解析规则一一对应。 */
internal fun exportVariableTable(assets: List<ScadaAsset>): String {
    val rows = assets.filter { it.kind == "VARIABLE" }.sortedBy { it.code }
    val lines = mutableListOf(VARIABLE_TABLE_HEADER.joinToString("\t") { escapeCell(it, '\t') })
    for (asset in rows) {
        val content = asset.content
        val source = content["source"]?.toString() ?: "INTERNAL"
        val value = when (source) {
            "DEVICE", "API" -> ""
            "EXPRESSION" -> content["expression"]?.toString().orEmpty()
            else -> content["value"]?.toString().orEmpty()
        }
        // 设备点位与接口取值都是外部实时量，有效秒数必须写回去，否则再导入会退回默认值。
        val seconds = (content["maxAgeMillis"] as? Number)?.toLong()?.let { (it / 1000).toString() }
            ?: if (source == "DEVICE" || source == "API") "30" else ""
        val archive = archiveConfig(content)
        val cells = listOf(
            asset.code,
            asset.name,
            content["type"]?.toString().orEmpty(),
            source,
            value,
            content["deviceId"]?.toString().orEmpty(),
            content["key"]?.toString().orEmpty(),
            seconds,
            if (archive.enabled) "是" else "否",
            if (archive.deadband > 0.0) tableNumber(archive.deadband) else "",
            if (archive.intervalMillis > 0L) (archive.intervalMillis / 1000L).toString() else "",
            if (archive.retentionDays > 0L) archive.retentionDays.toString() else "",
            engineering(content).let { it.unit.orEmpty() },
            engineering(content).decimals?.toString().orEmpty(),
            engineering(content).rangeMin?.let(::tableNumber).orEmpty(),
            engineering(content).rangeMax?.let(::tableNumber).orEmpty(),
            engineering(content).description.orEmpty(),
            alarmConfig(content).lolo?.let(::tableNumber).orEmpty(),
            alarmConfig(content).lo?.let(::tableNumber).orEmpty(),
            alarmConfig(content).hi?.let(::tableNumber).orEmpty(),
            alarmConfig(content).hihi?.let(::tableNumber).orEmpty(),
            alarmConfig(content).level.orEmpty(),
            engineering(content).scale?.let(::tableNumber).orEmpty(),
            engineering(content).offset?.let(::tableNumber).orEmpty(),
            if (source == "API") content["api"]?.toString().orEmpty() else "",
            if (source == "API") content["path"]?.toString().orEmpty() else "",
        )
        // 行内换行会破坏一行一条记录的约定，宁可明确拒绝也不静默改写用户文本。
        if (cells.any { it.contains('\n') || it.contains('\r') }) {
            throw ValidationException("变量 ${asset.code} 的文本含换行，无法导出为点表，请在变量编辑器中处理")
        }
        lines += cells.joinToString("\t") { escapeCell(it, '\t') }
    }
    return lines.joinToString("\n") + "\n"
}

/**
 * 变量行与已保存变量的比较：归档配置只比较生效值，显式写出的默认值（归档开、无闸门）与省略等价。
 */
private fun sameVariable(current: ScadaAsset, row: ScadaTableRow): Boolean =
    sameAsset(row.name, current, row, ::effectiveContent)

private fun effectiveContent(content: Map<String, Any?>): Map<String, Any?> {
    val archive = archiveConfig(content)
    val trimmed = if (archive.enabled && !archive.gated) content - "history" else content
    // 未配置工程属性或告警限的位号与省略等价，避免写入空块造成虚假修订。
    val withoutEngineering = if (engineering(trimmed).empty) trimmed - "engineering" else trimmed
    return if (alarmConfig(withoutEngineering).configured) withoutEngineering else withoutEngineering - "alarm"
}
