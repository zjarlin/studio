package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

internal const val SCADA_BUNDLE_FORMAT = "iot-platform.scada.bundle"
internal const val SCADA_BUNDLE_VERSION = 1

/** 导出包上限：与点表一致的整体限制，避免把超大工程塞进一次请求。 */
internal const val SCADA_BUNDLE_MAX_ASSETS = 5000

/**
 * 导出：把租户资产转成只带标识引用、可离线保存的工程包。
 * 画面与大屏里的变量引用由内部身份换成位号标识，因此导出包可以在任意租户重建。
 */
internal fun exportBundle(assets: List<ScadaAsset>, layout: Map<String, Any?>, revision: String, now: Long): ScadaBundle {
    val codes = assets.associate { it.id to it.code }
    val exported = assets.map { asset ->
        ScadaBundleAsset(asset.code, asset.name, asset.kind, toBundleContent(asset.content, codes))
    }.sortedWith(compareBy({ it.kind }, { it.code }))
    return ScadaBundle(SCADA_BUNDLE_FORMAT, SCADA_BUNDLE_VERSION, revision, now, exported, layout)
}

/**
 * 导入：按标识把引用还原成目标租户的变量身份。
 * 标识在目标租户里不存在时整包拒绝，不落库，避免留下指向不存在变量的坏画面。
 */
internal fun fromBundleContent(content: Map<String, Any?>, codes: Map<String, String>): Map<String, Any?> {
    val drawing = content["scadaDrawing"] as? Map<*, *>
    val widgets = content["widgets"] as? List<*>
    if (drawing == null && widgets == null && content["fbd"] == null && content["sfc"] == null) {
        return content
    }
    var result = mapControlReferences(content, codes, "variableCode", "variableId")
    if (drawing != null) {
        val mapped = drawing.entries.associate { it.key as String to it.value }.toMutableMap()
        for (key in listOf("nodes", "shapes")) {
            val objects = drawing[key] as? List<*> ?: continue
            mapped[key] = objects.map { node ->
                val item = node as? Map<*, *> ?: return@map node
                item + ("binding" to mapReferences(item["binding"], codes, "variableCode", "variableId"))
            }
        }
        result = result + ("scadaDrawing" to mapped)
    }
    if (widgets != null) {
        result = result + ("widgets" to widgets.map { widget ->
            val item = widget as? Map<*, *> ?: return@map widget
            val sources = item["sources"] as? List<*>
            val withBinding = item + ("binding" to mapReferences(item["binding"], codes, "variableCode", "variableId"))
            if (sources == null) {
                withBinding
            } else {
                withBinding + ("sources" to sources.map { source ->
                    mapReferences(source, codes, "variableCode", "variableId")
                })
            }
        })
    }
    return result
}

@Suppress("UNCHECKED_CAST")

/** 导出侧：把内部身份换成标识，其余字段原样保留。 */
private fun toBundleContent(content: Map<String, Any?>, codes: Map<String, String>): Map<String, Any?> {
    var result = mapControlReferences(content, codes, "variableId", "variableCode")
    val drawing = content["scadaDrawing"] as? Map<*, *>
    if (drawing != null) {
        val mapped = drawing.entries.associate { it.key as String to it.value }.toMutableMap()
        for (key in listOf("nodes", "shapes")) {
            val objects = drawing[key] as? List<*> ?: continue
            mapped[key] = objects.map { node ->
                val item = node as? Map<*, *> ?: return@map node
                item + ("binding" to mapReferences(item["binding"], codes, "variableId", "variableCode"))
            }
        }
        result = result + ("scadaDrawing" to mapped)
    }
    val widgets = content["widgets"] as? List<*>
    if (widgets != null) {
        result = result + ("widgets" to widgets.map { widget ->
            val item = widget as? Map<*, *> ?: return@map widget
            val sources = item["sources"] as? List<*>
            val withBinding = item + ("binding" to mapReferences(item["binding"], codes, "variableId", "variableCode"))
            if (sources == null) {
                withBinding
            } else {
                withBinding + ("sources" to sources.map { source ->
                    mapReferences(source, codes, "variableId", "variableCode")
                })
            }
        })
    }
    return result
}

/**
 * 只改写承载变量引用的字段：有引用就把 from 字段换成 to 字段，
 * 没有引用的对象、以及设备点位绑定都原样保留。
 */
private fun mapReferences(value: Any?, codes: Map<String, String>, from: String, to: String): Any? {
    val source = value as? Map<*, *> ?: return value
    val reference = source[from] as? String ?: return source.entries.associate { it.key as String to it.value }
    // 导入方向是「标识在目标租户不存在」，导出方向是「身份不属于当前租户」，用同一句话说明即可。
    val code = codes[reference] ?: throw ValidationException("位号不存在或不属于当前租户：$reference")
    return source.entries.filter { it.key != from }.associate { it.key as String to it.value } + (to to code)
}

/** 工程包中控制输入按变量标识交换，导入时恢复目标租户的稳定身份。 */
private fun mapControlReferences(content: Map<String, Any?>, codes: Map<String, String>, from: String, to: String): Map<String, Any?> {
    var result = content
    for (mode in listOf("fbd", "sfc")) {
        val section = content[mode] as? Map<*, *> ?: continue
        val tags = section["tags"] as? List<*> ?: continue
        val mapped = tags.map { mapReferences(it, codes, from, to) }
        result = result + (mode to (section.entries.associate { it.key as String to it.value } + ("tags" to mapped)))
    }
    return result
}
