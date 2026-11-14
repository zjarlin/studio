package site.addzero.biz.iot.scada

import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.platform.core.ValidationException
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

private val COMPOSITION_ID = Regex("[A-Za-z_][A-Za-z0-9_-]{0,79}")
private val UNSUPPORTED_COMPOSITION_BEHAVIOR = setOf(
    "binding", "eventBindings", "visibleWhen", "animations", "animationOrigin", "input", "output", "appearanceRules",
    "dataSources", "fbd", "sfc", "runtimeState", "initialState", "events", "stateBindings",
)

/** 快照只沿当前路径检测包含环；重复分支按实例展开计数。 */
internal fun validateSymbolSnapshot(value: Map<String, Any?>, verify: ((Map<String, Any?>) -> Unit)? = null) {
    if (assemblyMapper.writeValueAsBytes(value).size > 4 * 1024 * 1024) {
        throw ValidationException("图元快照超过 4 MiB")
    }
    var expanded = 0
    fun visit(definition: Map<String, Any?>, path: Set<String>, depth: Int, dependency: Boolean) {
        val code = definition["code"] as? String ?: throw ValidationException("图元快照缺少 code")
        if (!COMPOSITION_ID.matches(code) || code in path) {
            throw ValidationException("图元包含环或标识无效：" + (path.toList() + code).joinToString(" → "))
        }
        if (depth > 8) {
            throw ValidationException("复合图元嵌套深度超过 8：" + (path.toList() + code).joinToString(" → "))
        }
        validateSymbolContent(definition)
        if (dependency) {
            verify?.invoke(definition)
        }
        val composition = definition["composition"]?.asCompositionMap("composition") ?: return
        val scene = composition["scene"].asCompositionMap("composition.scene")
        if ((definition["width"] as? Number)?.toDouble() != (scene["width"] as? Number)?.toDouble() ||
            (definition["height"] as? Number)?.toDouble() != (scene["height"] as? Number)?.toDouble()) {
            throw ValidationException("复合图元尺寸必须等于局部场景尺寸")
        }
        val definitions = (composition["definitions"] as List<*>).map { it.asCompositionMap("definitions") }
        val catalog = definitions.associateBy { it["code"] as? String }
        if (catalog.size != definitions.size || catalog.containsKey(null)) {
            throw ValidationException("复合图元依赖 code 重复或缺失")
        }
        val nodes = scene["nodes"] as List<*>
        val shapes = (scene["shapes"] as? List<*>).orEmpty()
        expanded += nodes.size + shapes.size
        if (expanded > 500) {
            throw ValidationException("复合图元展开对象超过 500")
        }
        val used = nodes.map { it.asCompositionMap("node")["symbol"] }.toSet()
        if (used != catalog.keys) {
            throw ValidationException("复合图元依赖必须与节点引用完全一致")
        }
        // 每个实例递归，不能因同 code 已见过而漏算重复分支的对象数量。
        for (nodeValue in nodes) {
            val node = nodeValue.asCompositionMap("node")
            val child = catalog[node["symbol"]] ?: throw ValidationException("复合图元引用未知图元")
            visit(child, path + code, depth + if (child["composition"] != null) 1 else 0, true)
        }
    }
    visit(value, emptySet(), if (value["composition"] != null) 1 else 0, true)
}

