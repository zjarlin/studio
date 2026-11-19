package site.addzero.biz.iot.scada

import site.addzero.onlineopenapi.OnlineOpenApiContent
import site.addzero.platform.core.ValidationException
import java.util.Locale

/**
 * 图元标识允许短横线：全局图库的 254 个内置图元用 `centrifugal-pump` 这类工艺命名，
 * 与项目自定义图元的 `custom_*` 共处一张表，规则必须比其它资产宽。
 */
private val SYMBOL_CODE = Regex("[A-Za-z_][A-Za-z0-9_-]{0,79}")

internal fun validateHeader(code: String, name: String, kind: String) {
    val pattern = when (kind) {
        "SCREEN", "DASHBOARD" -> Regex("[A-Za-z0-9_-]{1,80}")
        "SYMBOL" -> SYMBOL_CODE
        else -> Regex("[A-Za-z_][A-Za-z0-9_]{0,79}")
    }
    if (!pattern.matches(code) || code in setOf("__proto__", "prototype", "constructor")) {
        throw ValidationException("资产标识需使用字母、数字和下划线，且不能使用保留名称")
    }
    if (name.isBlank() || name.length > 80 || name.any { it.code < 32 }) {
        throw ValidationException("资产名称需要 1 至 80 个有效字符")
    }
}

/**
 * 内置图元（不带 `custom_` 前缀的那些）是随迁移种入的只读图库：
 * 可以查看、引用、复制，但不允许原地改写或归档，否则升级迁移就再也对不上了。
 * 只在写路径（保存 / 归档 / 删除 / 恢复 / 导入）调用。
 */
internal fun requireWritableSymbolCode(code: String) {
    if (!code.startsWith(CUSTOM_SYMBOL_PREFIX)) {
        throw ValidationException("内置图库图元只读，请复制为项目图元后再修改")
    }
}

internal const val CUSTOM_SYMBOL_PREFIX = "custom_"

internal fun validateResource(kind: String, content: Map<String, Any?>) {
    when (kind) {
        "VARIABLE" -> {
            val type = content["type"] as? String
            if (type !in setOf("number", "string", "boolean")) {
                throw ValidationException("变量类型应为 number、string 或 boolean")
            }
            when (content["source"]) {
                "INTERNAL" -> {
                    val value = content["value"]
                    val valid = when (type) {
                        "number" -> value is Number && value.toDouble().isFinite()
                        "string" -> value is String && value.length <= 16384
                        "boolean" -> value is Boolean
                        else -> false
                    }
                    if (!valid) {
                        throw ValidationException("内部变量的值与声明类型不一致")
                    }
                }
                "DEVICE" -> {
                    requireText(content, "deviceId", 19)
                    requireText(content, "key", 255)
                    val maxAge = (content["maxAgeMillis"] as? Number)?.toLong() ?: 30000
                    if (maxAge !in 1000..3600000) {
                        throw ValidationException("设备变量的有效时间应为 1 秒至 1 小时")
                    }
                }
                "EXPRESSION" -> requireText(content, "expression", 16384)
                // 接口变量：接口资产标识 + 取值路径 + 有效期；语法与图元接口绑定同一套。
                "API" -> {
                    val api = content["api"] as? String
                    val path = (content["path"] as? String)?.trim().orEmpty()
                    val maxAge = (content["maxAgeMillis"] as? Number)?.toLong() ?: 30000
                    if (api == null || !DRAWING_API_CODE.matches(api)) {
                        throw ValidationException("接口变量需要选择接口资产")
                    }
                    if (path.isEmpty() || path.length > 200 || !DRAWING_API_PATH.matches(path)) {
                        throw ValidationException("接口变量的取值路径只支持 a.b 与 [0] 下标（可以下标开头，如 [0].name）")
                    }
                    if (maxAge !in 1000..3600000) {
                        throw ValidationException("接口变量的有效期应为 1 秒至 1 小时")
                    }
                }
                else -> throw ValidationException("请选择内部、设备、计算或接口变量")
            }
            validateVariableHistory(content, type)
            validateVariableEngineering(content, type)
            validateVariableAlarm(content, type)
        }
        "FUNCTION" -> {
            requireText(content, "body", 16384)
            val parameters = content["params"] as? List<*> ?: throw ValidationException("函数参数应为列表")
            if (parameters.size > 16 || parameters.distinct().size != parameters.size) {
                throw ValidationException("函数最多支持 16 个不重名的参数")
            }
            parameters.forEach { parameter ->
                val name = parameter as? String ?: throw ValidationException("函数参数需为标识符")
                validateHeader(name, name, "VARIABLE")
            }
            validateFunctionParameterTypes(content, parameters.map { it as String })
            if (content["returns"] !in setOf("number", "string", "boolean")) {
                throw ValidationException("请指定函数返回类型")
            }
        }
        "CONTROL_LOGIC" -> {
            if ((content["version"] as? Number)?.toDouble() != 1.0 || content["fbd"] !is Map<*, *> || content["sfc"] !is Map<*, *>) {
                throw ValidationException("控制逻辑需要版本 1 的 FBD 与 SFC 文档")
            }
        }
        "DASHBOARD" -> validateDashboardContent(content)
        "FLOW" -> validateFlowContent(content)
        "SCRIPT" -> validateScriptContent(content)
        "SYMBOL" -> validateSymbolContent(content)
        "API" -> validateApiContent(content)
        else -> throw ValidationException("该端点只管理画面、变量、函数、大屏、流程、脚本、项目图元与接口资产")
    }
}

private val SYMBOL_ID = Regex("[A-Za-z_][A-Za-z0-9_-]{0,79}")
private val SYMBOL_IMAGE = Regex("^(data:image/(png|jpeg);base64,|data:image/svg\\+xml;charset=utf-8,).+", RegexOption.IGNORE_CASE)
private val DANGEROUS_SVG = Regex("<\\s*(script|foreignObject|iframe|object|embed)\\b|\\bon[a-z]+\\s*=|(?:href|src)\\s*=\\s*[\\\"']\\s*(https?:|//|javascript:)|url\\(\\s*[\\\"']?\\s*(https?:|//)", RegexOption.IGNORE_CASE)
private val SYMBOL_PALETTE = setOf("none", "body", "outline", "muted", "accent", "accentDim", "warm")

