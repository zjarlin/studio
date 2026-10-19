package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

/**
 * 点表文本的公共书写规则：变量表与函数表共用同一套切行、切列、转义与整体限制，
 * 逐行的字段语义各自实现，避免两套表格解析分叉。
 */
internal const val TABLE_MAX_BYTES = 256 * 1024
internal const val TABLE_MAX_ROWS = 5000
internal val TABLE_HEADER_ALIASES = setOf("标识", "变量标识", "函数标识", "code")

/** 已解析出内容的一行；仍可能在计划阶段因重名、归属或类型被判定为无效。 */
internal data class ScadaTableRow(
    val line: Int,
    val code: String,
    val name: String,
    val content: Map<String, Any?>,
)

internal class ScadaTableIssues {
    private val collected = mutableListOf<ScadaTableIssue>()
    val rows = mutableListOf<ScadaTableRow>()

    fun add(line: Int, code: String?, message: String) {
        collected += ScadaTableIssue(line, code, message)
    }

    val list: List<ScadaTableIssue> get() = collected
}

/** 校验整体输入并切行；空表、超长与超行数直接拒绝，不进入逐行解析。 */
internal fun tableLines(text: String): List<String> {
    if (text.isBlank()) {
        throw ValidationException("点表内容为空")
    }
    if (text.toByteArray(Charsets.UTF_8).size > TABLE_MAX_BYTES) {
        throw ValidationException("点表内容不得超过 256 KiB")
    }
    val lines = text.replace("\r\n", "\n").replace('\r', '\n').split('\n')
    if (lines.count { !isComment(it) } > TABLE_MAX_ROWS) {
        throw ValidationException("点表一次最多维护 5000 条记录")
    }
    return lines
}

internal fun isComment(line: String): Boolean {
    val trimmed = line.trim()
    return trimmed.isEmpty() || trimmed.startsWith("#") || trimmed.startsWith("//")
}

/** 制表符与逗号都接受；首行写表头时跳过，表头别名与变量表、函数表保持一致。 */
internal fun isTableHeader(cells: List<String>): Boolean = cells.firstOrNull()?.trim()?.lowercase() in TABLE_HEADER_ALIASES

/**
 * 行切分：双引号只在一格的开头才有包裹语义（RFC 4180 的基本规则），
 * 单元格内部的引号是普通字符，粘贴自 Excel 的函数体或文本不会被悄悄改写。
 */
internal fun splitRow(line: String, delimiter: Char): List<String> {
    val cells = mutableListOf<String>()
    val current = StringBuilder()
    var quoted = false
    var cellStart = true
    var index = 0
    while (index < line.length) {
        val char = line[index]
        when {
            quoted && char == '"' && line.getOrNull(index + 1) == '"' -> { current.append('"'); index += 1 }
            quoted && char == '"' -> quoted = false
            quoted -> current.append(char)
            char == '"' && cellStart -> { quoted = true; cellStart = false }
            char == delimiter -> { cells += current.toString(); current.clear(); cellStart = true }
            else -> { current.append(char); cellStart = false }
        }
        index += 1
    }
    cells += current.toString()
    return cells
}

/** 含分隔符或引号的单元格用双引号包裹，双引号写成两个。 */
internal fun escapeCell(value: String, delimiter: Char): String =
    if (value.contains(delimiter) || value.contains('"')) "\"" + value.replace("\"", "\"\"") + "\"" else value

/** 导出与解析共用同一套数值写法：整数不带小数点。 */
internal fun tableNumber(value: Double): String =
    if (value == Math.floor(value) && kotlin.math.abs(value) < 1e15) value.toLong().toString() else value.toString()

/** 逐行读取点表：跳过注释与首行表头，把行号与单元格交给各表的字段解析。 */
internal inline fun eachTableRow(text: String, issues: ScadaTableIssues, handle: (Int, List<String>) -> Unit) {
    var headerPending = true
    tableLines(text).forEachIndexed { index, raw ->
        if (isComment(raw)) {
            return@forEachIndexed
        }
        val cells = splitRow(raw, if (raw.contains('\t')) '\t' else ',')
        if (headerPending) {
            headerPending = false
            if (isTableHeader(cells)) {
                return@forEachIndexed
            }
        }
        handle(index + 1, cells)
    }
}

/** 数值跨 JSON 往返可能是 Int、Long 或 Double，整数形态统一按整数比较。 */
internal fun normalizedNumber(value: Any?): Any? {
    val number = value as? Number ?: return value
    val double = number.toDouble()
    return if (!double.isFinite()) value else if (double == Math.floor(double) && kotlin.math.abs(double) < 1e15) double.toLong() else double
}

/** 内容逐键比较：嵌套对象递归比较，数值按整数形态归一。 */
internal fun sameContentValue(left: Any?, right: Any?): Boolean {
    if (left is Map<*, *> && right is Map<*, *>) {
        return left.keys == right.keys && left.all { (key, value) -> sameContentValue(value, right[key]) }
    }
    return normalizedNumber(left) == normalizedNumber(right)
}

/**
 * 资产是否与点表一行语义相同：名称与内容都一致才算未变化。
 * effective 用来忽略写入方显式写出的默认块（如变量归档的默认值）。
 */
internal fun sameAsset(name: String, current: ScadaAsset, row: ScadaTableRow, effective: (Map<String, Any?>) -> Map<String, Any?> = { it }): Boolean {
    if (current.name != name) {
        return false
    }
    val left = effective(current.content)
    val right = effective(row.content)
    return left.keys == right.keys && left.all { (key, value) -> sameContentValue(value, right[key]) }
}
