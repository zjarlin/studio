package site.addzero.biz.iot.collection

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.biz.iot.driver.binding.generated.entity.IotDriverBinding
import site.addzero.biz.iot.ingestion.PollingConfigurationParser
import site.addzero.iot.polling.DeviceReader
import site.addzero.platform.core.ValidationException

@Single
class PollingBindingValidator(
    private val reader: DeviceReader,
    private val dataSource: HikariDataSource,
) {
    fun validate(entity: IotDriverBinding) {
        if (entity.configuration["transport"]?.stringValue() != "POLLING") return
        // A stale/invalid configuration must always be stoppable without reaching its driver.
        if (entity.status != 1) return
        try {
            require(entity.capabilityKey.isNullOrBlank()) { "轮询采集通过连接地址选择协议，无需专有编解码能力" }
            reader.validate(PollingConfigurationParser.parse(entity.configuration))
        } catch (error: IllegalArgumentException) {
            throw ValidationException(error.message ?: "采集配置不合法")
        }
        dataSource.connection.use { connection ->
            connection.prepareStatement(
                "SELECT 1 FROM iot_device WHERE id = ? AND deleted = 0",
            ).use { statement ->
                statement.setLong(1, entity.ownerNodeId)
                statement.executeQuery().use { result ->
                    if (!result.next()) throw ValidationException("请选择有效设备")
                }
            }
        }
    }
}