/** 项目图库只保存声明式部件，不接受外链、脚本、事件处理器或渲染器参数。 */
internal fun validateSymbolContent(content: Map<String, Any?>) {
    val maximumSize = if (content["composition"] != null) 8192.0 else 1024.0
    val category = content["category"] as? String
    val width = (content["width"] as? Number)?.toDouble()
    val height = (content["height"] as? Number)?.toDouble()
    val parts = content["parts"] as? List<*>
    val ports = content["ports"] as? List<*>
    val signals = content["signals"] as? List<*>
    if (category.isNullOrBlank() || category.length > 40 || width == null || width !in 16.0..maximumSize ||
        height == null || height !in 16.0..maximumSize || parts == null || parts.isEmpty() || parts.size > 128 ||
        ports == null || ports.size > 32 || signals == null || signals.size > 32) {
        throw ValidationException("项目图元的分类、尺寸或部件数量无效")
    }
    val partIds = mutableSetOf<String>()
    for (partValue in parts) {
        val part = partValue as? Map<*, *> ?: throw ValidationException("项目图元部件无效")
        val id = part["id"] as? String
        if (id == null || !SYMBOL_ID.matches(id) || !partIds.add(id)) {
            throw ValidationException("项目图元部件标识无效或重复")
        }
        val image = part["image"]
        val text = part["text"]
        when {
            image != null -> {
                val source = image as? String
                val svgMarkup = source?.takeIf { it.startsWith("data:image/svg+xml;charset=utf-8,") }
                    ?.substringAfter(',')?.let { java.net.URLDecoder.decode(it, Charsets.UTF_8) }
                if (source == null || source.length > 2 * 1024 * 1024 || !SYMBOL_IMAGE.matches(source) ||
                    (svgMarkup != null && DANGEROUS_SVG.containsMatchIn(svgMarkup)) ||
                    !symbolNumber(part["x"], 0.0, 1024.0) || !symbolNumber(part["y"], 0.0, 1024.0) ||
                    !symbolNumber(part["width"], 0.000001, 1024.0) || !symbolNumber(part["height"], 0.000001, 1024.0)) {
                    throw ValidationException("图片部件只接受内嵌 PNG、JPEG 或 SVG")
                }
            }
            text != null -> {
                if (text !is String || text.length > 200 || !symbolNumber(part["x"], -1024.0, 1024.0) ||
                    !symbolNumber(part["y"], -1024.0, 1024.0) || !symbolNumber(part["fontSize"], 1.0, 256.0) ||
                    part["fill"] !in SYMBOL_PALETTE) {
                    throw ValidationException("项目图元文本部件无效")
                }
            }
            else -> {
                val path = part["d"] as? String
                if (path.isNullOrBlank() || part["fill"] !in SYMBOL_PALETTE ||
                    part["stroke"] !in SYMBOL_PALETTE || !symbolNumber(part["strokeWidth"], 0.0, 32.0)) {
                    throw ValidationException("项目图元路径部件无效")
                }
            }
        }
    }
    val portIds = mutableSetOf<String>()
    for (portValue in ports) {
        val port = portValue as? Map<*, *> ?: throw ValidationException("项目图元端口无效")
        val id = port["id"] as? String
        if (id == null || !SYMBOL_ID.matches(id) || !portIds.add(id) || !symbolNumber(port["x"], 0.0, width) ||
            !symbolNumber(port["y"], 0.0, height)) {
            throw ValidationException("项目图元端口无效或重复")
        }
        val medium = port["medium"]
        val direction = port["direction"]
        if ((port.containsKey("medium") && (medium !is String || !Regex("[A-Za-z][A-Za-z0-9_-]{0,63}").matches(medium))) ||
            (port.containsKey("direction") && direction !in setOf("in", "out", "both")) ||
            (port.containsKey("mechanical") && port["mechanical"] !is Boolean) ||
            (port["mechanical"] == true && (port.containsKey("medium") || port.containsKey("direction")))) {
            throw ValidationException("项目图元端口介质、方向或机械标记无效")
        }
    }
    if (signals.any { it !is String || !SYMBOL_ID.matches(it) } || signals.distinct().size != signals.size) {
        throw ValidationException("项目图元信号无效或重复")
    }
    if (content["composition"] != null && listOf("template", "html", "svg", "chart", "component").any { content[it] != null }) {
        throw ValidationException("复合图元与其他渲染器互斥")
    }
    validateCompositionContent(content["composition"], ports)
    validateSymbolTemplate(content["template"])
    validateSymbolHtml(content["html"], content["template"])
    validateSymbolSvg(content["svg"], content["template"], content["html"])
    validateSymbolChart(content["chart"], content["template"], content["html"], content["svg"])
    validateSymbolComponent(content["component"], content["template"], content["html"], content["svg"], content["chart"])
}

private val SYMBOL_COMPONENT_KEY = Regex("^[A-Za-z][A-Za-z0-9_-]{0,63}$")

/**
 * 组件图元：只保存「宿主注册的组件键」，不保存任何源码。
 * 组件实现属于应用而不是资产，因此这里只校验键的形状与互斥关系；
 * 找不到该组件的宿主会回退到 parts，不会因为缺组件而白屏。
 */
private fun validateSymbolComponent(value: Any?, template: Any?, html: Any?, svg: Any?, chart: Any?) {
    if (value == null) return
    if (template != null || html != null || svg != null || chart != null) {
        throw ValidationException("组件图元不能再写模板、HTML、SVG 或图表：外观由宿主组件决定")
    }
    val component = value as? Map<*, *> ?: throw ValidationException("图元组件声明无效")
    if (component.keys.any { it != "key" }) throw ValidationException("图元组件声明包含未支持字段")
    val key = component["key"] as? String
    if (key == null || !SYMBOL_COMPONENT_KEY.matches(key)) {
        throw ValidationException("图元组件键无效：应为字母开头的标识符")
    }
}

private val SYMBOL_TEMPLATE_TYPES = setOf("number", "string", "boolean")

/**
 * 模板图元：模板源码 + 参数默认值。语法求值仍由画布内核负责，
 * 这里只校验形状，避免前后端各写一份语法规则后漂移。
 */
private fun validateSymbolTemplate(value: Any?) {
    if (value == null) return
    val template = value as? Map<*, *> ?: throw ValidationException("项目图元模板无效")
    if (template.keys.any { it !in setOf("source", "parameters") }) {
        throw ValidationException("项目图元模板包含未支持字段")
    }
    val source = template["source"] as? String
    if (source == null || source.isBlank()) {
        throw ValidationException("项目图元模板源码无效")
    }
    val rawParameters = template["parameters"] ?: emptyList<Any?>()
    val parameters = rawParameters as? List<*> ?: throw ValidationException("项目图元模板参数无效")
    if (parameters.size > 32) throw ValidationException("项目图元模板最多支持 32 个参数")
    val names = mutableSetOf<String>()
    for (parameterValue in parameters) {
        val parameter = parameterValue as? Map<*, *> ?: throw ValidationException("项目图元模板参数无效")
        if (parameter.keys.any { it !in setOf("name", "type", "value") }) {
            throw ValidationException("项目图元模板参数包含未支持字段")
        }
        val name = parameter["name"] as? String
        if (name == null || !SYMBOL_ID.matches(name) || !names.add(name)) {
            throw ValidationException("项目图元模板参数名无效或重复")
        }
        val type = parameter["type"] as? String
        if (type !in SYMBOL_TEMPLATE_TYPES) throw ValidationException("项目图元模板参数类型无效")
        val defaultValue = parameter["value"]
        val valid = when (type) {
            "number" -> (defaultValue as? Number)?.toDouble()?.isFinite() == true
            "boolean" -> defaultValue is Boolean
            else -> defaultValue is String && defaultValue.length <= 2000
        }
        if (!valid) throw ValidationException("项目图元模板参数默认值与类型不一致")
    }
}

private val HTML_SYMBOL_TAG = Regex("<\\s*([A-Za-z][\\w:-]*)")
private val HTML_DOCTYPE = Regex("<!doctype[^>]*>", RegexOption.IGNORE_CASE)
private val HTML_DOCUMENT_TAG = Regex("<\\s*/?\\s*html\\b[^>]*>", RegexOption.IGNORE_CASE)
private val HTML_HEAD_BLOCK = Regex("<head\\b[^>]*>([\\s\\S]*?)</\\s*head\\s*>", RegexOption.IGNORE_CASE)
private val HTML_BODY_BLOCK = Regex("<body\\b[^>]*>([\\s\\S]*?)</\\s*body\\s*>", RegexOption.IGNORE_CASE)
private val HTML_STYLE_BLOCK = Regex("<style\\b[^>]*>[\\s\\S]*?</\\s*style\\s*>", RegexOption.IGNORE_CASE)
// 内联脚本由前端隔离 iframe 执行；其余执行容器、外链与媒体元素仍不支持。
private val HTML_INLINE_SCRIPT_BLOCK = Regex("<script\\b([^>]*)>([\\s\\S]*?)</\\s*script\\s*>", RegexOption.IGNORE_CASE)
private val HTML_SCRIPT_SRC = Regex("\\bsrc\\s*=", RegexOption.IGNORE_CASE)
private val HTML_SYMBOL_FORBIDDEN = setOf(
    "script", "iframe", "frame", "frameset", "object", "embed", "link", "meta", "base",
    "audio", "video", "source", "track", "slot", "dialog"
)
private val HTML_SYMBOL_EXTERNAL_URL = Regex("url\\(\\s*[\"']?\\s*(?:https?:)?//|@import", RegexOption.IGNORE_CASE)
// 事件处理器与内联文档是真正的执行面（前端清洗会静默丢弃，这里显式报错，避免「写了却没用」）。
private val HTML_SYMBOL_EVENT_ATTRIBUTE = Regex("\\son[a-z]+\\s*=", RegexOption.IGNORE_CASE)
private val HTML_SYMBOL_INLINE_DOCUMENT = Regex("<\\s*[A-Za-z][\\w:-]*\\b[^>]*\\bsrcdoc\\s*=", RegexOption.IGNORE_CASE)
private val HTML_SYMBOL_SCRIPT_URL = Regex("(?:href|src|xlink:href|action|formaction|poster)\\s*=\\s*[\"'][^\"']*(?:javascript|vbscript)\\s*:", RegexOption.IGNORE_CASE)
private val HTML_SYMBOL_SCRIPT_LINE = Regex("^\\s*(?:(?:let|const|var)\\s+)?[A-Za-z_$][A-Za-z0-9_$]*\\s*=\\s*.+$")

/**
 * 整段网页 → 图元片段：保留 head 的 <style> 与 body 内容，丢掉 doctype / html / head 外壳。
 * 图元只是画面里的一个固定盒子，页面级 title、meta 与 body 标签本身没有意义。
 * 前端 canvas-kernel/template/html-symbol.mjs 的 htmlSymbolFragment 是同一条规则。
 */