/** 复合结构先检查局部几何，再复用普通画面的装饰、事件与绑定校验。 */
internal fun validateCompositionContent(value: Any?, publicPorts: List<*>) {
    if (value == null) {
        return
    }
    val composition = value.asCompositionMap("composition")
    if (!composition.keys.containsAll(setOf("version", "scene", "definitions")) ||
        composition.keys.any { it !in setOf("version", "scene", "definitions", "portMappings") } || composition["version"] != 1) {
        throw ValidationException("复合图元必须使用版本 1 的 scene 和 definitions")
    }
    val definitions = composition["definitions"] as? List<*> ?: throw ValidationException("复合图元缺少依赖列表")
    if (definitions.size > 500) {
        throw ValidationException("复合图元每层依赖超过 500")
    }
    val scene = composition["scene"].asCompositionMap("composition.scene")
    requireCompositionFields(scene, setOf("version", "width", "height", "nodes", "shapes", "connections"), "scene")
    if (scene["version"] != 1 || !compositionNumber(scene["width"], 320.0, 8192.0) || !compositionNumber(scene["height"], 240.0, 8192.0)) {
        throw ValidationException("复合图元局部场景版本或尺寸无效")
    }
    rejectCompositionBehavior(scene, "scene")
    if (scene.containsKey("state")) {
        throw ValidationException("复合图元暂不支持私有运行状态")
    }
    val nodes = scene["nodes"] as? List<*> ?: throw ValidationException("复合图元缺少节点列表")
    val shapes = if (scene.containsKey("shapes")) scene["shapes"] as? List<*> ?: throw ValidationException("形状应为列表") else emptyList<Any>()
    val lines = scene["connections"] as? List<*> ?: throw ValidationException("复合图元缺少连线列表")
    if (nodes.size + shapes.size > 500 || lines.size > 1000) {
        throw ValidationException("复合图元每层对象或连线过多")
    }
    val ids = mutableSetOf<String>()
    val objects = (nodes + shapes).map { it.asCompositionMap("scene.object") }
    for (item in objects) {
        val id = item["id"] as? String
        if (id == null || !COMPOSITION_ID.matches(id) || !ids.add(id)) {
            throw ValidationException("复合图元对象标识无效或重复")
        }
        if (!compositionNumber(item["x"], -8192.0, 8192.0) || !compositionNumber(item["y"], -8192.0, 8192.0) ||
            !compositionNumber(item["scale"], 0.25, 8.0) || !compositionNumber(item["rotation"], -360.0, 360.0)) {
            throw ValidationException("复合图元对象几何无效")
        }
        if (item.containsKey("symbolSnapshot")) {
            throw ValidationException("复合图元局部节点不能内嵌 symbolSnapshot")
        }
        rejectCompositionBehavior(item, "scene.object.$id")
    }
    for (nodeValue in nodes) {
        val node = nodeValue.asCompositionMap("node")
        if ((node["symbol"] as? String)?.startsWith("fbd-") == true ||
            (node["config"] as? Map<*, *>)?.containsKey("fbd") == true) {
            throw ValidationException("复合图元暂不支持控制逻辑节点：${node["id"]}")
        }
        requireCompositionFields(node, setOf("id", "symbol", "x", "y", "scale", "rotation", "label", "state", "config", "decoration", "hidden"), "node")
        if (node["label"] !is String || (node["label"] as String).length > 100 ||
            node["state"] !in setOf("idle", "running", "alarm", "offline")) {
            throw ValidationException("复合图元节点标签或状态无效")
        }
    }
    for (shapeValue in shapes) {
        validateCompositionShape(shapeValue.asCompositionMap("shape"))
    }
    val catalog = definitions.map { it.asCompositionMap("definitions") }.associateBy { it["code"] }
    validateCompositionPortMappings(composition, nodes, catalog, publicPorts)
    for (lineValue in lines) {
        val line = lineValue.asCompositionMap("connection")
        val id = line["id"] as? String
        if (id == null || !COMPOSITION_ID.matches(id) || !ids.add(id)) {
            throw ValidationException("复合图元连线标识无效或重复")
        }
        requireCompositionFields(line, setOf("id", "from", "to"), "connection")
        if (line.containsKey("kind")) {
            throw ValidationException("复合图元暂不支持数据流连线")
        }
        val endpoints = listOf("from", "to").map { line[it].asCompositionMap("connection.$it") }
        if (endpoints[0]["node"] == endpoints[1]["node"]) {
            throw ValidationException("复合图元不允许自连线")
        }
        for (endpoint in endpoints) {
            requireCompositionFields(endpoint, setOf("node", "port"), "connection.endpoint")
            val node = objects.find { it["id"] == endpoint["node"] } ?: throw ValidationException("复合图元连线引用外部对象")
            val ports = catalog[node["symbol"]]?.get("ports") as? List<*> ?: emptyList<Any>()
            if (ports.none { (it as? Map<*, *>)?.get("id") == endpoint["port"] }) {
                throw ValidationException("复合图元连线端口不存在")
            }
        }
    }
    val assets = catalog.values.map { ScadaAsset("snapshot", it["code"] as? String ?: "", "snapshot", "SYMBOL", "1", it) }
    validateDrawingReferences(mapOf("scadaDrawing" to scene), assets)
}

