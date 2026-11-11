package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

private val DRAWING_EVENT_TYPES = setOf(
    "LOAD", "CLICK", "DOUBLE_CLICK", "POINTER_DOWN", "POINTER_UP", "POINTER_HOLD",
    "CHANGE", "ENTER", "LEAVE", "TIMER",
)
private val DRAWING_ACTION_TYPES = setOf(
    "WRITE_DEVICE", "SET_VARIABLE", "SET_STATE", "RUN_FLOW", "RUN_SCRIPT", "OPEN_SCREEN",
    "SHOW_MESSAGE", "SHOW_DIALOG", "HTTP_REQUEST", "DELAY",
)
/** 画面级状态键：与前端 runtime-state 共用同一条命名规则，避免两套校验。 */
private val DRAWING_STATE_KEY = Regex("^[A-Za-z_][A-Za-z0-9_.-]{0,63}$")
private val DRAWING_STATE_OPERATORS = setOf("set", "toggle")
private val DRAWING_API_KEY = Regex("^[A-Za-z_][A-Za-z0-9_]{0,79}$")
private val DRAWING_EQUIVALENT_KEY = Regex(
    "^(?:Ctrl\\+)?(?:Alt\\+)?(?:Shift\\+)?(?:Meta\\+)?(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-9]|2[0-4])|" +
        "Arrow(?:Up|Down|Left|Right)|Enter|Escape|Space|Tab|Backspace|Delete|Home|End|PageUp|PageDown|Insert|" +
        "Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Enter))$",
)

internal data class DrawingActionReference(val type: String, val code: String)