internal fun htmlSymbolFragment(source: String): String {
    val head = HTML_HEAD_BLOCK.find(source)
    val styles = head?.groupValues?.get(1)?.let { content ->
        HTML_STYLE_BLOCK.findAll(content).joinToString("\n") { it.value }
    } ?: ""
    val body = HTML_BODY_BLOCK.find(source)
    if (body != null) return (styles + "\n" + body.groupValues[1]).trim()
    val rest = if (head != null) source.removeRange(head.range) else source
    return (styles + "\n" + rest.replace(HTML_DOCTYPE, "").replace(HTML_DOCUMENT_TAG, "")).trim()
}

/**
 * HTML 图元：源码 + 参数默认值，与 template 二选一。
 * 前端模板求值与清洗在 canvas-kernel/template/html-symbol.mjs；这里只校验形状与
 * 「不能含嵌套执行容器/外链资源」的边界，不复制一份 HTML 解析器。
 */
private fun validateSymbolHtml(value: Any?, template: Any?) {
    if (value == null) return
    if (template != null) throw ValidationException("项目图元的模板与 HTML 只能二选一")
    val html = value as? Map<*, *> ?: throw ValidationException("项目图元 HTML 无效")
    if (html.keys.any { it !in setOf("source", "parameters", "script", "vueSource", "sourcePackage") }) {
        throw ValidationException("项目图元 HTML 包含未支持字段")
    }
    if (html["vueSource"] != null && html["vueSource"] !is String) throw ValidationException("Vue 源码无效")
    if (html.containsKey("sourcePackage")) {
        validateSymbolSourcePackage(html["sourcePackage"])
    }
    val source = html["source"] as? String
    if (source == null || source.isBlank()) {
        throw ValidationException("项目图元 HTML 源码无效")
    }
    // 作者常直接粘整段网页：只保留 head 里的样式与 body 内容，
    // 与前端 htmlSymbolFragment 保持同一条「文档 → 图元片段」规则。
    // 脚本正文不参与标签/属性正则检查，避免误伤 JS 字符串和比较表达式。
    val withoutScripts = HTML_INLINE_SCRIPT_BLOCK.replace(source) { match ->
        if (HTML_SCRIPT_SRC.containsMatchIn(match.groupValues[1])) {
            throw ValidationException("项目图元 HTML 不能引用外链脚本")
        }
        ""
    }
    val fragment = htmlSymbolFragment(withoutScripts)
    if (HTML_SYMBOL_EXTERNAL_URL.containsMatchIn(fragment)) {
        throw ValidationException("项目图元 HTML 不能引用外部样式或资源")
    }
    for (match in HTML_SYMBOL_TAG.findAll(fragment)) {
        val tag = match.groupValues[1].lowercase(Locale.ROOT)
        if (tag in HTML_SYMBOL_FORBIDDEN) {
            throw ValidationException("项目图元 HTML 不允许 <$tag>：不支持嵌套执行容器、外链或媒体元素")
        }
    }
    if (HTML_SYMBOL_EVENT_ATTRIBUTE.containsMatchIn(fragment)) {
        throw ValidationException("项目图元 HTML 不能用事件属性（onclick 之类）：交互请用图元实例的「事件绑定」")
    }
    if (HTML_SYMBOL_INLINE_DOCUMENT.containsMatchIn(fragment)) {
        throw ValidationException("项目图元 HTML 不能用 srcdoc 内联文档")
    }
    if (HTML_SYMBOL_SCRIPT_URL.containsMatchIn(fragment)) {
        throw ValidationException("项目图元 HTML 不能使用 javascript: 链接")
    }
    val rawParameters = html["parameters"] ?: emptyList<Any?>()
    val parameters = rawParameters as? List<*> ?: throw ValidationException("项目图元 HTML 参数无效")
    if (parameters.size > 32) throw ValidationException("项目图元 HTML 最多支持 32 个参数")
    val names = mutableSetOf<String>()
    for (parameterValue in parameters) {
        val parameter = parameterValue as? Map<*, *> ?: throw ValidationException("项目图元 HTML 参数无效")
        if (parameter.keys.any { it !in setOf("name", "type", "value") }) {
            throw ValidationException("项目图元 HTML 参数包含未支持字段")
        }
        val name = parameter["name"] as? String
        if (name == null || !SYMBOL_ID.matches(name) || !names.add(name)) {
            throw ValidationException("项目图元 HTML 参数名无效或重复")
        }
        val type = parameter["type"] as? String
        if (type !in SYMBOL_TEMPLATE_TYPES) throw ValidationException("项目图元 HTML 参数类型无效")
        val defaultValue = parameter["value"]
        val valid = when (type) {
            "number" -> (defaultValue as? Number)?.toDouble()?.isFinite() == true
            "boolean" -> defaultValue is Boolean
            else -> defaultValue is String && defaultValue.length <= 2000
        }
        if (!valid) throw ValidationException("项目图元 HTML 参数默认值与类型不一致")
    }
    val script = html["script"]
    if (script != null) {
        if (script !is String) {
            throw ValidationException("项目图元取值脚本无效")
        }
        val scriptLines = script.split('\n')
        scriptLines.forEachIndexed { index, raw ->
            val line = raw.trim()
            if (line.isNotEmpty() && !line.startsWith("//") && !HTML_SYMBOL_SCRIPT_LINE.matches(line)) {
                throw ValidationException("项目图元取值脚本第 ${index + 1} 行只支持「变量名 = 表达式」")
            }
        }
    }
}

/**
 * 标准 SVG 图元：只保存「AI / 设计工具产出的原始 SVG」。
 * 解析与取色映射在画布内核 template/svg-symbol.mjs，落库后的绘制仍走 parts；
 * 这里只校验形状与「不能含可执行内容/外链」的硬边界，不复制一份 XML 解析器。
 */
private fun validateSymbolSvg(value: Any?, template: Any?, html: Any?) {
    if (value == null) return
    if (template != null || html != null) {
        throw ValidationException("项目图元的模板、HTML 与 SVG 只能三选一")
    }
    val svg = value as? Map<*, *> ?: throw ValidationException("项目图元 SVG 无效")
    if (svg.keys.any { it != "source" }) {
        throw ValidationException("项目图元 SVG 包含未支持字段")
    }
    val source = svg["source"] as? String
    if (source.isNullOrBlank()) {
        throw ValidationException("项目图元 SVG 源码无效")
    }
    if (DANGEROUS_SVG.containsMatchIn(source)) {
        throw ValidationException("项目图元 SVG 不能包含脚本、事件或外链资源")
    }
}

/**
 * 图表图元：只保存「类型 + 展示参数 + 示例数据」，绘制几何在画布内核
 * template/chart-symbol.mjs，运行时按接口数据重新生成 parts。
 */
private val CHART_KINDS = setOf("LINE", "BAR", "PIE", "GAUGE", "RADAR")
private val CHART_FIELDS = setOf("kind", "label", "unit", "decimals", "min", "max", "data", "series")

private fun validateSymbolChart(value: Any?, template: Any?, html: Any?, svg: Any?) {
    if (value == null) return
    if (template != null || html != null || svg != null) {
        throw ValidationException("图元的模板、HTML、SVG 与图表只能四选一")
    }
    val chart = value as? Map<*, *> ?: throw ValidationException("图表图元无效")
    if (chart.keys.any { it !in CHART_FIELDS }) throw ValidationException("图表图元包含未支持字段")
    if (chart["kind"] !in CHART_KINDS) throw ValidationException("图表类型只支持 LINE、BAR、PIE、GAUGE、RADAR")
    for (key in listOf("label", "unit")) {
        val text = chart[key] ?: continue
        if (text !is String || text.length > 80) throw ValidationException("图表文本字段无效")
    }
    val decimals = chart["decimals"] ?: 1
    if (decimals !is Number || decimals.toDouble() % 1.0 != 0.0 || decimals.toInt() !in 0..6) {
        throw ValidationException("图表小数位应为 0 至 6 的整数")
    }
    for (key in listOf("min", "max")) {
        val number = chart[key] ?: continue
        if ((number as? Number)?.toDouble()?.isFinite() != true) throw ValidationException("图表量程应为有限数值")
    }
    (chart["data"] as? List<*>)?.let { data ->
        if (data.size > 240) throw ValidationException("图表示例数据不超过 240 项")
    }
    (chart["series"] as? List<*>)?.let { series ->
        if (series.size > 6) throw ValidationException("图表最多 6 个序列")
    }
}

