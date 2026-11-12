package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

/** 图纸只保存业务资源或历史查询的结构化引用；读取权限由原有接口逐次复核。 */
internal fun validateDrawingDataSources(content: Map<String, Any?>) {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
    val objects = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
    for (raw in objects) {
        val item = raw as? Map<*, *> ?: continue
        val binding = item["binding"] as? Map<*, *> ?: continue
        if (binding.containsKey("openOnClick") && binding["openOnClick"] !is Boolean) {
            throw ValidationException("点击查看数据必须为布尔值")
        }
        if (!binding.containsKey("source")) { continue }
        val source = binding["source"] as? Map<*, *> ?: throw ValidationException("数据来源应为对象")
        if (listOf("api", "deviceId", "key", "variableId").any { binding[it] != null }) {
            throw ValidationException("一个图元只能绑定一种数据来源")
        }
        if (item["input"] != null) { throw ValidationException("业务数据与历史时序绑定只支持读取") }
        validateDrawingDataSource(source)
    }
}

private fun sourceText(value: Any?): Boolean = value is String && value.isNotEmpty() && value.length <= 100 && value.none { it.code < 32 }
private fun sourceField(value: Any?): Boolean = value is String && Regex("^[A-Za-z_][A-Za-z0-9_]{0,99}$").matches(value) && value !in setOf("__proto__", "constructor", "prototype")
private fun sourceInteger(value: Any?, minimum: Long, maximum: Long): Boolean = value is Number && value.toDouble().isFinite() && value.toDouble() % 1.0 == 0.0 && value.toLong() in minimum..maximum

private fun validateDrawingDataSource(source: Map<*, *>) {
    val valid = when (source["kind"]) {
        "resource" -> source.keys.all { it in setOf("kind", "code", "mode", "field", "recordId") } &&
            sourceField(source["code"]) && source["mode"] in setOf("field", "rows", "count") &&
            (source["mode"] != "field" || sourceField(source["field"]) && sourceText(source["recordId"]))
        "history" -> source.keys.all { it in setOf("kind", "deviceId", "key", "windowMillis", "limit") } &&
            sourceText(source["deviceId"]) && sourceText(source["key"]) &&
            sourceInteger(source["windowMillis"], 60000, 2678400000) && sourceInteger(source["limit"], 1, 100)
        else -> false
    }
    if (!valid) { throw ValidationException("数据来源的资源、字段、时间范围或条数不正确") }
}
