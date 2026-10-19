package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

/**
 * 位号的报警限：高高限、高限、低限、低低限与报警等级。
 * 这里只定义阈值与实时报警状态；报警记录仍由既有规则引擎与告警表产生，不在此另建一套。
 */
internal val SCADA_ALARM_KEYS = setOf("level", "hihi", "hi", "lo", "lolo", "deadband")

internal val SCADA_ALARM_LEVELS = setOf("WARN", "ALARM", "CRITICAL")

internal const val SCADA_ALARM_MAX_ABSOLUTE = 1.0e12

internal val SCADA_ALARM_STATES = setOf("NORMAL", "HI", "HIHI", "LO", "LOLO")

/** 校验可选的 `alarm` 块：只对数值变量有效，阈值必须与量程相容且顺序正确。 */
internal fun validateVariableAlarm(content: Map<String, Any?>, type: String?) {
    val alarm = content["alarm"] ?: return
    if (alarm !is Map<*, *>) {
        throw ValidationException("位号报警配置应为对象")
    }
    val unknown = alarm.keys.mapNotNull { (it as? String)?.takeIf { key -> key !in SCADA_ALARM_KEYS } }
    if (unknown.isNotEmpty() || alarm.keys.any { it !is String }) {
        throw ValidationException("位号报警配置只支持报警等级、报警死区与四个限值")
    }
    if (type != "number") {
        throw ValidationException("只有数值变量可以配置报警限")
    }
    alarm["level"]?.let {
        val level = it as? String ?: throw ValidationException("报警等级应为文本")
        if (level !in SCADA_ALARM_LEVELS) {
            throw ValidationException("报警等级应为 WARN、ALARM 或 CRITICAL")
        }
    }
    alarm["deadband"]?.let {
        val deadband = (it as? Number)?.toDouble() ?: throw ValidationException("报警死区应为数值")
        if (!deadband.isFinite() || deadband < 0.0 || deadband > SCADA_ALARM_MAX_ABSOLUTE) {
            throw ValidationException("报警死区应为 0 至 1e12 之间的数值")
        }
    }
    val limits = linkedMapOf<String, Double?>(
        "lolo" to null, "lo" to null, "hi" to null, "hihi" to null,
    )
    for (key in limits.keys) {
        alarm[key]?.let { limits[key] = bound(it, key) }
    }
    // 顺序按低低限 ≤ 低限 ≤ 高限 ≤ 高高限 逐对比较；中间留空的限值不参与比较。
    val order = listOf("lolo", "lo", "hi", "hihi").map { limits[it] }
    for (index in 0 until order.size - 1) {
        val left = order[index] ?: continue
        val right = (index + 1 until order.size).firstNotNullOfOrNull { order[it] } ?: continue
        if (left > right) {
            throw ValidationException("报警限顺序应为低低限 ≤ 低限 ≤ 高限 ≤ 高高限")
        }
    }
    // 限值必须落在量程内，否则画面上的量程与报警永远对不上。
    val engineering = engineering(content)
    val min = engineering.rangeMin
    val max = engineering.rangeMax
    if (min != null || max != null) {
        for ((key, value) in limits) {
            if (value == null) continue
            if (min != null && value < min) throw ValidationException("报警限值低于量程下限：$key")
            if (max != null && value > max) throw ValidationException("报警限值高于量程上限：$key")
        }
    }
}

private fun bound(value: Any?, label: String): Double {
    val number = (value as? Number)?.toDouble() ?: throw ValidationException("报警限值 $label 应为数值")
    if (!number.isFinite() || kotlin.math.abs(number) > SCADA_ALARM_MAX_ABSOLUTE) {
        throw ValidationException("报警限值 $label 超出允许范围")
    }
    return number
}

/** 读取生效的报警配置；内容已通过校验，这里只做取值与缺省。 */
internal fun alarmConfig(content: Map<String, Any?>): ScadaAlarmConfig {
    val block = content["alarm"] as? Map<*, *> ?: return ScadaAlarmConfig(null, null, null, null, null, 0.0)
    fun at(key: String): Double? = (block[key] as? Number)?.toDouble()
    return ScadaAlarmConfig(
        (block["level"] as? String)?.takeIf { it in SCADA_ALARM_LEVELS },
        at("hihi"), at("hi"), at("lo"), at("lolo"),
        (at("deadband") ?: 0.0).coerceAtLeast(0.0),
    )
}

internal data class ScadaAlarmConfig(
    val level: String?,
    val hihi: Double?,
    val hi: Double?,
    val lo: Double?,
    val lolo: Double?,
    val deadband: Double,
) {
    val configured: Boolean get() = level != null || hihi != null || hi != null || lo != null || lolo != null
}

/** 实时报警状态；只有数值、且质量正常时才判定，其余情况保持 NORMAL 由质量字段表达。 */
internal data class ScadaAlarmState(val state: String, val limit: Double?, val level: String?) {
    val active: Boolean get() = state != "NORMAL"
}

private val SCADA_ALARM_NORMAL = ScadaAlarmState("NORMAL", null, null)

/**
 * 按阈值判定报警状态。`previous` 用于报警死区：已经报警的位号要回到死区内才复位，
 * 未报警的位号越过阈值即报警，避免在限值附近反复抖动。
 */
internal fun evaluateAlarm(value: Any?, quality: String, config: ScadaAlarmConfig, previous: String?): ScadaAlarmState {
    if (!config.configured) {
        return SCADA_ALARM_NORMAL
    }
    val number = (value as? Number)?.toDouble() ?: return SCADA_ALARM_NORMAL
    if (!number.isFinite() || quality != "GOOD") {
        return SCADA_ALARM_NORMAL
    }
    // 已报警时用死区放宽回差：HIGH 类要降到 hihi-deadband 才复位，LOW 类相反。
    val raised = previous ?: "NORMAL"
    val hihi = config.hihi
    val hi = config.hi
    val lo = config.lo
    val lolo = config.lolo
    val deadband = config.deadband
    val hihiOn = when {
        hihi == null -> false
        raised == "HIHI" -> number > hihi - deadband
        else -> number > hihi
    }
    val hiOn = when {
        hi == null -> false
        raised in setOf("HI", "HIHI") -> number > hi - deadband
        else -> number > hi
    }
    val loOn = when {
        lo == null -> false
        raised in setOf("LO", "LOLO") -> number < lo + deadband
        else -> number < lo
    }
    val loloOn = when {
        lolo == null -> false
        raised == "LOLO" -> number < lolo + deadband
        else -> number < lolo
    }
    return when {
        loloOn -> ScadaAlarmState("LOLO", lolo, config.level)
        loOn -> ScadaAlarmState("LO", lo, config.level)
        hihiOn -> ScadaAlarmState("HIHI", hihi, config.level)
        hiOn -> ScadaAlarmState("HI", hi, config.level)
        else -> SCADA_ALARM_NORMAL
    }
}