private fun symbolNumber(value: Any?, minimum: Double, maximum: Double): Boolean {
    val number = (value as? Number)?.toDouble() ?: return false
    return number.isFinite() && number in minimum..maximum
}

/**
 * 接口资产内容校验只有一份实现：`OnlineOpenApiContent`（`online-openapi` 包）。
 * 这里保留同名入口，既有调用方（资产保存、导入、脚本沙箱）不受影响。
 */
internal fun validateApiContent(content: Map<String, Any?>) = OnlineOpenApiContent.validate(content)

/**
 * 脚本资产内容：源码 + 说明。
 * 源码的语法与运行语义由共享解释器负责（保存路径会先过引用守卫），这里只做形状与长度约束，
 * 避免两处各写一份语法规则而漂移。
 */
internal const val SCRIPT_MAX_SOURCE = 65536


internal fun validateScriptContent(content: Map<String, Any?>) {
    val source = content["source"]
    if (source !is String || source.isBlank()) {
        throw ValidationException("脚本源码不能为空")
    }
    // 语法校验放在引用守卫里（那里能用到共享解释器的异步接口），本函数只做形状与长度约束。
    if (source.length > SCRIPT_MAX_SOURCE) {
        throw ValidationException("脚本源码不得超过 $SCRIPT_MAX_SOURCE 个字符")
    }
    content["description"]?.let {
        val description = it as? String ?: throw ValidationException("脚本说明应为文本")
        if (description.length > 200 || description.any { char -> char.code < 32 }) {
            throw ValidationException("脚本说明不得超过 200 个字符")
        }
    }
}

/**
 * 函数参数类型契约：`paramTypes` 的键必须是同名参数，值只能是 number/string/boolean。
 * 不声明（或整块省略）时参数保持不检查，旧函数定义与调用行为不变。
 */
private fun validateFunctionParameterTypes(content: Map<String, Any?>, parameters: List<String>) {
    val declared = content["paramTypes"] ?: return
    if (declared !is Map<*, *>) {
        throw ValidationException("函数参数类型应为对象")
    }
    val names = parameters.toSet()
    for ((key, value) in declared) {
        val name = key as? String ?: throw ValidationException("函数参数类型应为对象")
        if (name !in names) {
            throw ValidationException("参数类型 $name 没有同名参数")
        }
        if (value !in FUNCTION_PARAMETER_TYPES) {
            throw ValidationException("函数参数类型只支持 number、string 或 boolean")
        }
    }
}

internal val FUNCTION_PARAMETER_TYPES = setOf("number", "string", "boolean")

/** 大屏组件协议；与画面共用变量绑定语义，但只保存引用与摆放。 */
private val DASHBOARD_WIDGET_TYPES = setOf("SYMBOL", "SCREEN_REF", "CHART", "METRIC", "TEXT", "CLOCK")
private val DASHBOARD_CHART_KINDS = setOf("LINE", "BAR", "PIE", "GAUGE", "RADAR")
private val DASHBOARD_WIDGET_ID = Regex("[A-Za-z0-9_-]{1,80}")

internal fun validateDashboardContent(content: Map<String, Any?>) {
    val version = (content["version"] as? Number)?.toInt()
    if (version != 1) {
        throw ValidationException("大屏协议版本应为 1")
    }
    val canvas = content["canvas"] as? Map<*, *> ?: throw ValidationException("大屏缺少画布设置")
    val width = (canvas["width"] as? Number)?.toDouble()
    val height = (canvas["height"] as? Number)?.toDouble()
    if (width == null || height == null || width !in 320.0..8192.0 || height !in 320.0..8192.0) {
        throw ValidationException("大屏画布尺寸应在 320 至 8192 之间")
    }
    val widgets = content["widgets"] as? List<*> ?: throw ValidationException("大屏缺少组件列表")
    if (widgets.size > 300) {
        throw ValidationException("一个大屏最多放置 300 个组件")
    }
    val seen = mutableSetOf<String>()
    for (widget in widgets) {
        val item = widget as? Map<*, *> ?: throw ValidationException("大屏组件应为对象")
        val id = item["id"] as? String ?: throw ValidationException("大屏组件缺少标识")
        if (!DASHBOARD_WIDGET_ID.matches(id) || !seen.add(id)) {
            throw ValidationException("大屏组件标识需唯一且使用字母、数字、下划线和连字符")
        }
        val type = item["type"] as? String
        if (type !in DASHBOARD_WIDGET_TYPES) {
            throw ValidationException("大屏组件类型不在允许范围内")
        }
        validateDashboardRect(item["rect"])
        when (type) {
            "SYMBOL" -> requireText(item, "symbol", 80)
            "SCREEN_REF" -> requireText(item, "viewId", 80)
            "CHART" -> {
                if (item["chart"] !in DASHBOARD_CHART_KINDS) {
                    throw ValidationException("图表类型不在允许范围内")
                }
                val sources = item["sources"] as? List<*> ?: emptyList<Any?>()
                if (sources.size > 8) {
                    throw ValidationException("一个图表最多关联 8 个数据源")
                }
                sources.forEach { source ->
                    val binding = source as? Map<*, *> ?: throw ValidationException("图表数据源应为对象")
                    requireText(binding, "variableId", 80)
                }
            }
            "TEXT" -> {
                val text = item["text"] as? String ?: throw ValidationException("文本组件缺少内容")
                if (text.length > 4000) {
                    throw ValidationException("文本组件内容不得超过 4000 个字符")
                }
            }
            else -> Unit
        }
        validateDashboardBinding(item["binding"])
    }
}

@Suppress("UNCHECKED_CAST")
private fun validateDashboardRect(value: Any?) {
    val rect = value as? List<*> ?: throw ValidationException("大屏组件缺少位置尺寸")
    if (rect.size != 4) {
        throw ValidationException("大屏组件位置尺寸应为四个数值")
    }
    val numbers = rect.map { (it as? Number)?.toDouble() }
    if (numbers.any { it == null || !it.isFinite() || it < -8192.0 || it > 8192.0 }) {
        throw ValidationException("大屏组件位置尺寸超出允许范围")
    }
    if (numbers[2]!! <= 0.0 || numbers[3]!! <= 0.0) {
        throw ValidationException("大屏组件宽高必须为正数")
    }
}

private fun validateDashboardBinding(value: Any?) {
    val binding = value as? Map<*, *> ?: return
    val variableId = binding["variableId"] as? String
    val deviceId = binding["deviceId"] as? String
    if (variableId == null && deviceId == null) {
        return
    }
    if (variableId != null && !DASHBOARD_WIDGET_ID.matches(variableId)) {
        throw ValidationException("大屏组件绑定的变量标识不合法")
    }
    if (variableId == null && !deviceId.isNullOrBlank()) {
        requireText(binding, "key", 255)
        val maxAge = (binding["maxAgeMillis"] as? Number)?.toLong() ?: 30000
        if (maxAge !in 1000..3600000) {
            throw ValidationException("设备绑定的有效时间应为 1 秒至 1 小时")
        }
    }
}

/** 大屏引用的租户变量：组件绑定与图表数据源。 */
private fun dashboardVariables(content: Map<String, Any?>): Set<String> {
    val widgets = content["widgets"] as? List<*> ?: return emptySet()
    val ids = mutableSetOf<String>()
    for (widget in widgets) {
        val item = widget as? Map<*, *> ?: continue
        (item["binding"] as? Map<*, *>)?.get("variableId")?.let { if (it is String) ids.add(it) }
        val sources = item["sources"] as? List<*> ?: continue
        for (source in sources) {
            ((source as? Map<*, *>)?.get("variableId") as? String)?.let(ids::add)
        }
    }
    return ids
}

internal fun validateDashboardReferences(content: Map<String, Any?>, assets: List<ScadaAsset>) {
    val variables = assets.filter { it.kind == "VARIABLE" }.map { it.id }.toSet()
    if (!variables.containsAll(dashboardVariables(content))) {
        throw ValidationException("大屏引用了不存在或不属于当前租户的变量")
    }
    val screens = assets.filter { it.kind == "SCREEN" }.map { it.code }.toSet()
    if (!screens.containsAll(dashboardScreens(content))) {
        throw ValidationException("大屏引用了不存在或不属于当前租户的画面")
    }
}

private fun dashboardScreens(content: Map<String, Any?>): Set<String> =
    (content["widgets"] as? List<*>).orEmpty().mapNotNull { widget ->
        val item = widget as? Map<*, *>
        if (item?.get("type") == "SCREEN_REF") item["viewId"] as? String else null
    }.toSet()