/** 公开端口只是内部端口的显式别名，不允许伪造锚点、介质或方向。 */
private fun validateCompositionPortMappings(
    composition: Map<String, Any?>,
    nodes: List<*>,
    catalog: Map<Any?, Map<String, Any?>>,
    publicPorts: List<*>,
) {
    val mappings = if (composition.containsKey("portMappings")) {
        composition["portMappings"] as? List<*> ?: throw ValidationException("公开端口映射应为列表")
    } else emptyList<Any>()
    if (mappings.size > 32 || mappings.size != publicPorts.size) {
        throw ValidationException("公开端口必须与映射一致，且最多 32 个")
    }
    val ids = mutableSetOf<String>()
    val targets = mutableSetOf<Pair<String, String>>()
    for ((index, value) in mappings.withIndex()) {
        val mapping = value.asCompositionMap("portMappings/$index")
        val id = mapping["id"] as? String ?: throw ValidationException("公开端口缺少标识")
        val nodeId = mapping["node"] as? String ?: throw ValidationException("公开端口缺少内部节点")
        val portId = mapping["port"] as? String ?: throw ValidationException("公开端口缺少内部端口")
        if (mapping.keys != setOf("id", "node", "port") || !listOf(id, nodeId, portId).all(COMPOSITION_ID::matches) ||
            !ids.add(id) || !targets.add(nodeId to portId)) {
            throw ValidationException("portMappings/$index：公开端口标识或目标重复或无效")
        }
        val node = nodes.map { it.asCompositionMap("node") }.find { it["id"] == nodeId }
            ?: throw ValidationException("portMappings/$index：内部节点不存在")
        val ports = catalog[node["symbol"]]?.get("ports") as? List<*> ?: emptyList<Any>()
        val target = ports.map { it.asCompositionMap("port") }.find { it["id"] == portId }
            ?: throw ValidationException("portMappings/$index：内部端口不存在")
        val actual = publicPorts.map { it.asCompositionMap("port") }.find { it["id"] == id }
            ?: throw ValidationException("portMappings/$index：公开端口不存在")
        if (!compositionNumber(target["x"], 0.0, 8192.0) || !compositionNumber(target["y"], 0.0, 8192.0)) {
            throw ValidationException("portMappings/$index：内部端口坐标无效")
        }
        val angle = (node["rotation"] as Number).toDouble() * Math.PI / 180
        val scale = (node["scale"] as Number).toDouble()
        val x = (target["x"] as Number).toDouble()
        val y = (target["y"] as Number).toDouble()
        val expectedX = (node["x"] as Number).toDouble() + scale * (x * cos(angle) - y * sin(angle))
        val expectedY = (node["y"] as Number).toDouble() + scale * (x * sin(angle) + y * cos(angle))
        if (abs((actual["x"] as Number).toDouble() - expectedX) > 0.000001 ||
            abs((actual["y"] as Number).toDouble() - expectedY) > 0.000001 ||
            listOf("medium", "direction").any { actual[it] != target[it] } ||
            (actual["mechanical"] == true) != (target["mechanical"] == true)) {
            throw ValidationException("ports/$id：公开端口锚点与连接语义必须等于内部端口")
        }
    }
}

private fun rejectCompositionBehavior(value: Map<String, Any?>, path: String) {
    val unsupported = value.keys.firstOrNull { it in UNSUPPORTED_COMPOSITION_BEHAVIOR }
    if (unsupported != null) {
        throw ValidationException("复合图元暂不支持运行行为：$path.$unsupported，请显式移除")
    }
}

