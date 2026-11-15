package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

/**
 * 位号工程属性：说明、单位、小数位、量程上下限与设备采集换算。
 * 这些是显示、量程与换算定义，与采集来源无关，因此单独成块，不与 source 字段混在一起。
 */
internal val SCADA_ENGINEERING_KEYS = setOf("description", "unit", "decimals", "rangeMin", "rangeMax", "scale", "offset")

/** 换算默认值：未配置与显式写 1/0 完全等价，点位、点表与界面三处共用同一个判据。 */
internal const val SCADA_SCALING_DEFAULT_SCALE = 1.0
internal const val SCADA_SCALING_DEFAULT_OFFSET = 0.0

internal const val SCADA_ENGINEERING_MAX_UNIT = 24
internal const val SCADA_ENGINEERING_MAX_DESCRIPTION = 200
internal const val SCADA_ENGINEERING_MAX_ABSOLUTE = 1.0e12

/** 校验可选的 `engineering` 块；量程只对数值变量有意义，非数值变量配置量程会被拒绝。 */
internal fun validateVariableEngineering(content: Map<String, Any?>, type: String?) {
    val engineering = content["engineering"] ?: return
    if (engineering !is Map<*, *>) {
        throw ValidationException("位号工程属性应为对象")
    }
    val unknown = engineering.keys.mapNotNull { (it as? String)?.takeIf { key -> key !in SCADA_ENGINEERING_KEYS } }
    if (unknown.isNotEmpty() || engineering.keys.any { it !is String }) {
        throw ValidationException("位号工程属性只支持说明、单位、小数位、量程上下限与设备换算")
    }
    engineering["unit"]?.let {
        val unit = it as? String ?: throw ValidationException("位号单位应为文本")
        if (unit.length > SCADA_ENGINEERING_MAX_UNIT || unit.any { char -> char.code < 32 }) {
            throw ValidationException("位号单位不得超过 $SCADA_ENGINEERING_MAX_UNIT 个字符")
        }
    }
    engineering["description"]?.let {
        val description = it as? String ?: throw ValidationException("位号说明应为文本")
        if (description.length > SCADA_ENGINEERING_MAX_DESCRIPTION || description.any { char -> char.code < 32 }) {
            throw ValidationException("位号说明不得超过 $SCADA_ENGINEERING_MAX_DESCRIPTION 个字符")
        }
    }
    engineering["decimals"]?.let {
        val decimals = (it as? Number)?.toDouble() ?: throw ValidationException("位号小数位应为整数")
        if (decimals != Math.floor(decimals) || decimals < 0.0 || decimals > 6.0) {
            throw ValidationException("位号小数位应为 0 至 6 之间的整数")
        }
    }
    val rangeMin = engineering["rangeMin"]?.let { bound(it, "量程下限") }
    val rangeMax = engineering["rangeMax"]?.let { bound(it, "量程上限") }
    if (rangeMin != null && rangeMax != null) {
        if (rangeMin > rangeMax) {
            throw ValidationException("位号量程上限不能小于下限")
        }
    }
    val hasRange = engineering.containsKey("rangeMin") || engineering.containsKey("rangeMax")
    if (hasRange && type != "number") {
        throw ValidationException("只有数值变量可以配置量程")
    }
    validateVariableScaling(content, engineering, type)
    // 内部数值变量的初值必须在量程内，避免点表里写出无法自洽的位号。
    if (type == "number" && content["source"] == "INTERNAL" && hasRange) {
        val value = (content["value"] as? Number)?.toDouble()
        if (value != null && value.isFinite()) {
            if (rangeMin != null && value < rangeMin) {
                throw ValidationException("内部变量初值低于量程下限")
            }
            if (rangeMax != null && value > rangeMax) {
                throw ValidationException("内部变量初值高于量程上限")
            }
        }
    }
}

/**
 * 原始量换算：工程量 = 系数 × 原始值 + 偏移。
 * 设备点位与接口取值都是原始量；内部变量与计算变量的值本身就是工程量，配置换算会掩盖真实来源。
 */
private fun validateVariableScaling(content: Map<String, Any?>, engineering: Map<*, *>, type: String?) {
    val scaled = engineering.containsKey("scale") || engineering.containsKey("offset")
    if (!scaled) {
        return
    }
    if (content["source"] !in setOf("DEVICE", "API") || type != "number") {
        throw ValidationException("只有数值型设备点位或接口变量可以配置换算系数与偏移")
    }
    val scale = engineering["scale"]?.let { scaling(it, "换算系数") }
    engineering["offset"]?.let { scaling(it, "换算偏移") }
    if (scale != null && scale == 0.0) {
        throw ValidationException("位号换算系数不能为 0")
    }
}

private fun scaling(value: Any?, label: String): Double {
    val number = (value as? Number)?.toDouble() ?: throw ValidationException("位号$label 应为数值")
    if (!number.isFinite() || kotlin.math.abs(number) > SCADA_ENGINEERING_MAX_ABSOLUTE) {
        throw ValidationException("位号$label 应为有限数值")
    }
    return number
}

private fun bound(value: Any?, label: String): Double {
    val number = (value as? Number)?.toDouble() ?: throw ValidationException("位号$label 应为数值")
    if (!number.isFinite() || kotlin.math.abs(number) > SCADA_ENGINEERING_MAX_ABSOLUTE) {
        throw ValidationException("位号$label 超出允许范围")
    }
    return number
}

/** 读取生效的工程属性；内容已通过校验，这里只做取值与缺省。 */
internal fun engineering(content: Map<String, Any?>): ScadaEngineering {
    val block = content["engineering"] as? Map<*, *> ?: return ScadaEngineering(null, null, null, null, null, null, null)
    return ScadaEngineering(
        (block["description"] as? String)?.takeIf { it.isNotBlank() },
        (block["unit"] as? String)?.takeIf { it.isNotBlank() },
        (block["decimals"] as? Number)?.toInt(),
        (block["rangeMin"] as? Number)?.toDouble(),
        (block["rangeMax"] as? Number)?.toDouble(),
        // 默认换算与未配置等价：点表写 1/0、界面留空、JSON 省略三种写法落到同一状态。
        (block["scale"] as? Number)?.toDouble()?.takeIf { it != SCADA_SCALING_DEFAULT_SCALE },
        (block["offset"] as? Number)?.toDouble()?.takeIf { it != SCADA_SCALING_DEFAULT_OFFSET },
    )
}

internal data class ScadaEngineering(
    val description: String?,
    val unit: String?,
    val decimals: Int?,
    val rangeMin: Double?,
    val rangeMax: Double?,
    val scale: Double?,
    val offset: Double?,
) {
    val empty: Boolean
        get() = description == null && unit == null && decimals == null && rangeMin == null && rangeMax == null &&
            scale == null && offset == null
}