private fun requireText(content: Map<*, *>, key: String, maximum: Int) {
    val value = content[key] as? String
    if (value.isNullOrBlank() || value.length > maximum) {
        throw ValidationException("$key 缺失或超出长度限制")
    }
}

internal fun drawingVariables(content: Map<String, Any?>): Set<String> {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return emptySet()
    val objects = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
    return objects.mapNotNull { node ->
        val binding = (node as? Map<*, *>)?.get("binding") as? Map<*, *>
        binding?.get("variableId") as? String
    }.toSet()
}

/**
 * 图纸按 code 引用、且没有内联快照的图元。
 *
 * 这里不能只留 `custom_`：内置图元已经是数据库里的真实资产（迁移种入），
 * 发布包要按引用把它们的定义一起带走，前端才画得出来。
 * 只有「发布包里必须有定义」的强制约束留给 [validateDrawingReferences]。
 */
internal fun drawingSymbols(content: Map<String, Any?>): Set<String> {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return emptySet()
    val nodes = drawing["nodes"] as? List<*> ?: return emptySet()
    return nodes.filter { (it as? Map<*, *>)?.get("symbolSnapshot") == null }
        .mapNotNull { (it as? Map<*, *>)?.get("symbol") as? String }
        .toSet()
}

private val DRAWING_APPEARANCE_OPERATORS = setOf("lt", "lte", "eq", "gte", "gt", "between")
private val DRAWING_COLOR = Regex("^(none|#[0-9a-fA-F]{6})$")

/** 属性变化规则只接受有限比较与纯色结果，运行时不执行画面内脚本。 */
private fun validateDrawingAppearanceRules(content: Map<String, Any?>) {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
    val shapes = drawing["shapes"] as? List<*> ?: return
    for (shapeValue in shapes) {
        val shape = shapeValue as? Map<*, *> ?: throw ValidationException("画面形状格式不正确")
        val rawRules = shape["appearanceRules"] ?: continue
        val rules = rawRules as? List<*> ?: throw ValidationException("属性变化规则应为列表")
        if (rules.size > 16 || shape["binding"] !is Map<*, *>) {
            throw ValidationException("属性变化规则需要点位绑定且最多 16 条")
        }
        for (ruleValue in rules) {
            val rule = ruleValue as? Map<*, *> ?: throw ValidationException("属性变化规则格式不正确")
            val operator = rule["operator"] as? String
            val value = (rule["value"] as? Number)?.toDouble()
            val value2 = (rule["value2"] as? Number)?.toDouble()
            val fillValue = rule["fill"]
            val strokeValue = rule["stroke"]
            val fill = fillValue as? String
            val stroke = strokeValue as? String
            val hidden = rule["hidden"]
            val invalidRange = operator == "between" && (value2 == null || !value2.isFinite() || value == null || value2 <= value)
            val invalidNumber = value == null || !value.isFinite() || value !in -1e15..1e15 ||
                (operator == "between" && value2 != null && value2 !in -1e15..1e15)
            val invalidOutput = (rule.containsKey("fill") && fill == null) ||
                (rule.containsKey("stroke") && stroke == null) ||
                (rule.containsKey("hidden") && hidden !is Boolean)
            val unknownFields = rule.keys.any { it !in setOf("operator", "value", "value2", "fill", "stroke", "hidden") }
            if (operator !in DRAWING_APPEARANCE_OPERATORS || invalidNumber || invalidRange || invalidOutput || unknownFields) {
                throw ValidationException("属性变化规则格式或阈值不正确")
            }
            if ((fill != null && !DRAWING_COLOR.matches(fill)) || (stroke != null && !DRAWING_COLOR.matches(stroke))) {
                throw ValidationException("属性变化规则颜色只支持 none 或六位十六进制")
            }
        }
    }
}

private val DRAWING_OUTPUT_MODES = setOf("auto", "numeric", "discrete", "string")
private val DRAWING_TEXT_ALIGNMENTS = setOf("left", "center", "right")
private val DRAWING_NUMBER_FORMATS = setOf("decimal", "scientific", "hex", "octal", "binary")
private val DRAWING_TEXT_OVERFLOWS = setOf("show", "hide", "ellipsis")
private val DRAWING_TEXT_WRAPS = setOf("none", "normal", "break")

/** 文本输出格式只接受有限白名单，避免存入渲染器选项或任意模板。 */
private fun validateDrawingOutputs(content: Map<String, Any?>) {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
    val shapes = drawing["shapes"] as? List<*> ?: return
    for (shapeValue in shapes) {
        val shape = shapeValue as? Map<*, *> ?: throw ValidationException("画面形状格式不正确")
        val raw = shape["output"] ?: continue
        val output = raw as? Map<*, *> ?: throw ValidationException("形状输出配置应为对象")
        if (shape["kind"] != "text" || shape["binding"] !is Map<*, *>) {
            throw ValidationException("输出值配置仅支持已绑定的文本形状")
        }
        val allowed = setOf(
            "mode", "alignment", "decimals", "integerDigits", "numberFormat", "trueText", "falseText",
            "overflow", "wrap", "autoFit", "minFontSize",
        )
        if (output.keys.any { it !in allowed }) throw ValidationException("形状输出配置包含未支持字段")
        val mode = output["mode"] ?: "auto"
        val alignment = output["alignment"] ?: "center"
        val numberFormat = output["numberFormat"] ?: "decimal"
        if (mode !is String || mode !in DRAWING_OUTPUT_MODES || alignment !is String || alignment !in DRAWING_TEXT_ALIGNMENTS ||
            numberFormat !is String || numberFormat !in DRAWING_NUMBER_FORMATS
        ) {
            throw ValidationException("形状输出格式不正确")
        }
        val decimals = output["decimals"] ?: 2
        val integerDigits = output["integerDigits"] ?: 1
        if (decimals !is Number || decimals.toDouble() % 1.0 != 0.0 || decimals.toInt() !in 0..6 ||
            integerDigits !is Number || integerDigits.toDouble() % 1.0 != 0.0 || integerDigits.toInt() !in 1..12
        ) throw ValidationException("形状数值位数不正确")
        if (mode != "numeric" && numberFormat != "decimal") throw ValidationException("数值格式仅支持模拟值输出")
        for (key in listOf("trueText", "falseText")) {
            val text = output[key] ?: continue
            if (text !is String || text.length > 80) throw ValidationException("离散值文本不正确")
        }
        validateDrawingTextFit(output, shape)
    }
}

/** 文本排版：溢出与换行只接受白名单，字号下限必须落在设计字号以内。 */
private fun validateDrawingTextFit(output: Map<*, *>, shape: Map<*, *>) {
    val overflow = output["overflow"] ?: "show"
    if (overflow !is String || overflow !in DRAWING_TEXT_OVERFLOWS) {
        throw ValidationException("文本溢出方式不正确")
    }
    val wrap = output["wrap"] ?: "normal"
    if (wrap !is String || wrap !in DRAWING_TEXT_WRAPS) {
        throw ValidationException("文本换行方式不正确")
    }
    val autoFit = output["autoFit"] ?: false
    if (autoFit !is Boolean) throw ValidationException("文本自动缩放标记不正确")
    val minFontSize = output["minFontSize"] ?: 8
    if (minFontSize !is Number || minFontSize.toDouble() % 1.0 != 0.0 || minFontSize.toInt() !in 6..256) {
        throw ValidationException("文本最小字号不正确")
    }
    if (autoFit) {
        val fontSize = (shape["fontSize"] as? Number)?.toDouble() ?: 24.0
        if (minFontSize.toDouble() > fontSize) {
            throw ValidationException("文本最小字号不能大于设计字号")
        }
    }
}

private val DRAWING_ANIMATION_RANGES = mapOf(
    "scale" to (0.05..8.0),
    "rotation" to (-360.0..360.0),
    "x" to (-8192.0..8192.0),
    "y" to (-8192.0..8192.0),
)

