package site.addzero.biz.iot.assembly

/**
 * 自定义点参数校验：白皮书 §5.7.7 要求自定义点类型可带自定义参数，参数类型支持整型、
 * 浮点型、字符串型，以及枚举与复选。这里只做纯校验，不接触数据库。
 */
internal object PointParameters {
    private val CODE_PATTERN = Regex("[A-Za-z_][A-Za-z0-9_]{0,63}")

    /** 历史保存精度的上限（百分数）。 */
    const val HISTORY_PRECISION_MAX = 100.0

    /** 校验点位类型：空视为默认，非空必须命中预定义类型或形如 CUSTOM:xxx 的自定义类型。 */
    fun validatePointType(pointType: String?): String {
        val value = pointType?.trim().orEmpty()
        if (value.isEmpty()) return DEFAULT_POINT_TYPE
        if (PointType.entries.any { it.code == value }) return value
        require(value.startsWith(CUSTOM_PREFIX) && value.length > CUSTOM_PREFIX.length) {
            "点类型不合法：$value"
        }
        val suffix = value.removePrefix(CUSTOM_PREFIX)
        require(CODE_PATTERN.matches(suffix)) { "自定义点类型标识不合法：$suffix" }
        return value
    }

    /**
     * 校验历史保存精度（白皮书 §5.2.5）：为空或非正数表示不压缩；
     * 上限 100% 与量程同宽，再宽就等同于不压缩，没有意义。
     */
    fun validateHistoryPrecision(precision: Double?): Double? {
        val value = precision ?: return null
        require(value.isFinite()) { "历史保存精度必须是有限数值" }
        require(value <= HISTORY_PRECISION_MAX) { "历史保存精度不能超过 $HISTORY_PRECISION_MAX%" }
        return if (value > 0.0) value else null
    }

    /** 按声明校验参数取值：必填、类型、枚举成员与复选子集。 */
    fun validate(parameters: Map<String, Any?>?, definitions: List<PointParameterDefinition>): Map<String, Any?> {
        val supplied = parameters.orEmpty()
        val defined = definitions.associateBy { it.code }
        require(defined.keys.containsAll(supplied.keys)) {
            "存在未声明的点参数：" + (supplied.keys - defined.keys).sorted().joinToString(",")
        }
        val result = linkedMapOf<String, Any?>()
        for (definition in definitions) {
            val raw = supplied[definition.code]
            if (raw == null || (raw is String && raw.isBlank())) {
                require(!definition.required) { "缺少必填点参数：${definition.code}" }
                continue
            }
            result[definition.code] = coerce(definition, raw)
        }
        return result
    }

    private fun coerce(definition: PointParameterDefinition, raw: Any?): Any = when (definition.type) {
        ParameterType.INT -> (raw as? Number)?.toLong()
            ?: raw?.toString()?.trim()?.toLongOrNull()
            ?: throw IllegalArgumentException("点参数 ${definition.code} 需要整型")
        ParameterType.FLOAT -> (raw as? Number)?.toDouble()
            ?: raw?.toString()?.trim()?.toDoubleOrNull()
            ?: throw IllegalArgumentException("点参数 ${definition.code} 需要浮点型")
        ParameterType.STRING -> raw.toString()
        ParameterType.ENUM -> {
            val value = raw.toString()
            require(definition.enumValues.contains(value)) {
                "点参数 ${definition.code} 必须是以下之一：" + definition.enumValues.joinToString(",")
            }
            value
        }
        ParameterType.MULTI -> {
            val values = when (raw) {
                is List<*> -> raw.map { it.toString() }
                else -> listOf(raw.toString())
            }
            require(values.all { definition.enumValues.contains(it) }) {
                "点参数 ${definition.code} 只能取：" + definition.enumValues.joinToString(",")
            }
            values.distinct()
        }
    }

    const val CUSTOM_PREFIX = "CUSTOM:"
}
