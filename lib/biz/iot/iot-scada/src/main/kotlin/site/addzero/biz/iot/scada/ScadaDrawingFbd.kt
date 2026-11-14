package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

private val fbdInputs = mapOf(
    "source" to emptyMap(), "constant" to emptyMap(), "boolean" to emptyMap(),
    "add" to mapOf("a" to "number", "b" to "number"),
    "subtract" to mapOf("a" to "number", "b" to "number"),
    "multiply" to mapOf("a" to "number", "b" to "number"),
    "divide" to mapOf("a" to "number", "b" to "number"),
    "clamp" to mapOf("value" to "number", "min" to "number", "max" to "number"),
    "greater" to mapOf("a" to "number", "b" to "number"),
    "and" to mapOf("a" to "boolean", "b" to "boolean"),
    "or" to mapOf("a" to "boolean", "b" to "boolean"),
    "not" to mapOf("value" to "boolean"),
    "select" to mapOf("condition" to "boolean", "yes" to "any", "no" to "any"),
)

private fun blockType(node: Map<*, *>): String? = (node["symbol"] as? String)
    ?.takeIf { it.startsWith("fbd-") }?.removePrefix("fbd-")

private fun fbdRequire(condition: Boolean, message: String) {
    if (!condition) {
        throw ValidationException(message)
    }
}

/** JVM 只校验与保存计算图；求值由浏览器 BaklavaJS 执行，不调设备写入。 */
internal fun validateDrawingFbd(content: Map<String, Any?>) {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
    val rawNodes = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
    val connections = (drawing["connections"] as? List<*>).orEmpty()
    val relevant = rawNodes.any { (it as? Map<*, *>)?.let(::blockType) != null } ||
        connections.any { (it as? Map<*, *>)?.get("kind") != null }
    if (!relevant) {
        return
    }
    fbdRequire(rawNodes.size <= 500 && connections.size <= 1000, "功能块图超过对象数量上限")
    val nodes = rawNodes.map { it as? Map<*, *> ?: throw ValidationException("图对象格式无效") }
    val indexed = nodes.associateBy { it["id"] as? String ?: throw ValidationException("图对象缺少标识") }
    fbdRequire(indexed.size == nodes.size, "图对象标识重复")
    for (node in nodes) {
        val type = blockType(node) ?: continue
        fbdRequire(type in fbdInputs, "未知功能块类型")
        fbdRequire(type == "source" || node["binding"] == null, "只有数据源功能块可直接绑定数据")
        val value = (node["config"] as? Map<*, *>)?.get("value")
        when (type) {
            "constant" -> fbdRequire(value == null || value is Number && value.toDouble().isFinite(), "数值常量无效")
            "boolean" -> fbdRequire(value == null || value is Boolean, "布尔常量无效")
        }
    }
    val inputs = mutableSetOf<Pair<String, String>>()
    val outgoing = mutableMapOf<String, MutableList<String>>()
    for (raw in connections) {
        val line = raw as? Map<*, *> ?: throw ValidationException("连线格式无效")
        val from = line["from"] as? Map<*, *> ?: throw ValidationException("连线缺少来源")
        val to = line["to"] as? Map<*, *> ?: throw ValidationException("连线缺少目标")
        val source = indexed[from["node"]] ?: throw ValidationException("连线来源不存在")
        val target = indexed[to["node"]] ?: throw ValidationException("连线目标不存在")
        if (line["kind"] == null) {
            fbdRequire(blockType(source) == null && blockType(target) == null, "功能块必须使用数据连线")
            continue
        }
        fbdRequire(line["kind"] == "data", "连线种类无效")
        validateFbdConnection(source, target, from, to, inputs)
        outgoing.getOrPut(source["id"] as String) { mutableListOf() }.add(target["id"] as String)
    }
    val visited = mutableSetOf<String>()
    val visiting = mutableSetOf<String>()
    fun visit(id: String) {
        fbdRequire(id !in visiting, "功能块图不能包含循环")
        if (id in visited) {
            return
        }
        visiting.add(id)
        outgoing[id].orEmpty().forEach(::visit)
        visiting.remove(id)
        visited.add(id)
    }
    indexed.keys.forEach(::visit)
}

private fun validateFbdConnection(
    source: Map<*, *>, target: Map<*, *>, from: Map<*, *>, to: Map<*, *>,
    inputs: MutableSet<Pair<String, String>>,
) {
    val sourceType = blockType(source)
    fbdRequire(sourceType in fbdInputs && from["port"] == "out", "数据来源必须是功能块输出")
    val targetType = blockType(target)
    val ports = if (targetType != null) {
        fbdInputs.getValue(targetType)
    } else if (target["symbol"] != null) {
        mapOf(
            "data:value" to "any",
            "data:fillFraction" to "number",
            "data:state" to "boolean",
            "data:speed" to "number",
        )
    } else if (target["kind"] == "text") {
        mapOf("data:value" to "any")
    } else {
        emptyMap()
    }
    val port = to["port"] as? String ?: throw ValidationException("数据输入端口无效")
    val inputType = ports[port] ?: throw ValidationException("数据输入端口不存在")
    val outputType = when (sourceType) {
        "source", "select" -> "any"
        "boolean", "greater", "and", "or", "not" -> "boolean"
        else -> "number"
    }
    fbdRequire(inputType == "any" || outputType == "any" || inputType == outputType, "数据端口类型不匹配")
    fbdRequire(inputs.add((target["id"] as String) to port), "输入端口已有来源")
    fbdRequire(targetType != null || target["binding"] == null, "计算输入不能与已有数据绑定同时使用")
    fbdRequire(target["input"] == null, "计算结果不能连接可写输入控件")
}
