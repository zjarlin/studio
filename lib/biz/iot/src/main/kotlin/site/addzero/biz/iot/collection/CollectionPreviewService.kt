package site.addzero.biz.iot.collection

import kotlinx.coroutines.CancellationException
import org.koin.core.annotation.Single
import site.addzero.biz.iot.ingestion.PollingConfigurationParser
import site.addzero.iot.polling.DeviceReader
import site.addzero.iot.polling.PointReading
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import tools.jackson.databind.JsonNode

@Single
class CollectionPreviewService(private val reader: DeviceReader) {
    suspend fun preview(input: JsonNode): List<PointReading> = try {
        reader.read(PollingConfigurationParser.parse(input))
    } catch (error: CancellationException) {
        throw error
    } catch (error: IllegalArgumentException) {
        throw ValidationException(error.message ?: "采集配置不合法")
    } catch (_: Exception) {
        throw BusinessException(502, "设备试读失败，请检查连接地址、点位权限和设备网络")
    }
}