/** 几何动画只允许有限数值映射，限制输出范围避免恶意图纸撑爆画布坐标。 */
private fun validateDrawingAnimations(content: Map<String, Any?>) {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
    // 符号图元与基本形状共用同一套线性几何动画约束。
    val shapes = (drawing["shapes"] as? List<*>).orEmpty() + (drawing["nodes"] as? List<*>).orEmpty()
    for (shapeValue in shapes) {
        val shape = shapeValue as? Map<*, *> ?: throw ValidationException("画面形状格式不正确")
        val raw = shape["animations"]
        val originRaw = shape["animationOrigin"]
        if (raw == null && originRaw == null) continue
        val animations = raw as? Map<*, *> ?: throw ValidationException("几何动画配置应为对象")
        if (shape["binding"] !is Map<*, *> || animations.isEmpty()) {
            throw ValidationException("几何动画需要点位绑定且至少包含一项")
        }
        for ((targetValue, mappingValue) in animations) {
            val target = targetValue as? String
                ?: throw ValidationException("几何动画目标不正确")
            val outputRange = DRAWING_ANIMATION_RANGES[target]
                ?: throw ValidationException("几何动画目标不支持：$target")
            val mapping = mappingValue as? Map<*, *>
                ?: throw ValidationException("几何动画映射应为对象")
            val allowedFields = mutableSetOf("inputMin", "inputMax", "outputMin", "outputMax")
            if (target == "scale") allowedFields += "axis"
            if (mapping.keys.any { it !in allowedFields }) {
                throw ValidationException("几何动画映射包含未支持字段")
            }
            if (target == "scale" && mapping["axis"] != null && mapping["axis"] !in setOf("both", "x", "y")) {
                throw ValidationException("缩放方向不正确")
            }
            val inputMin = (mapping["inputMin"] as? Number)?.toDouble()
            val inputMax = (mapping["inputMax"] as? Number)?.toDouble()
            val outputMin = (mapping["outputMin"] as? Number)?.toDouble()
            val outputMax = (mapping["outputMax"] as? Number)?.toDouble()
            val invalidInput = inputMin == null || inputMax == null || !inputMin.isFinite() ||
                !inputMax.isFinite() || inputMin !in -1e12..1e12 || inputMax !in -1e12..1e12 || inputMax <= inputMin
            val invalidOutput = outputMin == null || outputMax == null || !outputMin.isFinite() ||
                !outputMax.isFinite() || outputMin !in outputRange || outputMax !in outputRange
            if (invalidInput || invalidOutput) {
                throw ValidationException("几何动画输入量程或输出范围不正确")
            }
        }
        if (originRaw != null) {
            if (animations["scale"] == null && animations["rotation"] == null) {
                throw ValidationException("变换中心只用于缩放或旋转动画")
            }
            val origin = originRaw as? Map<*, *> ?: throw ValidationException("变换中心应为对象")
            if (origin.keys.any { it !in setOf("x", "y") }) {
                throw ValidationException("变换中心包含未支持字段")
            }
            val originX = (origin["x"] as? Number)?.toDouble()
            val originY = (origin["y"] as? Number)?.toDouble()
            if (originX == null || originY == null || !originX.isFinite() || !originY.isFinite() ||
                originX !in 0.0..1.0 || originY !in 0.0..1.0
            ) {
                throw ValidationException("变换中心百分比不正确")
            }
        }
    }
}

private val DRAWING_INPUT_MODES = setOf("value", "slider")
private val DRAWING_INPUT_TYPES = setOf("number", "boolean", "string")
private val DRAWING_INPUT_DIRECTIONS = setOf("horizontal", "vertical")

/** 交互输入的目标只来自绑定；协议仅保存输入控件、安全区和操作优先级。 */
private fun validateDrawingInputs(content: Map<String, Any?>) {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
    val shapes = drawing["shapes"] as? List<*> ?: return
    for (shapeValue in shapes) {
        val shape = shapeValue as? Map<*, *> ?: throw ValidationException("画面形状格式不正确")
        val raw = shape["input"] ?: continue
        val input = raw as? Map<*, *> ?: throw ValidationException("形状交互输入应为对象")
        if (shape["binding"] !is Map<*, *>) throw ValidationException("交互输入必须绑定租户变量或设备点位")
        val allowed = setOf(
            "mode", "valueType", "direction", "minimum", "maximum", "step",
            "safeMinimum", "safeMaximum", "travel", "priority", "confirm",
        )
        if (input.keys.any { it !in allowed }) throw ValidationException("形状交互输入包含未支持字段")
        val mode = input["mode"] ?: "value"
        val valueType = input["valueType"] ?: "number"
        val direction = input["direction"] ?: "horizontal"
        val priority = input["priority"] ?: 0
        val confirm = input["confirm"] ?: true
        val travel = input["travel"] ?: 240
        if (mode !in DRAWING_INPUT_MODES || valueType !in DRAWING_INPUT_TYPES ||
            direction !in DRAWING_INPUT_DIRECTIONS || priority !is Number ||
            priority.toDouble() % 1.0 != 0.0 || priority.toInt() !in 0..255 || confirm !is Boolean ||
            travel !is Number || travel.toDouble() % 1.0 != 0.0 || travel.toInt() !in 80..1000
        ) throw ValidationException("形状交互输入格式不正确")
        if (mode == "slider" && valueType != "number") throw ValidationException("滑动杆只支持模拟值")
        val numericKeys = listOf("minimum", "maximum", "step", "safeMinimum", "safeMaximum")
        if (valueType != "number") {
            if (numericKeys.any(input::containsKey)) throw ValidationException("离散值或字符串输入不能配置数值范围")
            continue
        }
        val minimum = input.number("minimum", 0.0)
        val maximum = input.number("maximum", 100.0)
        val step = input.number("step", 1.0)
        val safeMinimum = input.number("safeMinimum", minimum)
        val safeMaximum = input.number("safeMaximum", maximum)
        if (maximum <= minimum || step <= 0 || step > maximum - minimum ||
            safeMinimum < minimum || safeMaximum > maximum || safeMaximum < safeMinimum
        ) throw ValidationException("形状交互输入量程或安全区不正确")
    }
}

private fun Map<*, *>.number(key: String, default: Double): Double {
    val value = this[key] ?: return default
    val number = (value as? Number)?.toDouble()
    if (number == null || !number.isFinite() || number !in -1e15..1e15) {
        throw ValidationException("形状交互输入数值不正确")
    }
    return number
}

private val DRAWING_DECORATION_FIELDS = setOf("enabled", "opacity", "color", "background", "border", "shadow")
private val DRAWING_DECORATION_BACKGROUND_FIELDS = setOf("color", "radius", "padding")
private val DRAWING_DECORATION_BORDER_FIELDS = setOf("color", "width", "radius", "dash")
private val DRAWING_DECORATION_SHADOW_FIELDS = setOf("color", "blur", "x", "y", "alpha")

/** 装饰段的未知字段一律拒绝，避免把导入数据里的脚本或渲染器参数透传给画布。 */
private fun decorationSection(
    decoration: Map<*, *>,
    key: String,
    label: String,
    fields: Set<String>,
): Map<*, *>? {
    val raw = decoration[key] ?: return null
    val section = raw as? Map<*, *> ?: throw ValidationException("装饰${label}应为对象")
    if (section.keys.any { it !in fields }) throw ValidationException("装饰${label}包含未支持字段")
    return section
}

/** 装饰颜色：背景允许 none 表示透明衬底，边框与阴影只接受六位十六进制。 */
private fun decorationColor(section: Map<*, *>, key: String, label: String, allowNone: Boolean) {
    if (!section.containsKey(key)) return
    val color = section[key] as? String
    if (color == null || !DRAWING_COLOR.matches(color) || (!allowNone && color == "none")) {
        throw ValidationException("装饰${label}颜色只支持${if (allowNone) "none 或" else ""}六位十六进制")
    }
}

/** 装饰数值只接受范围内的有限值；未给值时由画布补默认，保存侧不强制补齐。 */
private fun decorationNumber(
    section: Map<*, *>,
    key: String,
    range: ClosedFloatingPointRange<Double>,
    label: String,
) {
    if (!section.containsKey(key)) return
    val number = (section[key] as? Number)?.toDouble()
    if (number == null || !number.isFinite() || number !in range) {
        throw ValidationException("装饰${label}超出范围")
    }
}

/**
 * 图元装饰：背景、边框、阴影与整体透明度只描述外框，不读读数，因此不需要绑定。
 * 与 appearanceRules / animations 不同，任意图元（nodes 与 shapes）都能挂装饰。
 */
