package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

/**
 * 单个位号的历史归档组态；未配置时与旧行为一致：每轮采样都归档。
 * 周期与死区是两道独立的闸门：周期限制归档频率，死区限制变化幅度，两者都配置时同时生效。
 */
internal data class ScadaArchiveConfig(
    val enabled: Boolean,
    val deadband: Double,
    val intervalMillis: Long,
    /** 0 表示沿用项目保留天数；大于 0 时该位号按自己的天数清理历史。 */
    val retentionDays: Long,
) {
    /** 配置了死区或归档周期才需要读上一条归档，默认位号不做额外查询。 */
    val gated: Boolean get() = deadband > 0.0 || intervalMillis > 0
}

internal val SCADA_ARCHIVE_KEYS = setOf("enabled", "deadband", "intervalSeconds", "retentionDays")

/** 归档死区上限：超过此值多半是填错单位，直接拒绝而不是静默接受。 */
internal const val SCADA_ARCHIVE_MAX_DEADBAND = 1.0e12

/** 归档周期 1 秒至 1 天；再短没有意义，再长属于保留策略而不是归档组态。 */
internal const val SCADA_ARCHIVE_MAX_INTERVAL_SECONDS = 86400L

/** 位号保留 1 天至 10 年；超过十年多半是填错单位。 */
internal const val SCADA_ARCHIVE_MAX_RETENTION_DAYS = 3650L

/**
 * 校验可选的 `history` 块。开关与周期对所有变量类型有效；死区只对数值变量有意义，
 * 因此非数值变量配置死区会被拒绝，而不是被悄悄忽略。
 */
internal fun validateVariableHistory(content: Map<String, Any?>, type: String?) {
    val history = content["history"] ?: return
    if (history !is Map<*, *>) {
        throw ValidationException("历史归档配置应为对象")
    }
    val unknown = history.keys.mapNotNull { (it as? String)?.takeIf { key -> key !in SCADA_ARCHIVE_KEYS } }
    if (unknown.isNotEmpty() || history.keys.any { it !is String }) {
        throw ValidationException("历史归档配置只支持归档开关、死区与归档周期")
    }
    history["enabled"]?.let {
        if (it !is Boolean) {
            throw ValidationException("历史归档开关应为布尔值")
        }
    }
    history["deadband"]?.let {
        val deadband = (it as? Number)?.toDouble() ?: throw ValidationException("历史归档死区应为数值")
        if (!deadband.isFinite() || deadband < 0.0 || deadband > SCADA_ARCHIVE_MAX_DEADBAND) {
            throw ValidationException("历史归档死区应为 0 至 1e12 之间的数值")
        }
        if (type != "number") {
            throw ValidationException("只有数值变量可以配置历史归档死区")
        }
    }
    history["intervalSeconds"]?.let {
        val seconds = (it as? Number)?.toDouble() ?: throw ValidationException("归档周期应为整数秒")
        if (!seconds.isFinite() || seconds != Math.floor(seconds) || seconds < 1.0 || seconds > SCADA_ARCHIVE_MAX_INTERVAL_SECONDS.toDouble()) {
            throw ValidationException("归档周期应为 1 至 86400 之间的整数秒")
        }
    }
    history["retentionDays"]?.let {
        val days = (it as? Number)?.toDouble() ?: throw ValidationException("归档保留天数应为整数")
        if (!days.isFinite() || days != Math.floor(days) || days < 1.0 || days > SCADA_ARCHIVE_MAX_RETENTION_DAYS.toDouble()) {
            throw ValidationException("归档保留天数应为 1 至 3650 之间的整数")
        }
    }
}

/** 读取生效的归档组态；内容已通过校验，这里只做取值与缺省。 */
internal fun archiveConfig(content: Map<String, Any?>): ScadaArchiveConfig {
    val history = content["history"] as? Map<*, *> ?: return ScadaArchiveConfig(true, 0.0, 0L, 0L)
    val enabled = history["enabled"] as? Boolean ?: true
    val deadband = (history["deadband"] as? Number)?.toDouble() ?: 0.0
    val seconds = (history["intervalSeconds"] as? Number)?.toLong() ?: 0L
    val days = (history["retentionDays"] as? Number)?.toLong() ?: 0L
    return ScadaArchiveConfig(
        enabled,
        if (deadband.isFinite() && deadband > 0.0) deadband else 0.0,
        if (seconds in 1..SCADA_ARCHIVE_MAX_INTERVAL_SECONDS) seconds * 1000L else 0L,
        if (days in 1..SCADA_ARCHIVE_MAX_RETENTION_DAYS) days else 0L,
    )
}

/**
 * 判断本轮采样是否应抑制归档。没有上一条记录、或质量与错误发生变化时都立刻归档；
 * 周期内的重复采样、以及死区内的变化都跳过归档，保证历史库只留下有信息量的点。
 */
internal fun suppressArchive(
    previous: ScadaArchiveSample?,
    value: Any?,
    quality: String,
    message: String?,
    config: ScadaArchiveConfig,
    now: Long,
): Boolean {
    if (previous == null) {
        return false
    }
    if (previous.quality != quality || previous.message != message) {
        return false
    }
    if (config.intervalMillis > 0L && now - previous.recordedAt < config.intervalMillis) {
        return true
    }
    if (config.deadband <= 0.0) {
        return false
    }
    val current = (value as? Number)?.toDouble() ?: return false
    val last = (previous.value as? Number)?.toDouble() ?: return false
    if (!current.isFinite() || !last.isFinite()) {
        return false
    }
    return kotlin.math.abs(current - last) < config.deadband
}

/** 上一条已归档采样；只取该位号最近一行，由 (asset_id, recorded_at, id) 索引支撑。 */
internal data class ScadaArchiveSample(val value: Any?, val quality: String, val message: String?, val recordedAt: Long)
