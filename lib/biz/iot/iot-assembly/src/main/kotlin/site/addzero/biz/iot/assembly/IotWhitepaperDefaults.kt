package site.addzero.biz.iot.assembly

/**
 * 白皮书数值常量的单一出口。
 *
 * 常量按条款集中在这里，实现文件只引用名称，避免同一参数在压缩缓冲、采集运行时、
 * 配置模板里各写一份而逐渐漂移。需要按项目调整时通过装配配置覆盖，不直接改常量。
 */
object IotWhitepaperDefaults {
    /** §5.2.5：在线压缩最多保留的待定点数。 */
    const val HISTORY_MAX_PENDING = 120

    /** §5.2.5：距锚点最长静默时长，超过即强制提交。 */
    const val HISTORY_MAX_SILENCE_MILLIS = 5 * 60 * 1000L

    /** §5.7.7：自定义点类型之外的数值点默认按数值处理。 */
    const val DEFAULT_HISTORY_PRECISION_PERCENT: Double = 0.0
}