private fun validateDrawingDecorations(content: Map<String, Any?>) {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
    val objects = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
    for (objectValue in objects) {
        val item = objectValue as? Map<*, *> ?: throw ValidationException("画面对象格式不正确")
        if (item.containsKey("hidden") && item["hidden"] !is Boolean) {
            throw ValidationException("图元的隐藏标记应为布尔值")
        }
        val raw = item["decoration"] ?: continue
        val decoration = raw as? Map<*, *> ?: throw ValidationException("装饰配置应为对象")
        if (decoration.keys.any { it !in DRAWING_DECORATION_FIELDS }) {
            throw ValidationException("装饰配置包含未支持字段")
        }
        if (decoration.containsKey("enabled") && decoration["enabled"] !is Boolean) {
            throw ValidationException("装饰可见性开关应为布尔值")
        }
        decorationNumber(decoration, "opacity", 0.2..1.0, "透明度")
        decorationColor(decoration, "color", "图元", allowNone = false)
        decorationSection(decoration, "background", "背景", DRAWING_DECORATION_BACKGROUND_FIELDS)?.let { background ->
            decorationColor(background, "color", "背景", allowNone = true)
            decorationNumber(background, "radius", 0.0..64.0, "背景圆角")
            decorationNumber(background, "padding", 0.0..32.0, "背景内边距")
        }
        decorationSection(decoration, "border", "边框", DRAWING_DECORATION_BORDER_FIELDS)?.let { border ->
            decorationColor(border, "color", "边框", allowNone = false)
            decorationNumber(border, "width", 0.0..16.0, "边框宽度")
            decorationNumber(border, "radius", 0.0..64.0, "边框圆角")
            decorationNumber(border, "dash", 0.0..32.0, "边框虚线段")
        }
        decorationSection(decoration, "shadow", "阴影", DRAWING_DECORATION_SHADOW_FIELDS)?.let { shadow ->
            decorationColor(shadow, "color", "阴影", allowNone = false)
            decorationNumber(shadow, "blur", 0.0..64.0, "阴影模糊")
            decorationNumber(shadow, "x", -64.0..64.0, "阴影横向偏移")
            decorationNumber(shadow, "y", -64.0..64.0, "阴影纵向偏移")
            decorationNumber(shadow, "alpha", 0.0..1.0, "阴影透明度")
        }
    }
}

private val DRAWING_VISIBILITY_OPERATORS = setOf("eq", "ne", "gt", "gte", "lt", "lte", "truthy", "falsy")
private val DRAWING_VISIBILITY_KEY = Regex("^[A-Za-z_][A-Za-z0-9_.-]{0,63}$")

/**
 * 表单取值键：`<图元 id>#<字段名>`。
 *
 * 用井号而不是点号分隔：节点 id 允许连字符与中文，点号会和 id 自带的点号混在一起，
 * 无法在求值处无歧义拆分。与前端 runtime-state.mjs 的 FORM_KEY 保持一致。
 */
private val DRAWING_VISIBILITY_FORM_KEY = Regex("^([^#\\p{Cntrl}]{1,120})#([A-Za-z_][A-Za-z0-9_.-]{0,63})$")
private val DRAWING_VISIBILITY_SOURCES = setOf("state", "form")

/**
 * 显示条件：图元按画面级运行态决定是否参与渲染（弹窗、联动隐藏都走这里）。
 * 与 appearanceRules 的数值比较是两套语义，不共用算子集合。
 */
private fun validateDrawingVisibility(content: Map<String, Any?>) {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
    val objects = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
    for (objectValue in objects) {
        val item = objectValue as? Map<*, *> ?: throw ValidationException("画面对象格式不正确")
        val raw = item["visibleWhen"] ?: continue
        val condition = raw as? Map<*, *> ?: throw ValidationException("显示条件应为对象")
        if (condition.keys.any { it !in setOf("source", "key", "operator", "value") }) {
            throw ValidationException("显示条件包含未支持字段")
        }
        // 缺省来源是画面状态总线；旧文档不带 source，校验口径与告警文案保持不变。
        val source = condition["source"] as? String ?: "state"
        if (source !in DRAWING_VISIBILITY_SOURCES) throw ValidationException("显示条件的取值来源不支持")
        val key = condition["key"] as? String
        val pattern = if (source == "form") DRAWING_VISIBILITY_FORM_KEY else DRAWING_VISIBILITY_KEY
        if (key == null || !pattern.matches(key)) {
            val message = if (source == "form") "显示条件的表单键需写成「图元 id#字段名」"
            else "显示条件的状态键格式不正确"
            throw ValidationException(message)
        }
        val operator = condition["operator"] as? String ?: "eq"
        if (operator !in DRAWING_VISIBILITY_OPERATORS) throw ValidationException("显示条件的比较方式不支持")
        if (operator == "truthy" || operator == "falsy") {
            if (condition.containsKey("value")) throw ValidationException("真值判断不接受比较值")
            continue
        }
        if (!condition.containsKey("value")) throw ValidationException("显示条件缺少比较值")
        val value = condition["value"]
        val valid = value == null || value is Boolean ||
            (value as? Number)?.toDouble()?.isFinite() == true || (value is String && value.length <= 2000)
        if (!valid) throw ValidationException("显示条件的比较值只接受布尔、数值、文本或空")
    }
}

/**
 * 图元的接口取值：code 指向接口资产，path 只做点/下标访问，不执行表达式。
 * `$` 单独出现表示整个响应体：设备物模型点位接口返回裸标量（777 / true），根就是读数。
 *
 * 首段允许 `[n]`：响应根是数组时（列表类接口）字段路径天然从下标开始，试读面板摊平后
 * 第一条路径就是 `[0].name`；要求首段是标识符会让「点选字段 → 保存」必然失败。
 * 与前端 `scene-core.mjs#API_VALUE_PATH`、`api-value.mjs#parseValuePath`、
 * `scada-runtime/assets.mjs#VARIABLE_API_PATH` 是同一套语法，四处必须一起改。
 */
private val DRAWING_API_CODE = Regex("^[A-Za-z_][A-Za-z0-9_]{0,79}$")
private val DRAWING_API_PATH =
    Regex("^(?:\\[[0-9]{1,4}]|[A-Za-z_$][A-Za-z0-9_$]*)(?:\\.[A-Za-z_$][A-Za-z0-9_$]*|\\[[0-9]{1,4}])*$")

/** 接口取值脚本上限，与前端 scene.mjs 的 API_SCRIPT_MAX 一致。 */
private const val DRAWING_API_SCRIPT_MAX = 8192

/** 画面里绑定接口取值的图元 → 引用的接口资产标识。 */
private fun drawingApis(content: Map<String, Any?>): Set<String> {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return emptySet()
    val objects = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
    return objects.mapNotNull { node ->
        val binding = (node as? Map<*, *>)?.get("binding") as? Map<*, *> ?: return@mapNotNull null
        val api = binding["api"] as? Map<*, *> ?: return@mapNotNull null
        api["code"] as? String
    }.toSet()
}

private fun validateDrawingApiBindings(content: Map<String, Any?>) {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
    val objects = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
    for (objectValue in objects) {
        val item = objectValue as? Map<*, *> ?: throw ValidationException("画面对象格式不正确")
        val binding = item["binding"] as? Map<*, *> ?: continue
        val raw = binding["api"] ?: continue
        val api = raw as? Map<*, *> ?: throw ValidationException("接口取值应为对象")
        if (api.keys.any { it !in setOf("code", "path", "script", "maxAgeMillis") }) {
            throw ValidationException("接口取值包含未支持字段")
        }
        val code = api["code"] as? String
        val path = (api["path"] as? String)?.trim()?.takeIf { it.isNotEmpty() }
        val script = (api["script"] as? String)?.takeIf { it.isNotBlank() }
        val maxAge = (api["maxAgeMillis"] as? Number)?.toLong()
        // 取值方式二选一：字段路径（标量）或取值脚本（遍历/聚合），至少给一个。
        if (code == null || !DRAWING_API_CODE.matches(code) || (path == null && script == null) ||
            (path != null && (path.length > 200 || !DRAWING_API_PATH.matches(path))) ||
            (script != null && script.length > DRAWING_API_SCRIPT_MAX) ||
            maxAge == null || maxAge !in 1000..3600000) {
            throw ValidationException("接口取值的接口标识、取值方式或有效期不正确")
        }
        // 语法校验与 SCRIPT 资产同一条路径：解释器只有 Node 一份，Kotlin 侧不重复实现解析器。
        // 编辑器在失焦时用同一份解释器 parse() 即时提示，保存侧只做形状与长度约束。
        // 接口取值是图元唯一数据来源：同时写位号/点位会让两路读数互相覆盖。
        if (binding["variableId"] != null || binding["deviceId"] != null || binding["key"] != null) {
            throw ValidationException("图元绑定接口取值时不能再绑定位号或设备点位")
        }
    }
}

