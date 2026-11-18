package site.addzero.iot.driver.mapping

data class JsonTelemetryMapping(
    val indexMin: Int,
    val indexMax: Int,
    val indexSubtract: Int = 0,
    val sourceNodeKey: String,
    /** 旧批量规则的标识前缀；新配置使用 identifier 精确标识，此字段可省略。 */
    val identifierPrefix: String = "",
    val identifierWidth: Int = 0,
    val valuePath: String,
    /** 一卡一属性模式：直接指定物模型属性完整标识，优先于前缀+编号规则。 */
    val identifier: String? = null,
)
