package site.addzero.biz.iot.scada

data class ScadaRuntimeConfiguration(
    val expectedRevision: String,
    val enabled: Boolean,
    val intervalMillis: Long,
    val historyEnabled: Boolean,
    val retentionDays: Int,
)

data class ScadaVariableReading(
    val id: String,
    val code: String,
    val name: String,
    val value: Any?,
    val quality: String,
    val sampledAt: Long?,
    val message: String? = null,
    /** 报警状态与命中的限值；未配置报警限时始终为 NORMAL。 */
    val alarm: String = "NORMAL",
    val alarmLimit: Double? = null,
    val alarmLevel: String? = null,
)

data class ScadaRuntimeView(
    val revision: String,
    val enabled: Boolean,
    val intervalMillis: Long,
    val historyEnabled: Boolean,
    val retentionDays: Int,
    val lastRunAt: Long?,
    val status: String,
    val values: List<ScadaVariableReading>,
    val errors: List<String>,
)

data class ScadaVariableHistory(
    val id: String,
    val configurationRevision: String,
    val sampledAt: Long?,
    val recordedAt: Long,
    val value: Any?,
    val quality: String,
    val message: String?,
)

data class ScadaVariableHistoryPage(val list: List<ScadaVariableHistory>, val total: Long)

internal data class ScadaRuntimeClaim(
    val projectId: String,
    val tenantId: Long,
    val token: String,
    val revision: String,
    val intervalMillis: Long,
    val startedAt: Long,
    val assets: List<ScadaAsset>,
)
