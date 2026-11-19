package site.addzero.iot.driver

import tools.jackson.databind.JsonNode

data class DriverCapabilityDescriptor(
    val capabilityKey: String,
    val displayName: String,
    val vendor: String,
    val version: String,
    val transport: DriverTransport,
    val operations: Set<DriverOperation>,
    val configSchema: JsonNode,
    val bindingSchema: JsonNode,
    val defaultConfig: JsonNode? = null,
    /** configSchema/bindingSchema 使用的 x-* 扩展契约版本，见 iot-driver/schema-contract.md。 */
    val schemaVersion: String = "1",
    /**
     * 是否出现在「上报接入」的能力选择器中。
     *
     * Modbus / S7 等轮询协议在设备「接入 → 现场连接 + 点位地址」中配置，
     * 其编解码器只服务 HTTP 上报帧等边缘场景，默认不列入上报接入下拉，
     * 避免同一台 PLC 在两处重复配置。存量绑定保存的 capabilityKey 仍可正常解码。
     */
    val pushIngestion: Boolean = true,
)