internal fun drawingSymbolSnapshots(content: Map<String, Any?>): List<Map<String, Any?>> {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return emptyList()
    return (drawing["nodes"] as? List<*>).orEmpty().mapNotNull { value ->
        val node = value.asCompositionMap("node")
        if (!node.containsKey("symbolSnapshot")) {
            return@mapNotNull null
        }
        val snapshot = node["symbolSnapshot"].asCompositionMap("symbolSnapshot")
        if (snapshot["code"] != node["symbol"]) {
            throw ValidationException("实例快照 code 必须等于 node.symbol")
        }
        snapshot
    }
}

@Suppress("UNCHECKED_CAST")
private fun Any?.asCompositionMap(path: String): Map<String, Any?> {
    val value = this as? Map<*, *> ?: throw ValidationException("$path 应为对象")
    if (value.keys.any { it !is String }) {
        throw ValidationException("$path 字段名无效")
    }
    return value as Map<String, Any?>
}

private fun compositionNumber(value: Any?, minimum: Double, maximum: Double): Boolean =
    (value as? Number)?.toDouble()?.let { it.isFinite() && it in minimum..maximum } == true

/** 基本形状保持与画布相同的有限几何、纯色和文本边界。 */
private fun validateCompositionShape(shape: Map<String, Any?>) {
    requireCompositionFields(shape, setOf("id", "kind", "x", "y", "width", "height", "scale", "rotation", "fill", "stroke", "strokeWidth", "text", "fontSize", "startAngle", "endAngle", "points", "decoration", "hidden"), "shape")
    val kinds = setOf("rectangle", "roundedRectangle", "ellipse", "sector", "line", "polyline", "polygon", "bezier", "text")
    val minimum = if (shape["kind"] == "line") 0.0 else 1.0
    val color = Regex("^(none|#[0-9a-fA-F]{6})$")
    if (shape["kind"] !in kinds || !compositionNumber(shape["width"], minimum, 8192.0) ||
        !compositionNumber(shape["height"], minimum, 8192.0) ||
        ((shape["width"] as Number).toDouble() == 0.0 && (shape["height"] as Number).toDouble() == 0.0) ||
        !color.matches(shape["fill"] as? String ?: "") || !color.matches(shape["stroke"] as? String ?: "") ||
        !compositionNumber(shape["strokeWidth"], 0.0, 32.0) || !compositionNumber(shape["fontSize"], 8.0, 256.0) ||
        shape["text"] !is String || (shape["text"] as String).length > 2000) {
        throw ValidationException("复合图元基本形状无效")
    }
    if (shape["kind"] == "sector" && (!compositionNumber(shape["startAngle"], -360.0, 360.0) || !compositionNumber(shape["endAngle"], -360.0, 360.0))) {
        throw ValidationException("复合图元扇形角度无效")
    }
    if (shape["kind"] in setOf("polyline", "polygon", "bezier")) {
        val points = shape["points"] as? List<*> ?: throw ValidationException("复合图元复杂形状缺少 points")
        val minimumPoints = when (shape["kind"]) {
            "polygon" -> 3
            "bezier" -> 4
            else -> 2
        }
        val maximumPoints = if (shape["kind"] == "bezier") 4 else 64
        if (points.size !in minimumPoints..maximumPoints || points.any {
                val point = it as? Map<*, *>
                point == null || !compositionNumber(point["x"], -8192.0, 8192.0) || !compositionNumber(point["y"], -8192.0, 8192.0)
            }) {
            throw ValidationException("复合图元复杂形状 points 无效")
        }
    }
}

private fun requireCompositionFields(value: Map<String, Any?>, allowed: Set<String>, path: String) {
    val unknown = value.keys.firstOrNull { it !in allowed }
    if (unknown != null) {
        throw ValidationException("复合图元包含未支持字段：$path.$unknown")
    }
}