internal fun validateDrawingReferences(content: Map<String, Any?>, assets: List<ScadaAsset>) {
    drawingSymbolSnapshots(content).forEach { validateSymbolSnapshot(it) }
    validateDrawingFbd(content)
    validateDrawingEvents(content, assets)
    validateDrawingApiBindings(content)
    validateDrawingDataSources(content)
    validateDrawingVisibility(content)
    validateDrawingAppearanceRules(content)
    validateDrawingOutputs(content)
    validateDrawingAnimations(content)
    validateDrawingInputs(content)
    validateDrawingDecorations(content)
    val variables = assets.filter { it.kind == "VARIABLE" }.map { it.id }.toSet()
    if (!variables.containsAll(drawingVariables(content))) {
        throw ValidationException("画面引用了不存在或不属于当前租户的变量")
    }
    val symbols = assets.filter { it.kind == "SYMBOL" }.map { it.code }.toSet()
    // 插件图元（fbd-* / button-* / page-* 等）由前端插件注册表提供，库里本来没有行；
    // 只有项目图元 custom_* 必须能在库里查到——那是用户资产，缺了就是真的丢了。
    val missingSymbols = drawingSymbols(content).filter { it.startsWith(CUSTOM_SYMBOL_PREFIX) && it !in symbols }
    if (missingSymbols.isNotEmpty()) {
        throw ValidationException("画面引用了不存在或不属于当前租户的图库图元：${missingSymbols.sorted().joinToString()}")
    }
    val apis = assets.filter { it.kind == "API" }.map { it.code }.toSet()
    val missingApis = drawingApis(content) - apis
    if (missingApis.isNotEmpty()) {
        throw ValidationException("画面图元引用了不存在或不属于当前租户的接口：${missingApis.joinToString()}")
    }
}

internal fun references(asset: ScadaAsset, target: ScadaAsset): Boolean {
    // 接口变量按接口标识引用接口资产：删接口前必须拦住，否则变量会静默变成 BAD。
    if (asset.kind == "VARIABLE" && asset.content["source"] == "API") {
        return target.kind == "API" && asset.content["api"] == target.code
    }
    if (asset.kind == "FLOW" && target.kind == "SCRIPT") {
        val nodes = asset.content["nodes"] as? List<*> ?: return false
        return nodes.any { node ->
            val item = node as? Map<*, *>
            item?.get("type") == "SCRIPT" &&
                (item["config"] as? Map<*, *>)?.get("scriptCode") == target.code
        }
    }
    if (asset.kind == "SCREEN") {
        if (target.kind == "SYMBOL") {
            val nodes = (asset.content["scadaDrawing"] as? Map<*, *>)?.get("nodes") as? List<*> ?: return false
            return nodes.any { (it as? Map<*, *>)?.get("symbol") == target.code }
        }
        return target.id in drawingVariables(asset.content) ||
            DrawingActionReference(target.kind, target.code) in drawingActionReferences(asset.content) ||
            (target.kind == "API" && target.code in drawingApis(asset.content))
    }
    if (asset.kind == "CONTROL_LOGIC") {
        return target.kind == "VARIABLE" && target.id in controlVariables(asset.content)
    }
    if (asset.kind == "DASHBOARD") {
        return target.id in dashboardVariables(asset.content) ||
            (target.kind == "SCREEN" && target.code in dashboardScreens(asset.content))
    }
    // 脚本引用整段源码：位号与函数都可能出现在任何一行。
    val expression = when (asset.kind) {
        "SCRIPT" -> asset.content["source"] as? String ?: return false
        else -> (asset.content["expression"] ?: asset.content["body"]) as? String ?: return false
    }
    // 字符串字面量和行注释不是资产引用；函数局部参数也不引用租户变量。
    val source = expression.replace(Regex("\"(?:[^\"\\\\]|\\\\.)*\"|'[^\\r\\n]*"), " ")
    if (target.kind == "VARIABLE" && (asset.content["params"] as? List<*>)?.contains(target.code) == true) {
        return false
    }
    val suffix = if (target.kind == "FUNCTION") "\\s*\\(" else "\\b"
    return Regex("\\b${Regex.escape(target.code)}$suffix").containsMatchIn(source)
}

/** 流程节点类型；必须与前端 flow-graph.mjs 和后端解释器 ScadaFlowNodeType 一一对应。 */
private val FLOW_NODE_TYPES = setOf(
    "INJECT", "INTERVAL", "CONDITION", "FUNCTION",
    "DEVICE_READ", "DEVICE_WRITE", "DELAY", "LOG", "WS_OUT", "SCREEN_ACTION",
    // SCRIPT 节点调用租户里的脚本资产，形成「脚本资产 → 运行」闭环。
    "SCRIPT",
)
private val FLOW_NODE_ID = Regex("[A-Za-z0-9_-]{1,80}")

/**
 * 流程协议校验：节点标识唯一、类型在白名单内、连线端点存在且图无环。
 * 只校验结构与引用完整性；设备归属在保存前由 ScadaAssetStore.validateDevice 另行检查。
 */
internal fun validateFlowContent(content: Map<String, Any?>) {
    val version = (content["version"] as? Number)?.toInt()
    if (version != 1) {
        throw ValidationException("流程协议版本应为 1")
    }
    val nodes = content["nodes"] as? List<*> ?: throw ValidationException("流程缺少节点列表")
    if (nodes.size > 300) {
        throw ValidationException("一个流程最多放置 300 个节点")
    }
    val connectionItems = content["connections"] as? List<*> ?: throw ValidationException("流程缺少连线列表")
    if (connectionItems.size > 600) {
        throw ValidationException("一个流程最多放置 600 条连线")
    }
    val nodeIds = mutableSetOf<String>()
    for (node in nodes) {
        val item = node as? Map<*, *> ?: throw ValidationException("流程节点应为对象")
        val nodeId = item["nodeId"] as? String ?: throw ValidationException("流程节点缺少标识")
        if (!FLOW_NODE_ID.matches(nodeId) || !nodeIds.add(nodeId)) {
            throw ValidationException("流程节点标识需唯一且使用字母、数字、下划线和连字符")
        }
        val type = item["type"] as? String
        if (type !in FLOW_NODE_TYPES) {
            throw ValidationException("流程节点类型不在允许范围内：$type")
        }
        val config: Any = item["config"] ?: emptyMap<String, Any?>()
        if (config !is Map<*, *>) {
            throw ValidationException("流程节点配置应为对象")
        }
        if (type == "DEVICE_READ" || type == "DEVICE_WRITE") {
            val deviceId = config["deviceId"] as? String
            if (deviceId.isNullOrBlank()) {
                throw ValidationException("设备节点缺少设备标识")
            }
        }
        if (type == "SCRIPT") {
            val scriptCode = config["scriptCode"] as? String
            if (scriptCode.isNullOrBlank()) {
                throw ValidationException("脚本节点缺少脚本标识")
            }
            if (!Regex("[A-Za-z_][A-Za-z0-9_]{0,79}").matches(scriptCode)) {
                throw ValidationException("脚本节点的脚本标识不合法")
            }
        }
    }
    val flowConnections = mutableListOf<Pair<String, String>>()
    for (connection in connectionItems) {
        val item = connection as? Map<*, *> ?: throw ValidationException("流程连线应为对象")
        val from = item["fromNodeId"] as? String ?: throw ValidationException("流程连线缺少起点")
        val to = item["toNodeId"] as? String ?: throw ValidationException("流程连线缺少终点")
        if (from !in nodeIds || to !in nodeIds) {
            throw ValidationException("流程连线端点不存在：$from -> $to")
        }
        flowConnections += from to to
    }
    if (hasFlowCycle(nodeIds, flowConnections)) {
        throw ValidationException("流程存在环，数据流必须是有向无环图")
    }
}

/** 有向环检测：深度优先三色标记。 */
private fun hasFlowCycle(nodeIds: Set<String>, connections: List<Pair<String, String>>): Boolean {
    val outgoing = nodeIds.associateWith { mutableListOf<String>() }
    for ((from, to) in connections) {
        outgoing.getValue(from) += to
    }
    val state = mutableMapOf<String, Int>()
    fun visit(id: String): Boolean {
        when (state[id]) {
            1 -> return true
            2 -> return false
        }
        state[id] = 1
        for (next in outgoing.getValue(id)) {
            if (visit(next)) {
                return true
            }
        }
        state[id] = 2
        return false
    }
    return nodeIds.any { visit(it) }
}

/** 两种图共用稳定变量身份，供归档保护与工程包导入使用。 */
internal fun controlVariables(content: Map<String, Any?>): Set<String> =
    listOf("fbd", "sfc").flatMap { mode ->
        val tags = (content[mode] as? Map<*, *>)?.get("tags") as? List<*> ?: emptyList<Any>()
        tags.mapNotNull { (it as? Map<*, *>)?.get("variableId") as? String }
    }.toSet()
