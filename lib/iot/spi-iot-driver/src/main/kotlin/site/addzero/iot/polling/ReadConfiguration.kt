package site.addzero.iot.polling

/** A protocol address maps to one named property. No transport SDK types cross this boundary. */
data class ReadPoint(
    val identifier: String,
    val address: String,
    val scale: Double = 1.0,
    val offset: Double = 0.0,
    val unit: String? = null,
) {
    init {
        require(identifier.matches(Regex("[A-Za-z_][A-Za-z0-9_.-]{0,99}"))) { "属性标识格式不合法: $identifier" }
        require(address.isNotBlank() && address.length <= 512) { "点位地址不能为空且不能超过 512 字符" }
        require(scale.isFinite() && offset.isFinite()) { "倍率和偏移必须是有限数值" }
    }
}

data class ReadConfiguration(
    val connectionString: String,
    val points: List<ReadPoint>,
    val intervalMillis: Long = 5000,
    val timeoutMillis: Long = 5000,
) {
    init {
        require(connectionString.length <= 2048 && connectionString.contains("://")) { "设备连接地址格式不合法" }
        require(intervalMillis in 1000..86_400_000) { "采集周期须为 1 秒至 24 小时" }
        require(timeoutMillis in 500..60_000) { "读取超时须为 0.5 至 60 秒" }
        require(points.size in 1..500) { "每个连接须配置 1 至 500 个点位" }
        require(points.map(ReadPoint::identifier).distinct().size == points.size) { "属性标识不能重复" }
    }
}