/** 图纸事件只接受共享画布声明式协议；执行权限与目标仍由运行宿主复核。 */
internal fun validateDrawingEvents(content: Map<String, Any?>, assets: List<ScadaAsset>) {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return
    val objects = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
    val references = mutableSetOf<DrawingActionReference>()
    for (objectValue in objects) {
        val item = objectValue as? Map<*, *> ?: throw ValidationException("画面对象格式不正确")
        val rawBindings = item["eventBindings"] ?: continue
        val bindings = rawBindings as? List<*> ?: throw ValidationException("事件绑定应为列表")
        if (bindings.size > 20) throw ValidationException("每个对象最多配置 20 个事件")
        val identities = mutableSetOf<Pair<String, String?>>()
        var timerInterval: Long? = null
        for (bindingValue in bindings) {
            val binding = bindingValue as? Map<*, *> ?: throw ValidationException("事件绑定格式不正确")
            if (binding.keys.any { it !in setOf("event", "intervalMillis", "reactionMillis", "equivalentKey", "actions") }) {
                throw ValidationException("事件绑定包含未知字段")
            }
            val event = binding["event"] as? String
            if (event !in DRAWING_EVENT_TYPES) throw ValidationException("事件类型不在允许范围内")
            val equivalentKey = binding["equivalentKey"] as? String
            if (binding.containsKey("equivalentKey") &&
                (event !in setOf("CLICK", "DOUBLE_CLICK", "POINTER_DOWN", "POINTER_UP", "POINTER_HOLD") ||
                    equivalentKey == null || !DRAWING_EQUIVALENT_KEY.matches(equivalentKey))
            ) throw ValidationException("事件等价键格式不正确")
            if (!identities.add(event!! to equivalentKey)) throw ValidationException("事件绑定重复")
            if (event == "POINTER_HOLD") {
                val reaction = (binding["reactionMillis"] as? Number)?.toLong() ?: 500L
                if (reaction !in 0..9999) throw ValidationException("按住反应时间应为 0 至 9999 毫秒")
            } else if (binding.containsKey("reactionMillis")) {
                throw ValidationException("只有按住事件可配置反应时间")
            }
            if (event == "TIMER") {
                val interval = (binding["intervalMillis"] as? Number)?.toLong() ?: 1000L
                if (interval !in 100..86_400_000 || timerInterval != null && timerInterval != interval) {
                    throw ValidationException("同一对象的定时事件周期应一致且在允许范围内")
                }
                timerInterval = interval
            } else if (binding.containsKey("intervalMillis")) {
                throw ValidationException("只有定时事件可配置周期")
            }
            val actions = binding["actions"] as? List<*> ?: throw ValidationException("事件动作应为列表")
            if (actions.size > 20) throw ValidationException("每个事件最多配置 20 个动作")
            for (actionValue in actions) {
                val action = actionValue as? Map<*, *> ?: throw ValidationException("事件动作格式不正确")
                val allowed = setOf(
                    "type", "target", "source", "value", "expression", "flowKey", "scriptCode",
                    "title", "screenKey", "message", "delayMillis", "stateKey", "operator", "apiKey",
                )
                if (action.keys.any { it !in allowed }) throw ValidationException("事件动作包含未知字段")
                val type = action["type"] as? String
                if (type !in DRAWING_ACTION_TYPES) throw ValidationException("事件动作类型不在允许范围内")
                for (key in listOf("target", "expression", "flowKey", "scriptCode", "title", "screenKey", "message", "stateKey", "apiKey")) {
                    val value = action[key]
                    val limit = when (key) {
                        "target" -> 500
                        "apiKey" -> 80
                        else -> 2000
                    }
                    if (value != null && (value !is String || value.length > limit)) {
                        throw ValidationException("事件动作字段 $key 格式不正确")
                    }
                }
                val delay = action["delayMillis"]
                if (delay != null) {
                    val millis = (delay as? Number)?.toLong()
                    if (millis == null || millis !in 0..86_400_000) {
                        throw ValidationException("事件延迟不在允许范围内")
                    }
                }
                if (type == "SET_STATE") {
                    val stateKey = action["stateKey"] as? String
                    val operator = action["operator"] as? String ?: "set"
                    if (stateKey == null || !DRAWING_STATE_KEY.matches(stateKey)) {
                        throw ValidationException("画面状态键格式不正确")
                    }
                    if (operator !in DRAWING_STATE_OPERATORS) throw ValidationException("画面状态写入方式不支持")
                    if (operator == "set" && !action.containsKey("value")) {
                        throw ValidationException("写入画面状态需要提供值")
                    }
                    if (operator == "toggle" && action.containsKey("value")) {
                        throw ValidationException("取反画面状态不能同时提供值")
                    }
                } else if (action.containsKey("stateKey") || action.containsKey("operator")) {
                    throw ValidationException("只有写入画面状态的动作可以配置状态字段")
                }
                val apiKey = action["apiKey"] as? String
                if (type == "HTTP_REQUEST") {
                    // 接口资产与直接 URL 二选一：同一个动作不允许两份地址来源。
                    if ((apiKey == null) == (action["target"] == null)) {
                        throw ValidationException("HTTP 动作需要且只能选择接口资产或填写地址")
                    }
                    if (apiKey != null && !DRAWING_API_KEY.matches(apiKey)) {
                        throw ValidationException("HTTP 动作的接口资产标识不合法")
                    }
                } else if (apiKey != null) {
                    throw ValidationException("只有 HTTP 动作可以引用接口资产")
                }
                when (type) {
                    "RUN_FLOW" -> references += DrawingActionReference("FLOW", requireActionCode(action, "flowKey"))
                    "RUN_SCRIPT" -> references += DrawingActionReference("SCRIPT", requireActionCode(action, "scriptCode"))
                    "OPEN_SCREEN" -> references += DrawingActionReference("SCREEN", requireActionCode(action, "screenKey"))
                    "HTTP_REQUEST" -> apiKey?.let { references += DrawingActionReference("API", it) }
                }
            }
        }
    }
    for (reference in references) {
        if (assets.none { it.kind == reference.type && it.code == reference.code }) {
            throw ValidationException("事件引用了不存在或不属于当前租户的${reference.type}资产：${reference.code}")
        }
    }
}

private fun requireActionCode(action: Map<*, *>, key: String): String {
    val value = action[key] as? String
    if (value.isNullOrBlank() || value.length > 160) throw ValidationException("事件动作缺少 $key")
    return value
}

internal fun drawingActionReferences(content: Map<String, Any?>): Set<DrawingActionReference> {
    val drawing = content["scadaDrawing"] as? Map<*, *> ?: return emptySet()
    val objects = (drawing["nodes"] as? List<*>).orEmpty() + (drawing["shapes"] as? List<*>).orEmpty()
    return objects.flatMap { item ->
        val bindings = (item as? Map<*, *>)?.get("eventBindings") as? List<*> ?: emptyList<Any?>()
        bindings.flatMap { binding ->
            val actions = (binding as? Map<*, *>)?.get("actions") as? List<*> ?: emptyList<Any?>()
            actions.mapNotNull { actionValue ->
                val action = actionValue as? Map<*, *> ?: return@mapNotNull null
                when (action["type"]) {
                    "RUN_FLOW" -> (action["flowKey"] as? String)?.let { DrawingActionReference("FLOW", it) }
                    "RUN_SCRIPT" -> (action["scriptCode"] as? String)?.let { DrawingActionReference("SCRIPT", it) }
                    "OPEN_SCREEN" -> (action["screenKey"] as? String)?.let { DrawingActionReference("SCREEN", it) }
                    "HTTP_REQUEST" -> (action["apiKey"] as? String)?.let { DrawingActionReference("API", it) }
                    else -> null
                }
            }
        }
    }.toSet()
}
