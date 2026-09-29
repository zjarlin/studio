package site.addzero.biz.iot.threshold

internal data class ThresholdConfigSaveCommand(
    val id: Long? = null,
    val alertRuleName: String? = null,
    val warningLabel: String? = null,
    val mom: String? = null,
    val momElectric: String? = null,
    val momWater: String? = null,
    val momBalance: String? = null,
    val yoy: String? = null,
    val yoyElectric: String? = null,
    val yoyWater: String? = null,
    val yoyBalance: String? = null,
    val deviceId: Long,
)
